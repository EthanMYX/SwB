import Foundation
import Security

public protocol TokenStore: Sendable {
    func load(for serverURL: URL) throws -> Data?
    func save(_ data: Data, for serverURL: URL) throws
    func remove(for serverURL: URL) throws
}

public struct SwBTokenStoreError: LocalizedError, Sendable {
    public let status: OSStatus

    public var errorDescription: String? {
        "The credential store returned status \(status)."
    }
}

public struct KeychainTokenStore: TokenStore {
    private let service: String

    public init(service: String? = nil) {
        self.service = service ?? (Bundle.main.bundleIdentifier ?? ProcessInfo.processInfo.processName) + ".SwBKit"
    }

    public func load(for serverURL: URL) throws -> Data? {
        var query = item(for: serverURL)
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        query[kSecReturnData as String] = true
        var value: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &value)
        if status == errSecItemNotFound { return nil }
        try check(status)
        guard let data = value as? Data else { throw SwBTokenStoreError(status: errSecDecode) }
        return data
    }

    public func save(_ data: Data, for serverURL: URL) throws {
        let query = item(for: serverURL)
        let update = [kSecValueData as String: data] as CFDictionary
        let status = SecItemUpdate(query as CFDictionary, update)
        if status == errSecItemNotFound {
            var newItem = query
            newItem[kSecValueData as String] = data
            #if os(iOS)
            newItem[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            #endif
            let added = SecItemAdd(newItem as CFDictionary, nil)
            if added == errSecDuplicateItem {
                try check(SecItemUpdate(query as CFDictionary, update))
            } else {
                try check(added)
            }
        } else {
            try check(status)
        }
    }

    public func remove(for serverURL: URL) throws {
        let status = SecItemDelete(item(for: serverURL) as CFDictionary)
        if status != errSecItemNotFound { try check(status) }
    }

    private func item(for serverURL: URL) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: serverURL.absoluteString,
        ]
    }

    private func check(_ status: OSStatus) throws {
        guard status == errSecSuccess else { throw SwBTokenStoreError(status: status) }
    }
}

public final class MemoryTokenStore: TokenStore, @unchecked Sendable {
    private let lock = NSLock()
    private var credentials: [URL: Data] = [:]

    public init() {}

    public func load(for serverURL: URL) -> Data? {
        lock.withLock { credentials[serverURL] }
    }

    public func save(_ data: Data, for serverURL: URL) {
        lock.withLock { credentials[serverURL] = data }
    }

    public func remove(for serverURL: URL) {
        lock.withLock { credentials[serverURL] = nil }
    }
}
