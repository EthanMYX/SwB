import CryptoKit
import Foundation
import Security

public struct SwBOAuthConfiguration: Sendable {
    public let clientName: String
    public let redirectURI: URL
    public let clientMetadataURL: URL?

    public init(clientName: String, redirectURI: URL, clientMetadataURL: URL? = nil) {
        self.clientName = clientName
        self.redirectURI = redirectURI
        self.clientMetadataURL = clientMetadataURL
    }
}

public protocol SwBOAuthPresenter: Sendable {
    @MainActor
    func authorize(url: URL, callbackURL: URL) async throws -> URL
}

public enum SwBAuthError: LocalizedError, Sendable, Equatable {
    case invalidServerURL
    case invalidOAuthConfiguration
    case notJoined
    case joinInProgress
    case unexpectedRedirect
    case invalidResponse
    case invalidCallback
    case presentationFailed
    case server(statusCode: Int, code: String?)
    case authorizationDenied

    public var errorDescription: String? {
        switch self {
        case .invalidServerURL: "Enter a SwB address with HTTPS or a local HTTP address."
        case .invalidOAuthConfiguration: "Check the app’s authorization settings."
        case .notJoined: "Join this SwB instance to continue."
        case .joinInProgress: "A join request is already in progress."
        case .unexpectedRedirect: "SwB redirected an authentication request."
        case .invalidResponse: "SwB returned an invalid authentication response."
        case .invalidCallback: "SwB returned an invalid authorization callback."
        case .presentationFailed: "The authorization window could not open."
        case .server(let statusCode, let code):
            if let code {
                "SwB returned \(code) (HTTP \(statusCode))."
            } else {
                "SwB returned HTTP \(statusCode)."
            }
        case .authorizationDenied: "The owner declined this connection."
        }
    }
}

