import Foundation

enum SwBAuthAddress {
    private static let loopbackHosts = ["localhost", "127.0.0.1", "[::1]"]
    private static let callbackFields = ["code", "state", "iss", "error", "error_description"]
    private static let unsafeSchemes = ["javascript", "data", "vbscript", "file", "blob", "about", "filesystem"]

    static func root(_ url: URL) throws -> URL {
        guard var parts = webAddress(url),
              parts.query == nil,
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased(),
              parts.percentEncodedPath.split(separator: "/").allSatisfy({ segment in
                  guard let decoded = String(segment).removingPercentEncoding else { return false }
                  return decoded != "." && decoded != ".." && !decoded.contains("/") && !decoded.contains("\\")
              })
        else { throw SwBAuthError.invalidServerURL }

        parts.scheme = scheme
        parts.host = host
        if parts.port == defaultPort(scheme) { parts.port = nil }
        while parts.percentEncodedPath.hasSuffix("/") { parts.percentEncodedPath.removeLast() }
        guard let result = parts.url else { throw SwBAuthError.invalidServerURL }
        return result
    }

    static func sameAddress(_ url: URL, _ expected: URL) -> Bool {
        guard let a = webAddress(url), let b = webAddress(expected) else { return false }
        return sameOrigin(a, b) && a.percentEncodedPath == b.percentEncodedPath && a.query == nil && b.query == nil
    }

    static func isEndpoint(_ url: URL, on root: URL) -> Bool {
        guard let endpoint = webAddress(url), let base = webAddress(root) else { return false }
        return sameOrigin(endpoint, base) && !endpoint.path.isEmpty && endpoint.query == nil
    }

    static func validClientMetadata(_ url: URL) -> Bool {
        guard let address = webAddress(url), address.scheme?.lowercased() == "https",
              let host = address.host?.lowercased(), host.contains("."),
              !loopbackHosts.contains(host), !address.path.isEmpty, address.path != "/"
        else { return false }
        return true
    }

    static func validCallback(_ url: URL) -> Bool {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: true),
              let scheme = parts.scheme?.lowercased(),
              !unsafeSchemes.contains(scheme),
              parts.user == nil, parts.password == nil, parts.fragment == nil,
              parts.host?.isEmpty == false || !parts.path.isEmpty,
              parts.queryItems?.contains(where: { callbackFields.contains($0.name) }) != true
        else { return false }
        return (scheme != "http" && scheme != "https") || webAddress(url) != nil
    }

    static func authorizationCode(in callback: URL, redirectURI: URL, state: String, issuer: String) throws -> String {
        guard let received = URLComponents(url: callback, resolvingAgainstBaseURL: true),
              let expected = URLComponents(url: redirectURI, resolvingAgainstBaseURL: true),
              received.scheme?.lowercased() == expected.scheme?.lowercased(),
              received.host?.lowercased() == expected.host?.lowercased(),
              received.port == expected.port,
              received.percentEncodedPath == expected.percentEncodedPath,
              received.user == nil, received.password == nil, received.fragment == nil,
              let items = received.queryItems,
              items.filter({ !callbackFields.contains($0.name) }) == (expected.queryItems ?? [])
        else { throw SwBAuthError.invalidCallback }

        let fields = Dictionary(grouping: items.filter { callbackFields.contains($0.name) }, by: \.name)
        guard fields.values.allSatisfy({ $0.count == 1 }),
              fields["state"]?.first?.value == state,
              fields["iss"]?.first?.value == issuer
        else { throw SwBAuthError.invalidCallback }
        if fields["error"]?.first?.value == "access_denied", fields["code"] == nil {
            throw SwBAuthError.authorizationDenied
        }
        guard fields["error"] == nil, let code = fields["code"]?.first?.value, !code.isEmpty else {
            throw SwBAuthError.invalidCallback
        }
        return code
    }

    private static func webAddress(_ url: URL) -> URLComponents? {
        guard let parts = URLComponents(url: url, resolvingAgainstBaseURL: true),
              let scheme = parts.scheme?.lowercased(),
              let host = parts.host?.lowercased(), !host.isEmpty,
              parts.user == nil, parts.password == nil, parts.fragment == nil,
              (1...65535).contains(parts.port ?? defaultPort(scheme)),
              scheme == "https" || (scheme == "http" && loopbackHosts.contains(host))
        else { return nil }
        return parts
    }

    private static func sameOrigin(_ a: URLComponents, _ b: URLComponents) -> Bool {
        guard let scheme = a.scheme?.lowercased(), scheme == b.scheme?.lowercased() else { return false }
        return a.host?.lowercased() == b.host?.lowercased()
            && (a.port ?? defaultPort(scheme)) == (b.port ?? defaultPort(scheme))
    }

    private static func defaultPort(_ scheme: String) -> Int { scheme == "https" ? 443 : 80 }
}
