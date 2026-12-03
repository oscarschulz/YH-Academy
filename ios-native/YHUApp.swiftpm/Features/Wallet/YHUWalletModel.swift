import Foundation
import Combine
import CryptoKit

// YHU_DASHBOARD_P5_WALLET_MODEL_20261120
// Financial records are read from the authenticated YHU backend.

enum YHUWalletData {
    static let currencies = ["USD", "EUR", "NGN", "PHP", "INR"]
    static let methods = ["local_bank", "card", "crypto"]

    static func object(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    static func rows(_ value: Any?) -> [[String: Any]] {
        (value as? [Any] ?? []).compactMap {
            $0 as? [String: Any]
        }
    }

    static func text(
        _ value: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let result = value[key] as? String,
               !result.isEmpty {
                return result
            }
        }
        return ""
    }

    static func amount(_ value: Any?) -> Double {
        if let n = value as? NSNumber {
            return n.doubleValue
        }
        if let s = value as? String {
            return Double(s) ?? 0
        }
        return 0
    }

    static func money(
        _ amount: Double,
        _ currency: String
    ) -> String {
        let f = NumberFormatter()
        f.numberStyle = .currency
        f.currencyCode = currency
        f.maximumFractionDigits = 2

        return f.string(
            from: NSNumber(value: amount)
        ) ?? "\(currency) \(String(format: "%.2f", amount))"
    }

    static func label(_ value: String) -> String {
        value
            .replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "-", with: " ")
            .capitalized
    }

    static func title(
        _ item: [String: Any],
        payout: Bool
    ) -> String {
        let parts = [
            text(item, "sourceDivision"),
            text(item, "sourceFeature")
        ].filter { !$0.isEmpty }

        return parts.isEmpty
            ? (payout ? "Payout Record" : "Payment Record")
            : parts.map(label).joined(separator: " ")
    }

    static func methodLabel(_ raw: String) -> String {
        switch raw {
        case "local_bank": return "Local Bank"
        case "card": return "Card Payment"
        case "crypto": return "Crypto Payment"
        case "card_bank_wallet":
            return "Card, Bank, or Wallet"
        case "bank": return "Bank Payment"
        case "wallet": return "Wallet Payment"
        case "manual": return "Manual Review"
        default:
            return raw.isEmpty
                ? "Payment Method Pending"
                : label(raw)
        }
    }

    static func methodHint(
        _ item: [String: Any]
    ) -> String {
        let key = text(
            item, "id", "provider", "label"
        ).lowercased()

        let status = text(
            item, "status"
        ).lowercased()

        if status == "setup_required" {
            return "Needs provider setup before payments can be completed."
        }
        if key.contains("stripe") {
            return "Card and bank payments through Stripe."
        }
        if key.contains("oxapay") || key.contains("crypto") {
            return "Crypto invoice payment option."
        }
        if key.contains("local_bank") {
            return "Admin-reviewed local bank payout route."
        }
        if key.contains("card") {
            return "Admin-reviewed card payout route."
        }
        if key.contains("manual") {
            return "Admin confirmation fallback route."
        }
        return "Available inside the YH wallet economy."
    }
}

struct YHUWalletWithdrawal {
    var amount = ""
    var currency = "USD"
    var method = "local_bank"
    var bankCountry = ""
    var bankName = ""
    var accountName = ""
    var accountNumber = ""
    var cryptoCurrency = ""
    var cryptoNetwork = ""
    var walletAddress = ""

    func payload() throws -> [String: Any] {
        let clean = amount.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        let decimal = Decimal(
            string: clean,
            locale: Locale(identifier: "en_US_POSIX")
        )

        let parts = clean.split(
            separator: ".",
            omittingEmptySubsequences: false
        )

        guard let decimal,
              decimal > 0,
              YHUWalletData.currencies.contains(currency),
              YHUWalletData.methods.contains(method),
              parts.count <= 2,
              (
                !clean.contains(".")
                || (parts.last?.count ?? 0) <= 2
              )
        else {
            throw NSError(
                domain: "YHUWallet",
                code: 400,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Enter a positive amount (up to 2 decimal places), currency and payout method."
                ]
            )
        }

