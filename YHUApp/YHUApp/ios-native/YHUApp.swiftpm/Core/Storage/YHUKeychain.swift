import Foundation
import Security

enum YHUKeychain {
    // Preserve the existing Keychain namespace; it is not the app Bundle ID.
    private static let service = "com.younghustlersuniverse.yhuapp"
    private static let account = "native-member-jwt"
    private static var query: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service, kSecAttrAccount as String: account]
    }
    private static func failure(_ status: OSStatus) -> NSError {
        NSError(domain: "YHUKeychain", code: Int(status), userInfo: [
            NSLocalizedDescriptionKey: "Secure session storage is unavailable. Unlock this device and retry."
        ])
    }
    static func read() throws -> String? {
        var request = query
        request[kSecReturnData as String] = true
        request[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(request as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess else { throw failure(status) }
        guard let data = result as? Data,
              let token = String(data: data, encoding: .utf8), !token.isEmpty else {
            throw failure(errSecDecode)
        }
        return token
    }
    static func save(_ token: String) throws {
        guard !token.isEmpty else { throw failure(errSecParam) }
        let attributes: [String: Any] = [
            kSecValueData as String: Data(token.utf8),
            kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        ]
        var status = SecItemUpdate(query as CFDictionary, attributes as CFDictionary)
        if status == errSecItemNotFound {
            var addition = query
            attributes.forEach { addition[$0.key] = $0.value }
            status = SecItemAdd(addition as CFDictionary, nil)
        }
        guard status == errSecSuccess else { throw failure(status) }
    }
    static func remove() throws {
        let status = SecItemDelete(query as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw failure(status) }
    }
}
