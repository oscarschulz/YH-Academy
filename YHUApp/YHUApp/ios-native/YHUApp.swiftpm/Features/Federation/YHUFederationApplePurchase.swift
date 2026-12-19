import CryptoKit
import Foundation
import StoreKit
import SwiftUI

@MainActor
final class YHUFederationApplePurchase: ObservableObject {
    struct Quote: Equatable {
        let productID: String
        let currency: String
        let milliunits: Int
        let storefront: String

        init?(_ row: [String: Any], storefront expected: String) {
            guard let id = row["productId"] as? String,
                  id.hasPrefix("com.younghustlersuniverse.federation.lead."),
                  let currency = row["currency"] as? String,
                  currency.range(of: "^[A-Z]{3}$", options: .regularExpression) != nil,
                  let amount = row["priceMilliunits"] as? Int, amount > 0,
                  let storefront = row["storefront"] as? String, storefront == expected else { return nil }
            productID = id
            self.currency = currency
            milliunits = amount
            self.storefront = storefront
        }

        func matches(_ product: Product) -> Bool {
            let style = product.priceFormatStyle
            return product.id == productID && product.type == .consumable &&
                style.locale.identifier != "xx_XX" && style.currencyCode == currency &&
                product.price == Decimal(milliunits) / Decimal(1000)
        }
    }

    private struct Pending: Codable {
        let id: String
        let productID: String
        let binding: UUID
        var transactionID: String?
    }

    // Keep off until the live order/settlement endpoints and transaction
    // ownership with the existing badge purchase SDK have passed sandbox QA.
    private static let releaseEnabled = false
    @Published private(set) var displayPrice: String?
    @Published private(set) var pending = false
    @Published private(set) var busy = false
    @Published private(set) var settled = false
    @Published private(set) var message = ""
    private var quote: Quote?
    private var sessionToken: String?
    private var orderKey: String?
    private var requestID: String?

    private func path(_ request: String) -> String {
        "/api/federation/connect/requests/" + request + "/apple-checkout"
    }

    func configure(request: String, account: String) async {
        guard Self.releaseEnabled, !busy,
              !account.isEmpty, let token = try? YHUKeychain.read(), !token.isEmpty else { return }
        self.requestID = request
        sessionToken = token
        let digest = SHA256.hash(data: Data((account + "|" + request).utf8))
        orderKey = "yhu.federation.apple." + digest.map { String(format: "%02x", $0) }.joined()
        pending = readPending() != nil
        if pending { await retryConfirmation() }
        else { await loadQuote() }
    }

    private func loadQuote() async {
        displayPrice = nil
        quote = nil
        guard let token = sessionToken, let request = requestID,
              let storefront = await Storefront.current else { return }
        do {
            let reply = try await YHUAPI.requestObject(path(request) + "/quote?storefront=" + storefront.countryCode,
                expectedToken: token)
            guard reply["success"] as? Bool == true, reply["available"] as? Bool == true,
                  let payload = reply["quote"] as? [String: Any],
                  let quote = Quote(payload, storefront: storefront.countryCode),
                  let product = try await Product.products(for: [quote.productID]).first,
                  quote.matches(product), accountIsCurrent else { return }
            self.quote = quote
            displayPrice = product.displayPrice
        } catch {
            // No quote means no Buy affordance on this app or storefront.
        }
    }

