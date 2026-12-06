import Foundation
import XCTest
import SwBKit

final class WebhookTests: XCTestCase {
    private let secret = "whsec_" + Data(0..<32).base64EncodedString()
    private let rotatedSecret = "whsec_" + Data((0..<32).reversed()).base64EncodedString()
    private let signature = "v1,VO8NJAatp4XQ3keivyFfVVv6dX0No4R2ZU8D//7XHYs="
    private let rotatedSignature = "v1,PEM1jTp/w3ah3Xf/buXDsqEpgJI4R4BqjfQf4ztaKEQ="
    private let body = Data("{\"name\": \"switchboard.message.created\", \"text\": \"café ☕\"}\n".utf8)
    private let now = Date(timeIntervalSince1970: 1_764_000_000)

    private func headers(signature: String, id: String = "msg_fixture", timestamp: String = "1764000000") -> [String: String] {
        ["Webhook-ID": id, "WEBHOOK-TIMESTAMP": timestamp, "Webhook-Signature": signature]
    }

    private func assertError(
        _ expected: WebhookVerificationError,
        _ work: @autoclosure () throws -> Any,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        XCTAssertThrowsError(try work(), file: file, line: line) {
            XCTAssertEqual($0 as? WebhookVerificationError, expected, file: file, line: line)
        }
    }

    func testServerFixtureVerifiesRawBodyAndHeaderMetadata() throws {
        let verifier = try WebhookVerifier(secret: secret)
        let verified = try verifier.verify(body: body, headers: headers(signature: signature), now: now)
        XCTAssertEqual(verified.id, "msg_fixture")
        XCTAssertEqual(verified.timestamp, now)
        assertError(.invalidSignature, try verifier.verify(body: body.dropLast(), headers: headers(signature: signature), now: now))
        assertError(.invalidSignature, try verifier.verify(body: body, headers: headers(signature: signature, id: "msg_other"), now: now))
    }

    func testWebhooksBlockFixtureUsesRawUTF8Secret() throws {
        let rawSecret = "fixture raw café ☕"
        let rawSignature = "v1,+GrpDpoAw7aqKASoT4rW5n/IO1Epk3oclp2XJZ1skm0="
        let verifier = try WebhookVerifier(secret: rawSecret)
        try verifier.verify(body: body, headers: headers(signature: rawSignature), now: now)
        let differentKey = try WebhookVerifier(secret: rawSecret.decomposedStringWithCanonicalMapping)
        assertError(.invalidSignature, try differentKey.verify(body: body, headers: headers(signature: rawSignature), now: now))
    }

    func testRotationAndSignatureLimitMatchServer() throws {
        let verifier = try WebhookVerifier(secret: secret)
        let rotated = try WebhookVerifier(secret: rotatedSecret)
        let both = headers(signature: "v0,ignored  \(signature) \(rotatedSignature)")
        try verifier.verify(body: body, headers: both, now: now)
        try rotated.verify(body: body, headers: both, now: now)
        let sevenInvalid = String(repeating: "v1,wrong ", count: 7)
        try verifier.verify(body: body, headers: headers(signature: sevenInvalid + signature), now: now)
        assertError(.invalidSignature, try verifier.verify(
            body: body, headers: headers(signature: sevenInvalid + "v1,wrong " + signature), now: now
        ))
        assertError(.invalidSignature, try verifier.verify(
            body: body, headers: headers(signature: "v0,\(signature.dropFirst(3))"), now: now
        ))
        assertError(.invalidSignature, try verifier.verify(
            body: body, headers: headers(signature: String(signature.dropLast(2)) + "t="), now: now
        ))
        assertError(.invalidSignature, try verifier.verify(
            body: body, headers: headers(signature: "\(rotatedSignature)\t\(signature)"), now: now
        ))
    }

    func testToleranceIncludesBothEndpointsAndUsesIntegerSignedTimestamp() throws {
        let verifier = try WebhookVerifier(secret: secret)
        for offset: TimeInterval in [-300, 300] {
            try verifier.verify(body: body, headers: headers(signature: signature), now: now.addingTimeInterval(offset))
        }
        for offset: TimeInterval in [-300.5, 300.5] {
            assertError(.timestampOutsideTolerance, try verifier.verify(
                body: body, headers: headers(signature: signature), now: now.addingTimeInterval(offset)
            ))
        }
        try verifier.verify(body: body, headers: headers(signature: signature, timestamp: "001764000000"), now: now)
        assertError(.invalidTimestamp, try verifier.verify(
            body: body, headers: headers(signature: signature, timestamp: "1764000000.0"), now: now
        ))
        assertError(.invalidTimestamp, try verifier.verify(
            body: body, headers: headers(signature: signature, timestamp: "00000001764000000"), now: now
        ))
        assertError(.invalidID, try verifier.verify(
            body: body, headers: headers(signature: signature, id: "msg fixture"), now: now
        ))
    }

    func testMissingHeadersAndSvixAlias() throws {
        let verifier = try WebhookVerifier(secret: secret)
        assertError(.missingHeader("webhook-signature"), try verifier.verify(body: body, headers: [:], now: now))
        assertError(.missingHeader("webhook-id"), try verifier.verify(
            body: body, headers: ["webhook-signature": signature], now: now
        ))
        var alias = ["Svix-ID": "msg_fixture", "Svix-Timestamp": "1764000000", "Svix-Signature": signature]
        try verifier.verify(body: body, headers: alias, now: now)
        alias["Webhook-Signature"] = signature
        assertError(.missingHeader("webhook-id"), try verifier.verify(body: body, headers: alias, now: now))
        alias["webhook-signature"] = signature
        assertError(.duplicateHeader("webhook-signature"), try verifier.verify(body: body, headers: alias, now: now))
    }

    func testSecretValidationMatchesServer() throws {
        for size in [1, 24, 64, 65] {
            let encoded = Data(repeating: 0, count: size).base64EncodedString()
            _ = try WebhookVerifier(secret: "whsec_\(encoded)")
        }
        for invalid in [
            "",
            "whsec_",
            "whsec_\u{0301}",
            String(secret.dropLast()),
            secret + "=",
            secret.replacingOccurrences(of: "AAEC", with: "AA E"),
            secret.replacingOccurrences(of: "AAEC", with: "AA-C"),
            "whsec_" + Data(repeating: 0, count: 24).base64EncodedString() + "====",
        ] {
            assertError(.invalidSecret, try WebhookVerifier(secret: invalid))
        }
        let alternatePaddingBits = String(secret.dropLast(2)) + "9="
        let verifier = try WebhookVerifier(secret: alternatePaddingBits)
        try verifier.verify(body: body, headers: headers(signature: signature), now: now)
        assertError(.invalidTolerance, try WebhookVerifier(secret: secret, tolerance: .nan))
    }
}