        let required = [bankCountry, bankName, accountName, accountNumber]
            .allSatisfy { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

        if method == "local_bank" && !required {
            throw NSError(domain: "YHUWallet", code: 400, userInfo: [
                NSLocalizedDescriptionKey: "Complete bank country, bank name, account name and account number."
            ])
        }

        if method == "card" && (accountName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || accountNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty) {
            throw NSError(domain: "YHUWallet", code: 400, userInfo: [
                NSLocalizedDescriptionKey: "Complete the cardholder name and card number."
            ])
        }

        if method == "crypto" && [cryptoCurrency, cryptoNetwork, walletAddress]
            .contains(where: { $0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }) {
            throw NSError(domain: "YHUWallet", code: 400, userInfo: [
                NSLocalizedDescriptionKey: "Complete crypto currency, network and wallet address."
            ])
        }

        // Match Web withdrawal request fields.
        // No payout details are persisted locally.
        return [
            "sourceDivision": "wallet",
            "sourceFeature": "universal_withdrawal",
            "amount": NSDecimalNumber(decimal: decimal),
            "currency": currency,
            "method": method,
            "bankCountry": bankCountry,
            "bankName": bankName,
            "accountName": accountName,
            "accountNumber": method == "local_bank" ? accountNumber : "",
            "cardNumber": method == "card" ? accountNumber : "",
            "cryptoCurrency": cryptoCurrency,
            "cryptoNetwork": cryptoNetwork,
            "walletAddress": walletAddress,
            "note": walletAddress
        ]
    }
}

@MainActor
final class YHUWalletStore: ObservableObject {
    @Published private(set) var loaded = false
    @Published private(set) var loading = false
    @Published private(set) var submitting = false
    @Published private(set) var errorText = ""
    @Published private(set) var notice = ""
    @Published private(set) var currency = "USD"

    @Published private(set) var paymentMethods: [[String: Any]] = []
    @Published private(set) var payoutMethods: [[String: Any]] = []
    @Published private(set) var balance: [String: Any] = [:]
    @Published private(set) var payments: [[String: Any]] = []
    @Published private(set) var payouts: [[String: Any]] = []

    // YHU_DASH_CONSOLIDATED_20261121_V1 — account-scoped wallet snapshot.
    private var snapshotToken = ""

    var available: Double {
        YHUWalletData.amount(balance["available"])
    }

    var approved: Double {
        YHUWalletData.amount(balance["approvedEarnings"])
    }

    var reserved: Double {
        YHUWalletData.amount(balance["reservedWithdrawals"])
    }

