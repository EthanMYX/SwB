import AuthenticationServices
import Foundation

@MainActor
public final class SwBWebAuthenticationPresenter: NSObject, SwBOAuthPresenter, ASWebAuthenticationPresentationContextProviding {
    private let anchor: ASPresentationAnchor
    private let prefersEphemeralWebBrowserSession: Bool
    private var attempt: Attempt?

    public init(presentationAnchor: ASPresentationAnchor, prefersEphemeralWebBrowserSession: Bool = false) {
        self.anchor = presentationAnchor
        self.prefersEphemeralWebBrowserSession = prefersEphemeralWebBrowserSession
    }

    public func authorize(url: URL, callbackURL: URL) async throws -> URL {
        guard attempt == nil else { throw SwBAuthError.joinInProgress }
        guard let scheme = callbackURL.scheme?.lowercased(), scheme != "http" else {
            throw SwBAuthError.invalidOAuthConfiguration
        }
        let id = UUID()
        return try await withTaskCancellationHandler {
            try Task.checkCancellation()
            return try await withCheckedThrowingContinuation { continuation in
                let completion: ASWebAuthenticationSession.CompletionHandler = { [weak self] callback, error in
                    Task { @MainActor in
                        guard let self else { return }
                        if let callback, error == nil {
                            self.finish(id, result: .success(callback))
                        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                            self.finish(id, result: .failure(CancellationError()))
                        } else {
                            self.finish(id, result: .failure(SwBAuthError.presentationFailed))
                        }
                    }
                }
                let session: ASWebAuthenticationSession
                if #available(iOS 17.4, macOS 14.4, *) {
                    let callback: ASWebAuthenticationSession.Callback
                    if scheme == "https" {
                        guard let host = callbackURL.host else {
                            continuation.resume(throwing: SwBAuthError.invalidOAuthConfiguration)
                            return
                        }
                        callback = .https(host: host, path: callbackURL.path.isEmpty ? "/" : callbackURL.path)
                    } else {
                        callback = .customScheme(scheme)
                    }
                    session = ASWebAuthenticationSession(url: url, callback: callback, completionHandler: completion)
                } else {
                    guard scheme != "https" else {
                        continuation.resume(throwing: SwBAuthError.invalidOAuthConfiguration)
                        return
                    }
                    session = ASWebAuthenticationSession(url: url, callbackURLScheme: scheme, completionHandler: completion)
                }
                session.presentationContextProvider = self
                session.prefersEphemeralWebBrowserSession = prefersEphemeralWebBrowserSession
                attempt = Attempt(id: id, session: session, continuation: continuation)
                if !session.start() {
                    finish(id, result: .failure(SwBAuthError.presentationFailed))
                }
            }
        } onCancel: {
            Task { @MainActor [weak self] in
                guard let self, let attempt = self.attempt, attempt.id == id else { return }
                self.finish(id, result: .failure(CancellationError()))
                attempt.session.cancel()
            }
        }
    }

    public func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor
    }

    private func finish(_ id: UUID, result: Result<URL, Error>) {
        guard let attempt, attempt.id == id else { return }
        self.attempt = nil
        attempt.continuation.resume(with: result)
    }

    private struct Attempt {
        let id: UUID
        let session: ASWebAuthenticationSession
        let continuation: CheckedContinuation<URL, Error>
    }
}