actor SwBAuth {
    private let serverURL: URL
    private let tokenStore: any TokenStore
    private let session: URLSession
    private let now: @Sendable () -> Date
    private var joining = false
    private var refreshTask: Task<String, Error>?
    private var pendingCredentials: SwBAuthCredentials?

    init(
        serverURL: URL,
        tokenStore: any TokenStore,
        session: URLSession = SwBAuth.defaultSession,
        now: @escaping @Sendable () -> Date = { Date() }
    ) {
        self.serverURL = serverURL
        self.tokenStore = tokenStore
        self.session = session
        self.now = now
    }

    func join(pairingCode: String) async throws {
        guard !joining else { throw SwBAuthError.joinInProgress }
        joining = true
        defer { joining = false }

        let root = try SwBAuthAddress.root(serverURL)
        let reply: PairingReply = try await send(
            to: root.appending(path: "connect"),
            body: JSONEncoder().encode(PairingRequest(code: pairingCode.trimmingCharacters(in: .whitespacesAndNewlines))),
            contentType: "application/json"
        )
        guard Self.validBearer(reply.key) else { throw SwBAuthError.invalidResponse }
        try await saveJoined(.init(accessToken: reply.key, grant: nil), root: root)
    }

    func joinOAuth(_ configuration: SwBOAuthConfiguration, presenter: any SwBOAuthPresenter) async throws {
        guard !joining else { throw SwBAuthError.joinInProgress }
        joining = true
        defer { joining = false }

        let root = try SwBAuthAddress.root(serverURL)
        guard SwBAuthAddress.validCallback(configuration.redirectURI) else {
            throw SwBAuthError.invalidOAuthConfiguration
        }
        if let metadataURL = configuration.clientMetadataURL, !SwBAuthAddress.validClientMetadata(metadataURL) {
            throw SwBAuthError.invalidOAuthConfiguration
        }

        let resourceMetadata: ResourceMetadata
        do {
            resourceMetadata = try await send(to: root.appending(path: ".well-known/oauth-protected-resource/mcp"))
        } catch SwBAuthError.server(statusCode: 404, code: _) {
            resourceMetadata = try await send(to: root.appending(path: ".well-known/oauth-protected-resource"))
        }
        guard SwBAuthAddress.sameAddress(resourceMetadata.resource, root.appending(path: "mcp")),
              let issuer = resourceMetadata.authorizationServers.first,
              SwBAuthAddress.sameAddress(issuer, root)
        else { throw SwBAuthError.invalidResponse }

        let metadata: ServerMetadata = try await send(to: root.appending(path: ".well-known/oauth-authorization-server"))
        guard metadata.issuer == issuer.absoluteString,
              metadata.codeChallengeMethodsSupported.contains("S256"),
              metadata.tokenEndpointAuthMethodsSupported.contains("none"),
              SwBAuthAddress.isEndpoint(metadata.authorizationEndpoint, on: root),
              SwBAuthAddress.isEndpoint(metadata.tokenEndpoint, on: root)
        else { throw SwBAuthError.invalidResponse }

        let clientID: String
        if let metadataURL = configuration.clientMetadataURL {
            guard metadata.clientIDMetadataDocumentSupported == true else {
                throw SwBAuthError.invalidOAuthConfiguration
            }
            clientID = metadataURL.absoluteString
        } else {
            guard let endpoint = metadata.registrationEndpoint, SwBAuthAddress.isEndpoint(endpoint, on: root) else {
                throw SwBAuthError.invalidResponse
            }
            let registration: RegistrationReply = try await send(
                to: endpoint,
                body: JSONEncoder().encode(RegistrationRequest(
                    clientName: configuration.clientName,
                    redirectURIs: [configuration.redirectURI.absoluteString]
                )),
                contentType: "application/json"
            )
            guard !registration.clientID.isEmpty,
                  registration.tokenEndpointAuthMethod == "none",
                  registration.redirectURIs.contains(configuration.redirectURI.absoluteString)
            else { throw SwBAuthError.invalidResponse }
            clientID = registration.clientID
        }

        let state = try Self.randomString()
        let verifier = try Self.randomString()
        let challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        let resource = resourceMetadata.resource.absoluteString
        guard var authorization = URLComponents(url: metadata.authorizationEndpoint, resolvingAgainstBaseURL: false) else {
            throw SwBAuthError.invalidResponse
        }
        authorization.percentEncodedQuery = Self.form([
            ("client_id", clientID),
            ("redirect_uri", configuration.redirectURI.absoluteString),
            ("response_type", "code"),
            ("scope", "switchboard"),
            ("state", state),
            ("resource", resource),
            ("code_challenge", challenge),
            ("code_challenge_method", "S256"),
        ])
        guard let url = authorization.url else { throw SwBAuthError.invalidResponse }
        let callback = try await presenter.authorize(url: url, callbackURL: configuration.redirectURI)
        try Task.checkCancellation()
        let code = try SwBAuthAddress.authorizationCode(
            in: callback, redirectURI: configuration.redirectURI, state: state, issuer: metadata.issuer
        )
        let reply: TokenReply = try await sendForm(
            to: metadata.tokenEndpoint,
            fields: [
                ("grant_type", "authorization_code"),
                ("client_id", clientID),
                ("code", code),
                ("redirect_uri", configuration.redirectURI.absoluteString),
                ("code_verifier", verifier),
                ("resource", resource),
            ]
        )
        let credentials = try self.credentials(from: reply, clientID: clientID, endpoint: metadata.tokenEndpoint, resource: resource)
        try await saveJoined(credentials, root: root)
    }

    func accessToken() async throws -> String {
        let root = try SwBAuthAddress.root(serverURL)
        if let refreshTask { return try await refreshTask.value }
        let credentials = try load(root: root)
        guard let grant = credentials.grant, now() >= grant.refreshAt else { return credentials.accessToken }
        return try await refresh(grant, root: root)
    }

    func refreshAfterUnauthorized(_ rejectedToken: String) async throws -> String? {
        let root = try SwBAuthAddress.root(serverURL)
        if let refreshTask { return try await refreshTask.value }
        let credentials = try load(root: root)
        guard let grant = credentials.grant else { return nil }
        guard credentials.accessToken == rejectedToken else { return credentials.accessToken }
        return try await refresh(grant, root: root)
    }

    private func load(root: URL) throws -> SwBAuthCredentials {
        if let pendingCredentials {
            try store(pendingCredentials, root: root)
            return pendingCredentials
        }
        guard let data = try tokenStore.load(for: root) else { throw SwBAuthError.notJoined }
        guard let credentials = try? JSONDecoder().decode(SwBAuthCredentials.self, from: data),
              Self.validBearer(credentials.accessToken)
        else { throw SwBAuthError.invalidResponse }
        return credentials
    }

    private func store(_ credentials: SwBAuthCredentials, root: URL) throws {
        try tokenStore.save(JSONEncoder().encode(credentials), for: root)
        pendingCredentials = nil
    }

    private func saveJoined(_ credentials: SwBAuthCredentials, root: URL) async throws {
        while let refreshTask { _ = try? await refreshTask.value }
        try store(credentials, root: root)
    }

    private func refresh(_ grant: SwBAuthCredentials.Grant, root: URL) async throws -> String {
        guard SwBAuthAddress.isEndpoint(grant.tokenEndpoint, on: root) else {
            throw SwBAuthError.invalidResponse
        }
        let task = Task {
            defer { refreshTask = nil }
            let reply: TokenReply
            do {
                reply = try await sendForm(
                    to: grant.tokenEndpoint,
                    fields: [
                        ("grant_type", "refresh_token"),
                        ("client_id", grant.clientID),
                        ("refresh_token", grant.refreshToken),
                        ("resource", grant.resource),
                    ]
                )
            } catch SwBAuthError.server(statusCode: 400, code: "invalid_grant") {
                try tokenStore.remove(for: root)
                throw SwBAuthError.notJoined
            }
            let next = try credentials(
                from: reply, clientID: grant.clientID, endpoint: grant.tokenEndpoint, resource: grant.resource
            )
            pendingCredentials = next
            try store(next, root: root)
            return next.accessToken
        }
        refreshTask = task
        return try await task.value
    }

    private func credentials(from reply: TokenReply, clientID: String, endpoint: URL, resource: String) throws -> SwBAuthCredentials {
        guard reply.tokenType.caseInsensitiveCompare("Bearer") == .orderedSame,
              Self.validBearer(reply.accessToken), Self.validBearer(reply.refreshToken),
              reply.expiresIn.isFinite, reply.expiresIn > 0
        else { throw SwBAuthError.invalidResponse }
        let refreshAt = now().addingTimeInterval(reply.expiresIn - min(30, reply.expiresIn * 0.1))
        return .init(
            accessToken: reply.accessToken,
            grant: .init(clientID: clientID, tokenEndpoint: endpoint, resource: resource,
                         refreshToken: reply.refreshToken, refreshAt: refreshAt)
        )
    }

    private func sendForm<T: Decodable>(to url: URL, fields: [(String, String)]) async throws -> T {
        try await send(to: url, body: Data(Self.form(fields).utf8), contentType: "application/x-www-form-urlencoded")
    }

    private func send<T: Decodable>(to url: URL, body: Data? = nil, contentType: String? = nil) async throws -> T {
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpMethod = "POST"
            request.httpBody = body
            request.setValue(contentType, forHTTPHeaderField: "Content-Type")
        }
        let (data, response) = try await session.data(for: request, delegate: SwBAuthNoRedirect())
        guard let http = response as? HTTPURLResponse else { throw SwBAuthError.invalidResponse }
        guard !(300..<400).contains(http.statusCode), http.url == url else { throw SwBAuthError.unexpectedRedirect }
        guard (200..<300).contains(http.statusCode) else {
            let code = (try? JSONDecoder().decode(ErrorReply.self, from: data))?.error
            throw SwBAuthError.server(statusCode: http.statusCode, code: Self.safeErrorCode(code))
        }
        guard let result = try? JSONDecoder().decode(T.self, from: data) else {
            throw SwBAuthError.invalidResponse
        }
        return result
    }

    private static let defaultSession: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.urlCache = nil
        configuration.urlCredentialStorage = nil
        return URLSession(configuration: configuration)
    }()

    private static func safeErrorCode(_ code: String?) -> String? {
        switch code {
        case "access_denied", "invalid_client", "invalid_client_metadata", "invalid_grant",
             "invalid_redirect_uri", "invalid_request", "invalid_target", "slow_down",
             "temporarily_unavailable", "unsupported_grant_type", "unsupported_response_type":
            code
        default:
            nil
        }
    }

    private static func validBearer(_ token: String) -> Bool {
        token.utf8.first.map { Self.bearerByte($0) && $0 != 61 } == true
            && token.utf8.allSatisfy(Self.bearerByte)
    }

    private static func bearerByte(_ byte: UInt8) -> Bool {
        (48...57).contains(byte) || (65...90).contains(byte) || (97...122).contains(byte)
            || [45, 46, 95, 126, 43, 47, 61].contains(byte)
    }

    private static func randomString() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, bytes.count, &bytes) == errSecSuccess else {
            throw SwBAuthError.invalidOAuthConfiguration
        }
        return base64URL(Data(bytes))
    }

    private static func base64URL(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    }

    private static func form(_ fields: [(String, String)]) -> String {
        let unreserved = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        return fields.map { key, value in
            "\(key)=\(value.addingPercentEncoding(withAllowedCharacters: unreserved) ?? "")"
        }.joined(separator: "&")
    }
}

