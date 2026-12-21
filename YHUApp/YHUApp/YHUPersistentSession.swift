import Foundation
import Security
import Capacitor

// Refresh credentials never enter the WebView or JavaScript storage.
private struct YHUVaultRecord: Codable {
    var id: String
    var uid: String
    var key: String
    var pending: String?
    var enrolled = false
    var revoked = false
}
private struct YHUVaultReply {
    var status: String
    var token: String? = nil
}
private final class YHURejectRedirect: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}
private actor YHUPersistentVault {
    private let service = "com.younghustlersuniverse.app.native-session.v1"
    private let origin = "https://www.younghustlersuniverse.com/api/native-session/"
    private let session: URLSession = {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false
        config.timeoutIntervalForRequest = 8
        config.timeoutIntervalForResource = 12
        return URLSession(configuration: config, delegate: YHURejectRedirect(), delegateQueue: nil)
    }()
    private var generation = 0
    private var active = false
    private var lookup: [String: Any] {
        [kSecClass as String: kSecClassGenericPassword,
         kSecAttrService as String: service,
         kSecAttrAccount as String: "current"]
    }
    private func read() throws -> YHUVaultRecord? {
        var query = lookup
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary, &result)
        if status == errSecItemNotFound { return nil }
        guard status == errSecSuccess, let data = result as? Data else { throw NSError(domain: "YHUKeychain", code: Int(status)) }
        return try JSONDecoder().decode(YHUVaultRecord.self, from: data)
    }
    private func write(_ record: YHUVaultRecord) throws {
        let data = try JSONEncoder().encode(record)
        let status = SecItemUpdate(lookup as CFDictionary, [kSecValueData as String: data] as CFDictionary)
        if status == errSecItemNotFound {
            var query = lookup
            query[kSecValueData as String] = data
            query[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            let added = SecItemAdd(query as CFDictionary, nil)
            guard added == errSecSuccess else { throw NSError(domain: "YHUKeychain", code: Int(added)) }
        } else if status != errSecSuccess {
            throw NSError(domain: "YHUKeychain", code: Int(status))
        }
    }
    private func erase() throws {
        let status = SecItemDelete(lookup as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else { throw NSError(domain: "YHUKeychain", code: Int(status)) }
    }
    private func randomKey() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        let status = bytes.withUnsafeMutableBytes { buf in
            SecRandomCopyBytes(kSecRandomDefault, buf.count, buf.baseAddress!)
        }
        guard status == errSecSuccess else { throw NSError(domain: "YHUKeychain", code: Int(status)) }
        return bytes.map { String(format: "%02x", $0) }.joined()
    }
    private func post(_ path: String, _ body: [String:String], token: String? = nil) async throws -> (Int, String?) {
        var request = URLRequest(url: URL(string: origin + path)!)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token = token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        request.httpBody = try JSONEncoder().encode(body)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw NSError(domain: "YHUSession", code: 1) }
        let payload = (try? JSONSerialization.jsonObject(with: data)) as? [String:Any]
        return (http.statusCode, payload?["token"] as? String)
    }
    func status(uid: String) -> YHUVaultReply {
        do {
            guard let record = try read(), !record.revoked, record.uid == uid else { return YHUVaultReply(status: "missing") }
            return YHUVaultReply(status: record.enrolled ? "ready" : "pending")
        } catch { return YHUVaultReply(status: "transient") }
    }
    func enroll(uid: String, token: String) async -> YHUVaultReply {
        if active { return YHUVaultReply(status: "transient") }
        active = true; defer { active = false }
        do {
            if let existing = try read(), existing.revoked || existing.uid != uid {
                let cleared = await revoke()
                guard cleared.status == "revoked" else { return YHUVaultReply(status: "transient") }
            }
            var record: YHUVaultRecord
            if let existing = try read(), existing.uid == uid, !existing.revoked {
                if existing.enrolled { return YHUVaultReply(status: "ready") }
                record = existing
            } else {
                record = YHUVaultRecord(id: UUID().uuidString.lowercased(), uid: uid, key: try randomKey())
                try write(record)
            }
            let epoch = generation
            let (status, _) = try await post("enroll", ["id":record.id,"key":record.key], token:token)
            guard epoch == generation else { return YHUVaultReply(status: "invalid") }
            if status == 200 {
                record.enrolled = true; try write(record)
                return YHUVaultReply(status: "ready")
            }
            if [400,401,403,409,410].contains(status) {
                try erase(); return YHUVaultReply(status: "invalid")
            }
            return YHUVaultReply(status: "transient")
        } catch { return YHUVaultReply(status: "transient") }
    }
    func renew(uid: String) async -> YHUVaultReply {
        if active { return YHUVaultReply(status: "transient") }
        active = true; defer { active = false }
        do {
            guard var record = try read(), !record.revoked, record.uid == uid else { return YHUVaultReply(status: "missing") }
            if record.pending == nil { record.pending = try randomKey(); try write(record) }
            guard let next = record.pending else { return YHUVaultReply(status: "transient") }
            let epoch = generation
            let (status, token) = try await post("refresh", ["id":record.id,"key":record.key,"nextKey":next])
            guard epoch == generation else { return YHUVaultReply(status: "invalid") }
            if status == 200, let token = token, !token.isEmpty {
                record.key = next; record.pending = nil; record.enrolled = true; try write(record)
                return YHUVaultReply(status: "renewed",token:token)
            }
            if [400,401,403,410].contains(status) {
                try erase(); return YHUVaultReply(status: "invalid")
            }
            return YHUVaultReply(status: "transient")
        } catch { return YHUVaultReply(status: "transient") }
    }
    func revoke() async -> YHUVaultReply {
        generation += 1
        let epoch = generation
        do {
            guard var record = try read() else { return YHUVaultReply(status: "revoked") }
            record.revoked = true; try write(record)
            // Keep a tombstone if offline; the next login retries revocation.
            let (first, _) = try await post("revoke", ["id":record.id,"key":record.key])
            guard first == 200 else { return YHUVaultReply(status: "transient") }
            if let pending = record.pending {
                let (second, _) = try await post("revoke", ["id":record.id,"key":pending])
                guard second == 200 else { return YHUVaultReply(status: "transient") }
            }
            if generation == epoch { try erase() }
            return YHUVaultReply(status: "revoked")
        } catch { return YHUVaultReply(status: "transient") }
    }
}

