import CryptoKit
import Foundation

public enum WebhookVerificationError: Error, Equatable, Sendable {
    case invalidSecret
    case invalidTolerance
    case missingHeader(String)
    case duplicateHeader(String)
    case invalidID
    case invalidTimestamp
    case invalidSignature
    case timestampOutsideTolerance
}

public struct VerifiedWebhook: Equatable, Sendable {
    public let id: String
    public let timestamp: Date
}

public struct WebhookVerifier: Sendable {
    private let key: SymmetricKey
    private let tolerance: TimeInterval

    public init(secret: String, tolerance: TimeInterval = 300) throws {
        guard tolerance.isFinite, tolerance >= 0 else {
            throw WebhookVerificationError.invalidTolerance
        }
        guard !secret.isEmpty else {
            throw WebhookVerificationError.invalidSecret
        }
        self.key = SymmetricKey(data: try Self.signingKey(secret))
        self.tolerance = tolerance
    }

    private static func signingKey(_ secret: String) throws -> Data {
        let prefix = "whsec_".utf8
        guard secret.utf8.starts(with: prefix) else { return Data(secret.utf8) }
        let encoded = String(decoding: secret.utf8.dropFirst(prefix.count), as: UTF8.self)
        let digits = encoded.utf8.prefix { $0 != 61 }
        let padding = encoded.utf8.dropFirst(digits.count)
        guard !digits.isEmpty, encoded.utf8.count.isMultiple(of: 4),
              digits.allSatisfy({ (65...90).contains($0) || (97...122).contains($0)
                  || (48...57).contains($0) || $0 == 43 || $0 == 47 }),
              padding.allSatisfy({ $0 == 61 }),
              let key = Data(base64Encoded: encoded),
              padding.count == (3 - key.count % 3) % 3 else {
            throw WebhookVerificationError.invalidSecret
        }
        return key
    }

    @discardableResult
    public func verify(
        body: Data,
        headers: [String: String],
        now: Date = Date()
    ) throws -> VerifiedWebhook {
        var fields: [String: String] = [:]
        for (name, value) in headers {
            let field = name.lowercased()
            switch field {
            case "webhook-id", "webhook-timestamp", "webhook-signature",
                 "svix-id", "svix-timestamp", "svix-signature":
                guard fields.updateValue(value, forKey: field) == nil else {
                    throw WebhookVerificationError.duplicateHeader(field)
                }
            default:
                break
            }
        }
        let prefix = fields["webhook-signature"]?.isEmpty == false ? "webhook" : "svix"
        guard let signatures = fields["\(prefix)-signature"], !signatures.isEmpty else {
            throw WebhookVerificationError.missingHeader("webhook-signature")
        }
        guard let id = fields["\(prefix)-id"] else {
            throw WebhookVerificationError.missingHeader("\(prefix)-id")
        }
        guard (1...128).contains(id.utf8.count), id.utf8.allSatisfy({ (33...126).contains($0) }) else {
            throw WebhookVerificationError.invalidID
        }
        guard let stamp = fields["\(prefix)-timestamp"] else {
            throw WebhookVerificationError.missingHeader("\(prefix)-timestamp")
        }
        guard (1...16).contains(stamp.utf8.count), stamp.utf8.allSatisfy({ (48...57).contains($0) }),
              let seconds = Int64(stamp) else {
            throw WebhookVerificationError.invalidTimestamp
        }

        var signed = Data("\(id).\(seconds).".utf8)
        signed.append(body)
        let candidates = signatures.utf8.split(separator: 32).lazy.filter { $0.starts(with: [118, 49, 44]) }
        let valid = candidates.prefix(8).contains { candidate in
            guard candidate.count == 47 else { return false }
            let encoded = String(decoding: candidate.dropFirst(3), as: UTF8.self)
            guard let code = Data(base64Encoded: encoded), code.base64EncodedString() == encoded else { return false }
            return HMAC<SHA256>.isValidAuthenticationCode(code, authenticating: signed, using: key)
        }
        guard valid else {
            throw WebhookVerificationError.invalidSignature
        }
        guard abs(now.timeIntervalSince1970 - Double(seconds)) <= tolerance else {
            throw WebhookVerificationError.timestampOutsideTolerance
        }
        return VerifiedWebhook(id: id, timestamp: Date(timeIntervalSince1970: Double(seconds)))
    }
}