private struct SwBAuthCredentials: Codable {
    struct Grant: Codable {
        let clientID: String
        let tokenEndpoint: URL
        let resource: String
        let refreshToken: String
        let refreshAt: Date
    }

    let accessToken: String
    let grant: Grant?
}

private struct PairingRequest: Encodable {
    let code: String
}

private struct PairingReply: Decodable {
    let key: String
}

private struct ResourceMetadata: Decodable {
    let resource: URL
    let authorizationServers: [URL]

    enum CodingKeys: String, CodingKey {
        case resource
        case authorizationServers = "authorization_servers"
    }
}

private struct ServerMetadata: Decodable {
    let issuer: String
    let authorizationEndpoint: URL
    let tokenEndpoint: URL
    let registrationEndpoint: URL?
    let codeChallengeMethodsSupported: [String]
    let tokenEndpointAuthMethodsSupported: [String]
    let clientIDMetadataDocumentSupported: Bool?

    enum CodingKeys: String, CodingKey {
        case issuer
        case authorizationEndpoint = "authorization_endpoint"
        case tokenEndpoint = "token_endpoint"
        case registrationEndpoint = "registration_endpoint"
        case codeChallengeMethodsSupported = "code_challenge_methods_supported"
        case tokenEndpointAuthMethodsSupported = "token_endpoint_auth_methods_supported"
        case clientIDMetadataDocumentSupported = "client_id_metadata_document_supported"
    }
}