    func purchase() async {
        guard Self.releaseEnabled, !busy, !pending, !settled, accountIsCurrent,
              let quote, let request = requestID, let token = sessionToken,
              let key = orderKey else { return }
        busy = true
        message = ""
        defer { busy = false }
        do {
            guard let country = await Storefront.current?.countryCode, country == quote.storefront,
                  let product = try await Product.products(for: [quote.productID]).first,
                  quote.matches(product), product.displayPrice == displayPrice,
                  accountIsCurrent else {
                message = "Apple’s price or storefront changed. Refresh before trying again."
                self.quote = nil
                displayPrice = nil
                return
            }
            let result = try await YHUAPI.requestObject(path(request) + "/order", method: "POST",
                json: ["storefront": country, "productId": quote.productID, "currency": quote.currency,
                       "priceMilliunits": quote.milliunits], expectedToken: token)
            guard result["success"] as? Bool == true, let row = result["order"] as? [String: Any],
                  Quote(row, storefront: country) == quote,
                  let id = row["orderId"] as? String, UUID(uuidString: id) != nil,
                  let bindingString = row["appAccountToken"] as? String, let binding = UUID(uuidString: bindingString),
                  accountIsCurrent else { throw URLError(.cannotParseResponse) }
            guard let latestCountry = await Storefront.current?.countryCode, latestCountry == country,
                  let latest = try await Product.products(for: [quote.productID]).first,
                  quote.matches(latest), latest.displayPrice == displayPrice, accountIsCurrent else {
                message = "Apple’s price or storefront changed. No purchase was started."
                self.quote = nil
                displayPrice = nil
                return
            }
            var order = Pending(id: id, productID: quote.productID, binding: binding, transactionID: nil)
            try save(order, key: key)
            pending = true
            guard accountIsCurrent else { return }
            let purchaseResult = try await latest.purchase(options: [.appAccountToken(binding)])
            switch purchaseResult {
            case .success(let verification):
                guard case .verified(let transaction) = verification else {
                    message = "Apple has not verified this purchase. Check again before paying."
                    return
                }
                guard matches(transaction, order: order) else {
                    message = "This Apple purchase could not be matched to the YHU order."
                    return
                }
                order.transactionID = String(transaction.id)
                try save(order, key: key)
                try await confirm(order, transaction: transaction)
            case .pending:
                message = "This purchase is pending with Apple. Do not pay again."
            case .userCancelled:
                UserDefaults.standard.removeObject(forKey: key)
                pending = false
                message = "Purchase canceled."
            @unknown default:
                message = "Purchase status is not confirmed. Check again before paying."
            }
        } catch {
            message = pending ? "Payment is not confirmed yet. Use Check Apple Payment instead of paying again." :
                "Apple checkout is temporarily unavailable."
        }
    }

    func retryConfirmation() async {
        guard Self.releaseEnabled, !busy, accountIsCurrent, var order = readPending(), let key = orderKey else { return }
        busy = true
        defer { busy = false }
        do {
            for await result in StoreKit.Transaction.unfinished {
                guard accountIsCurrent else { return }
                guard case .verified(let transaction) = result, matches(transaction, order: order),
                      order.transactionID == nil || order.transactionID == String(transaction.id) else { continue }
                order.transactionID = String(transaction.id)
                try save(order, key: key)
                try await confirm(order, transaction: transaction)
                return
            }
            if order.transactionID != nil {
                try await confirm(order, transaction: nil)
            } else {
                message = "There is no confirmed Apple transaction for this order yet. Do not pay again."
            }
        } catch {
            message = "YHU could not confirm the payment yet. Check again later."
        }
    }

    private var accountIsCurrent: Bool {
        guard let token = sessionToken, !token.isEmpty else { return false }
        return (try? YHUKeychain.read()) == token
    }

    private func matches(_ transaction: StoreKit.Transaction, order: Pending) -> Bool {
        transaction.productID == order.productID && transaction.productType == .consumable &&
            transaction.appAccountToken == order.binding && transaction.revocationDate == nil
    }

    private func confirm(_ order: Pending, transaction: StoreKit.Transaction?) async throws {
        guard accountIsCurrent, let request = requestID, let token = sessionToken,
              let transactionID = order.transactionID, let key = orderKey else {
            throw URLError(.userAuthenticationRequired)
        }
        let reply = try await YHUAPI.requestObject(path(request) + "/confirm", method: "POST",
            json: ["orderId": order.id, "transactionId": transactionID], expectedToken: token)
        guard reply["success"] as? Bool == true, reply["settled"] as? Bool == true,
              reply["transactionId"] as? String == transactionID, accountIsCurrent else {
            throw URLError(.cannotParseResponse)
        }
        if let transaction { await transaction.finish() }
        UserDefaults.standard.removeObject(forKey: key)
        pending = false
        settled = true
        displayPrice = nil
        quote = nil
        message = "Payment verified. You can now check contact access."
    }

    private func readPending() -> Pending? {
        guard let orderKey, let data = UserDefaults.standard.data(forKey: orderKey) else { return nil }
        return try? JSONDecoder().decode(Pending.self, from: data)
    }

    private func save(_ order: Pending, key: String) throws {
        let data = try JSONEncoder().encode(order)
        UserDefaults.standard.set(data, forKey: key)
    }
}