    func load(currency requested: String = "USD") async {
        guard !loading, !submitting,
              YHUWalletData.currencies.contains(requested)
        else { return }

        loading = true
        errorText = ""
        notice = ""

        defer { loading = false }

        do {
            guard let sessionToken = try YHUKeychain.read(),
                  !sessionToken.isEmpty
            else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Please log in again to access your wallet."
                    ]
                )
            }

            if sessionToken != snapshotToken {
                loaded = false
                paymentMethods = []
                payoutMethods = []
                balance = [:]
                payments = []
                payouts = []
                snapshotToken = sessionToken
            }

            async let a = YHUAPI.requestObject(
                "/api/payments/options"
            )
            async let b = YHUAPI.requestObject(
                "/api/payouts/options"
            )
            async let c = YHUAPI.requestObject(
                "/api/payouts/balance?currency=\(requested)"
            )
            async let d = YHUAPI.requestObject(
                "/api/payments/my-ledger"
            )
            async let e = YHUAPI.requestObject(
                "/api/payouts/my-ledger"
            )

            let (paymentOptions, payoutOptions,
                 balanceResult, paymentHistory, payoutHistory)
                = try await (a, b, c, d, e)

            guard (try? YHUKeychain.read()) == sessionToken else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Session changed. Refresh after signing in."
                    ]
                )
            }

            guard paymentOptions["paymentProviders"] is [Any],
                  payoutOptions["payoutMethods"] is [Any],
                  balanceResult["balance"] is [String: Any],
                  paymentHistory["payments"] is [Any],
                  payoutHistory["payouts"] is [Any]
            else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 502,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Wallet data was incomplete. Please refresh."
                    ]
                )
            }

            paymentMethods = YHUWalletData.rows(
                paymentOptions["paymentProviders"]
            )
            payoutMethods = YHUWalletData.rows(
                payoutOptions["payoutMethods"]
            )
            balance = YHUWalletData.object(
                balanceResult["balance"]
            )
            payments = YHUWalletData.rows(
                paymentHistory["payments"]
            )
            payouts = YHUWalletData.rows(
                payoutHistory["payouts"]
            )

            let serverCurrency = YHUWalletData.text(
                balance, "currency"
            ).uppercased()

            currency = serverCurrency.isEmpty
                ? requested : serverCurrency

            loaded = true
        } catch {
            // Preserve valid financial data on failed refresh.
            // Never retain another account's snapshot.
            if (try? YHUKeychain.read()) != snapshotToken {
                loaded = false
                paymentMethods = []
                payoutMethods = []
                balance = [:]
                payments = []
                payouts = []
                snapshotToken = ""
            }

            errorText = error.localizedDescription
        }
    }

    // YHU_WD_IDEMPOTENCY_20261121_V1: preserve withdrawal identity across timeouts and restarts.
    func submit(_ draft: YHUWalletWithdrawal) async -> Bool {
        guard !loading, !submitting else { return false }

        var payload: [String: Any]

        do {
            payload = try draft.payload()
        } catch {
            errorText = error.localizedDescription
            return false
        }

        submitting = true
        errorText = ""
        defer { submitting = false }

        do {
            guard let sessionToken = try YHUKeychain.read(),
                  !sessionToken.isEmpty else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Please log in again to request a withdrawal."
                    ]
                )
            }

            let requestBytes = try JSONSerialization.data(
                withJSONObject: payload,
                options: [.sortedKeys]
            )

            let signature = SHA256.hash(data: requestBytes)
                .map { String(format: "%02x", $0) }
                .joined()

            let segments = sessionToken.split(
                separator: ".",
                omittingEmptySubsequences: false
            )

            guard segments.count == 3 else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Please sign in again before withdrawing."
                    ]
                )
            }

            var encoded = String(segments[1])
                .replacingOccurrences(of: "-", with: "+")
                .replacingOccurrences(of: "_", with: "/")

            encoded += String(
                repeating: "=",
                count: (4 - encoded.count % 4) % 4
            )

            guard let claimsData = Data(base64Encoded: encoded),
                  let claims = (
                    try? JSONSerialization.jsonObject(
                        with: claimsData
                    )
                  ) as? [String: Any],
                  let accountID = claims["id"] as? String,
                  !accountID.isEmpty
            else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Unable to verify account for withdrawal."
                    ]
                )
            }

            let accountHash = SHA256.hash(
                data: Data(accountID.utf8)
            )
                .map { String(format: "%02x", $0) }
                .joined()

            let pendingKey =
                "yhu.pending.withdrawal.v1." + accountHash

            var saved = UserDefaults.standard.dictionary(
                forKey: pendingKey
            )

            if let oldID = saved?["id"] as? String,
               !oldID.isEmpty,
               (saved?["signature"] as? String) != signature {

                let history = try await YHUAPI.requestObject(
                    "/api/payouts/my-ledger"
                )

                let items = history["payouts"]
                    as? [[String: Any]] ?? []

                if items.contains(where: {
                    ($0["sourceRecordId"] as? String) == oldID
                }) {
                    UserDefaults.standard.removeObject(
                        forKey: pendingKey
                    )
                    saved = nil
                } else {
                    throw NSError(
                        domain: "YHUWallet",
                        code: 409,
                        userInfo: [
                            NSLocalizedDescriptionKey:
                                "A previous withdrawal result is uncertain. Retry the same details or check payout history."
                        ]
                    )
                }
            }

            let requestID = (saved?["id"] as? String)
                ?? ("wd_" + UUID().uuidString.lowercased())

            payload["sourceRecordId"] = requestID

            // No raw bank or crypto destination stored locally.
            UserDefaults.standard.set(
                [
                    "id": requestID,
                    "signature": signature
                ],
                forKey: pendingKey
            )

            do {
                _ = try await YHUAPI.requestObject(
                    "/api/payouts/withdrawal-requests",
                    method: "POST",
                    json: payload
                )

                UserDefaults.standard.removeObject(
                    forKey: pendingKey
                )

            } catch {
                let legacyStatus = (error as? YHUAPIError)?.status
                let objectError = error as NSError
                let status = legacyStatus
                    ?? (objectError.domain == "YHU" ? objectError.code : 0)
                if status == 400 || status == 422 {
                    UserDefaults.standard.removeObject(
                        forKey: pendingKey
                    )
                }
                throw error
            }

            guard (try? YHUKeychain.read()) == sessionToken else {
                throw NSError(
                    domain: "YHUWallet",
                    code: 401,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Session changed. Check payout history before retrying."
                    ]
                )
            }

            submitting = false
            await load(currency: draft.currency)

            notice =
                "Withdrawal request submitted for admin review."

            return true
        } catch {
            errorText = error.localizedDescription
            return false
        }
    }
}

// YHU_P5_MODEL_END_20261120