@objc(YHUPersistentSessionPlugin)
public class YHUPersistentSessionPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "YHUPersistentSessionPlugin"
    public let jsName = "YHUPersistentSession"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name:"status",returnType:CAPPluginReturnPromise),
        CAPPluginMethod(name:"enroll",returnType:CAPPluginReturnPromise),
        CAPPluginMethod(name:"renew",returnType:CAPPluginReturnPromise),
        CAPPluginMethod(name:"revoke",returnType:CAPPluginReturnPromise)
    ]
    private let vault = YHUPersistentVault()
    private func respond(_ call: CAPPluginCall, _ reply: YHUVaultReply) {
        var payload: [String:Any] = ["status":reply.status]
        if let token = reply.token { payload["token"] = token }
        call.resolve(payload)
    }
    @objc func status(_ call: CAPPluginCall) {
        guard let uid = call.getString("uid"), !uid.isEmpty else { call.resolve(["status":"missing"]); return }
        Task { respond(call, await vault.status(uid:uid)) }
    }
    @objc func enroll(_ call: CAPPluginCall) {
        guard let uid = call.getString("uid"), let token = call.getString("token"), !uid.isEmpty, !token.isEmpty else { call.resolve(["status":"invalid"]); return }
        Task { respond(call, await vault.enroll(uid:uid,token:token)) }
    }
    @objc func renew(_ call: CAPPluginCall) {
        guard let uid = call.getString("uid"), !uid.isEmpty else { call.resolve(["status":"invalid"]); return }
        Task { respond(call, await vault.renew(uid:uid)) }
    }
    @objc func revoke(_ call: CAPPluginCall) {
        Task { respond(call, await vault.revoke()) }
    }
}
class YHUPersistentSessionViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(YHUPersistentSessionPlugin())
    }
}
