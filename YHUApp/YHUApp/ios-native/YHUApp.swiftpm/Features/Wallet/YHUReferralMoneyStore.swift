import Foundation
import Combine
import CryptoKit

struct YHUReferralWithdrawal {
    var amount = ""
    var bankCountry = ""
    var bankName = ""
    var accountName = ""
    var accountNumber = ""

    func request() throws -> (minor: Int, body: [String: String]) {
        let clean = [amount, bankCountry, bankName, accountName, accountNumber].map {
            $0.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        let parts = clean[0].split(separator: ".", omittingEmptySubsequences: false)
        guard clean[0].range(of: #"^[0-9]{1,7}(?:\.[0-9]{1,2})?$"#, options: .regularExpression) != nil,
              let whole = Int(parts[0]),
              (2...80).contains(clean[1].utf16.count),
              (2...120).contains(clean[2].utf16.count),
              (2...120).contains(clean[3].utf16.count),
              clean[4].range(of: #"^[A-Za-z0-9 -]{4,40}$"#, options: .regularExpression) != nil,
              clean[4].range(of: #"[A-Za-z0-9]"#, options: .regularExpression) != nil else {
            throw YHUReferralMoneyStore.failure("Enter a valid USD amount and bank account details.")
        }
        let cents = parts.count == 2 ? (Int(parts[1]) ?? 0) * (parts[1].count == 1 ? 10 : 1) : 0
        let minor = whole * 100 + cents
        guard (1...100_000_000).contains(minor) else {
            throw YHUReferralMoneyStore.failure("Enter a USD amount between 0.01 and 1,000,000.00.")
        }
        return (minor, ["amount": "\(whole)." + String(format: "%02d", cents), "bankCountry": clean[1],
                        "bankName": clean[2], "accountName": clean[3], "accountNumber": clean[4]])
    }
}

@MainActor
final class YHUReferralMoneyStore: ObservableObject {
    struct Balance: Decodable {
        let currency: String
        let availableMinor: Int
        let earnedMinor: Int
        let reservedMinor: Int
        let paidMinor: Int
        let heldMinor: Int
        let payingReferrals: Int
    }

    struct Withdrawal: Decodable, Identifiable {
        let id: String
        let amount: Decimal
        let currency: String
        let status: String
        let createdAt: String?
    }

    struct Snapshot: Decodable {
        let success: Bool
        let balance: Balance
        let commissionRatePercent: Double
        let withdrawals: [Withdrawal]
    }

    @Published private(set) var snapshot: Snapshot?
    @Published private(set) var loading = false
    @Published private(set) var submitting = false
    @Published private(set) var hasPending = false
    @Published private(set) var errorText = ""
    @Published private(set) var notice = ""

    private static let endpoint = "/api/payouts/referral-money"
    private var snapshotToken: String?
    private var retryBody: [String: String]?

    nonisolated static func failure(_ message: String) -> NSError {
        NSError(domain: "YHUReferralMoney", code: 400, userInfo: [NSLocalizedDescriptionKey: message])
    }

    private func token() throws -> String {
        guard let current = try YHUKeychain.read(), !current.isEmpty else { throw URLError(.userAuthenticationRequired) }
        return current
    }

    private func pendingKey(_ token: String) async throws -> String {
        let reply = try await YHUAPI.requestObject("/api/universe/profile", expectedToken: token)
        let profile = YHUWalletData.object(reply["profile"] ?? reply["user"])
        let userID = YHUWalletData.text(profile, "id", "uid")
        guard !userID.isEmpty, try self.token() == token else { throw URLError(.userAuthenticationRequired) }
        return "yhu.pending.referral.wallet.v1." + SHA256.hash(data: Data(userID.utf8)).map {
            String(format: "%02x", $0)
        }.joined()
    }

    private func read(_ token: String) async throws -> Snapshot {
        let reply = try await YHUAPI.requestObject(Self.endpoint, expectedToken: token)
        let data = try JSONSerialization.data(withJSONObject: reply)
        let value = try JSONDecoder().decode(Snapshot.self, from: data)
        let b = value.balance
        guard value.success, b.currency == "USD", b.availableMinor >= 0, b.earnedMinor >= 0,
              b.reservedMinor >= 0, b.paidMinor >= 0, b.heldMinor >= 0, b.payingReferrals >= 0,
              (0.0...100.0).contains(value.commissionRatePercent), try self.token() == token else {
            throw Self.failure("YHU did not return a verified USD referral balance.")
        }
        return value
    }

    private func recordID(_ requestID: String) -> String { "referral_withdrawal_" + requestID }

    func load() async {
        guard !loading, !submitting else { return }
        loading = true
        errorText = ""
        defer { loading = false }
        do {
            let current = try token()
            if snapshotToken != current {
                snapshot = nil
                notice = ""
                hasPending = false
                retryBody = nil
                snapshotToken = current
            }
            let key = try await pendingKey(current)
            let fresh = try await read(current)
            snapshot = fresh
            if let stored = UserDefaults.standard.string(forKey: key),
               let uuid = UUID(uuidString: stored) {
                hasPending = true
                let id = recordID(uuid.uuidString.lowercased())
                if fresh.withdrawals.contains(where: { $0.id == id }) {
                    confirmed(key)
                }
            } else {
                hasPending = false
            }
        } catch {
            if (try? token()) != snapshotToken { snapshot = nil }
            errorText = error.localizedDescription
        }
    }

    private func confirmed(_ key: String) {
        UserDefaults.standard.removeObject(forKey: key)
        hasPending = false
        retryBody = nil
        notice = "Withdrawal request confirmed. No new withdrawal was sent from this screen."
    }

    func submit(_ draft: YHUReferralWithdrawal) async -> Bool {
        guard !loading, !submitting else { return false }
        submitting = true
        errorText = ""
        notice = ""
        defer { submitting = false }
        do {
            let current = try token()
            guard snapshotToken == current else {
                throw Self.failure("Your YHU account changed. Reopen Wallet before submitting.")
            }
            let key = try await pendingKey(current)
            let fresh = try await read(current)
            snapshot = fresh

            let pendingUUID = UserDefaults.standard.string(forKey: key).flatMap { UUID(uuidString: $0) }
            let savedID = pendingUUID?.uuidString.lowercased()
            if let savedID {
                let id = recordID(savedID)
                if fresh.withdrawals.contains(where: { $0.id == id }) {
                    confirmed(key)
                    return true
                }
                do {
                    let reply = try await YHUAPI.requestObject("/api/payouts/my-ledger/" + id, expectedToken: current)
                    let payout = YHUWalletData.object(reply["payout"])
                    guard reply["success"] as? Bool == true,
                          YHUWalletData.text(payout, "id") == id,
                          YHUWalletData.text(payout, "sourceFeature") == "universe_referral_withdrawal" else {
                        throw Self.failure("The prior referral withdrawal could not be verified.")
                    }
                    confirmed(key)
                    return true
                } catch let error as NSError where error.domain == "YHU" && error.code == 404 {
                    // Never generate a new ID on an unknown result; the existing ID is safe to replay.
                }
            }

            let (minor, fields) = try draft.request()
            if let retryBody, savedID != nil, retryBody != fields {
                throw Self.failure("A previous request is not confirmed. Re-enter the same amount and bank details.")
            }
            // The server rechecks available cents under its account lock on a new request.
            // A replay may already have reserved the balance and must reuse its original UUID.
            guard savedID != nil || minor <= fresh.balance.availableMinor else {
                throw Self.failure("This amount exceeds your available referral balance.")
            }
            let requestID = savedID ?? UUID().uuidString.lowercased()
            let id = recordID(requestID)
            var body = fields
            body["requestId"] = requestID
            // Keep only the UUID on disk; bank details remain in memory and in the authorized POST.
            UserDefaults.standard.set(requestID, forKey: key)
            retryBody = fields
            hasPending = true

            do {
                let reply = try await YHUAPI.requestObject(Self.endpoint + "/withdrawals", method: "POST",
                                                           json: body, expectedToken: current)
                let row = YHUWalletData.object(reply["withdrawal"])
                guard reply["success"] as? Bool == true, YHUWalletData.text(row, "id") == id,
                      YHUWalletData.text(row, "currency") == "USD",
                      !YHUWalletData.text(row, "status").isEmpty,
                      let receipt = try? JSONDecoder().decode(Withdrawal.self,
                          from: JSONSerialization.data(withJSONObject: row)),
                      receipt.amount == Decimal(minor) / Decimal(100), try token() == current else {
                    throw Self.failure("YHU did not confirm this exact withdrawal. Refresh before trying again.")
                }
            } catch let problem as NSError where savedID == nil && problem.domain == "YHU" && problem.code == 400 {
                UserDefaults.standard.removeObject(forKey: key)
                hasPending = false
                retryBody = nil
                throw problem
            }

            confirmed(key)
            notice = "Withdrawal request submitted for review. No funds have been sent by submitting it."
            if let fresh = try? await read(current) {
                snapshot = fresh
            } else {
                snapshot = nil
                if (try? token()) == current {
                    errorText = "Request confirmed. Refresh to see the latest balance and history."
                } else {
                    notice = ""
                }
            }
            return (try? token()) == current
        } catch {
            if (try? token()) != snapshotToken {
                snapshot = nil
                retryBody = nil
                hasPending = false
            }
            errorText = error.localizedDescription
            return false
        }
    }
}