private struct RegistrationRequest: Encodable {
    let clientName: String
    let redirectURIs: [String]
    let tokenEndpointAuthMethod = "none"
    let responseTypes = ["code"]
    let grantTypes = ["authorization_code", "refresh_token"]

    enum CodingKeys: String, CodingKey {
        case clientName = "client_name"
        case redirectURIs = "redirect_uris"
        case tokenEndpointAuthMethod = "token_endpoint_auth_method"
        case responseTypes = "response_types"
        case grantTypes = "grant_types"
    }
}

private struct RegistrationReply: Decodable {
    let clientID: String
    let tokenEndpointAuthMethod: String
    let redirectURIs: [String]

    enum CodingKeys: String, CodingKey {
        case clientID = "client_id"
        case tokenEndpointAuthMethod = "token_endpoint_auth_method"
        case redirectURIs = "redirect_uris"
    }
}

private struct TokenReply: Decodable {
    let accessToken: String
    let refreshToken: String
    let tokenType: String
    let expiresIn: TimeInterval

    enum CodingKeys: String, CodingKey {
        case accessToken = "access_token"
        case refreshToken = "refresh_token"
        case tokenType = "token_type"
        case expiresIn = "expires_in"
    }
}

private struct ErrorReply: Decodable {
    let error: String
}

private final class SwBAuthNoRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}
