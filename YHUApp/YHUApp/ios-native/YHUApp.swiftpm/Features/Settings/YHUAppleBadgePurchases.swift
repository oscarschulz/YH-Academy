import Foundation
import CryptoKit
import RevenueCat

// YHU_P7_REVENUECAT_20261120
// Only verified YHU backend synchronization activates badges.

struct YHUAppleBadgeOption: Identifiable {
    let id: String
    let label: String
    let detail: String
    let price: String
    let package: Package
}

@MainActor
enum YHUAppleBadgePurchases {
    // PUBLIC Apple SDK key from the existing RevenueCat project.
    // Never use a secret REST key or Stripe key.
    static let publicAppleSDKKey = "appl_VJasMTbfQHoEvoPdOEmHVydkvmT"

    private static var configured = false
    private static var operationInProgress = false

    static var isConfigured: Bool {
        publicAppleSDKKey.hasPrefix("appl_")
    }

    private static func failure(_ message: String) -> NSError {
        NSError(
            domain: "YHUAppleBadges",
            code: 400,
            userInfo: [
                NSLocalizedDescriptionKey: message
            ]
        )
    }

    private static func beginOperation() throws {
        guard !operationInProgress else { throw failure("Another App Store action is already in progress.") }
        operationInProgress = true
    }

    private static func requireAccount(_ userID: String, token: String? = nil) throws -> String {
        guard let current = try YHUKeychain.read(), !current.isEmpty,
              token == nil || token == current else {
            throw failure("Your YHU account changed. Sign in to the original account and restore.")
        }
        if configured, Purchases.shared.appUserID != userID {
            throw failure("The App Store account is linked to another YHU session. Reopen Settings and try again.")
        }
        return current
    }

    private static func verifiedToken(_ userID: String) async throws -> String {
        guard let token = try YHUKeychain.read(), !token.isEmpty else {
            throw failure("YHU login is required.")
        }
        let reply = try await YHUAPI.request("/api/universe/profile", token: token)
        let user = reply.profile ?? reply.user
        let ids = [user?.id, user?.uid].compactMap { $0 }
        guard !userID.isEmpty, ids.contains(userID), try YHUKeychain.read() == token else {
            throw failure("Your YHU account changed. Reopen Settings and try again.")
        }
        return token
    }

    private static func prepare(
        userID: String
    ) async throws {
        guard isConfigured else {
            throw failure(
                "Apple RevenueCat public SDK key is not configured."
            )
        }

        guard !userID.trimmingCharacters(
            in: .whitespacesAndNewlines
        ).isEmpty else {
            throw failure(
                "Sign in to your YHU account first."
            )
        }

        if !configured {
            Purchases.configure(
                withAPIKey: publicAppleSDKKey,
                appUserID: userID
            )
            configured = true

        } else if Purchases.shared.appUserID != userID {
            _ = try await Purchases.shared.logIn(userID)
        }
    }

    private static func offering(
        _ division: String
    ) async throws -> Offering {
        guard [
            "academy", "federation"
        ].contains(division) else {
            throw failure(
                "Unsupported badge division."
            )
        }

        let response = try await Purchases.shared.offerings()

        let key = division == "academy"
            ? "yha_offering"
            : "yhf_offering"

        guard let value = response.all[key] else {
            throw failure(
                "\(key) is unavailable in the App Store."
            )
        }

        return value
    }

    static func options(
        division: String,
        userID: String
    ) async throws -> [YHUAppleBadgeOption] {
        try beginOperation()
        defer { operationInProgress = false }
        let token = try await verifiedToken(userID)
        try await prepare(userID: userID)
        _ = try requireAccount(userID, token: token)

        let value = try await offering(division)
        _ = try requireAccount(userID, token: token)
        let available = value.availablePackages

        let thirtyDay = division == "academy"
            ? "yha_30day"
            : "yhf_30day"

        let items: [(String, String, String, Package?)] = [
            (
                "monthly",
                "Monthly Subscription",
                "Auto-renews monthly in the App Store.",
                value.monthly ??
                    available.first {
                        $0.identifier == "$rc_monthly"
                    }
            ),
            (
                "one_time",
                "One-Time Access",
                "One purchase for 30 days.",
                available.first {
                    $0.identifier == thirtyDay
                }
            ),
            (
                "lifetime",
                "Lifetime Access",
                "One payment for permanent badge access.",
                value.lifetime ??
                    available.first {
                        $0.identifier == "$rc_lifetime"
                    }
            )
        ]

        // YHU_P7_PRODUCT_CHECK_20261120
        // Match only product IDs recognized by the existing backend.
        let suffix = division == "academy" ? "yha" : "yhf"
        let allowedProductIDs = [
            "monthly": "com.younghustlersuniverse.\(suffix).monthly",
            "lifetime": "com.younghustlersuniverse.\(suffix).lifetime"
        ]

        return items.compactMap { item in
            // The current backend cannot safely expire Apple 30-day access.
            guard item.0 != "one_time",
                  let package = item.3,
                  let expectedID = allowedProductIDs[item.0],
                  package.storeProduct.productIdentifier == expectedID else {
                return nil
            }

            return YHUAppleBadgeOption(
                id: item.0,
                label: item.1,
                detail: item.2,
                price: package.storeProduct.localizedPriceString,
                package: package
            )
        }
    }

    private static func pendingKey(_ division: String, userID: String) -> String {
        "yhu.badge.pending.v1." + SHA256.hash(data: Data((userID + "|" + division).utf8))
            .map { String(format: "%02x", $0) }.joined()
    }

    private static func inactiveEntitlement(_ error: Error) -> Bool {
        let issue = error as NSError
        return issue.domain == "YHU" && issue.code == 409 &&
            (issue.userInfo["serverCode"] as? String) == "revenuecat_entitlement_inactive"
    }

    private static func sync(
        _ division: String,
        userID: String,
        token: String,
        expectedPlan: String? = nil
    ) async throws {
        _ = try requireAccount(userID, token: token)
        let result = try await YHUAPI.requestObject(
            "/api/payments/badges/\(division)/revenuecat-sync",
            method: "POST",
            json: [:],
            expectedToken: token
        )
        _ = try requireAccount(userID, token: token)

        let badge =
            result["badge"] as? [String: Any] ?? [:]

        guard result["success"] as? Bool == true,
              badge["active"] as? Bool == true,
              (badge["division"] as? String) == division,
              (badge["provider"] as? String) == "apple",
              (badge["paymentStatus"] as? String) == "paid",
              (expectedPlan == nil || (badge["billingPlan"] as? String) == expectedPlan) else {
            throw failure(
                "Apple purchase received, but YHU has not verified badge access. Use Restore Purchases to retry synchronization."
            )
        }
    }

    static func buy(
        _ option: YHUAppleBadgeOption,
        division: String,
        userID: String
    ) async throws -> Bool {
        try beginOperation()
        defer { operationInProgress = false }

        // YHU_P7_30DAY_FAIL_CLOSED_20261120
        guard option.id != "one_time" else {
            throw failure("30-day Apple purchase is unavailable until backend expiration verification is implemented.")
        }

        let token = try await verifiedToken(userID)
        try await prepare(userID: userID)
        _ = try requireAccount(userID, token: token)

        let expectedID = "com.younghustlersuniverse." +
            (division == "academy" ? "yha" : "yhf") + "." +
            (option.id == "monthly" ? "monthly" : "lifetime")

        guard ["monthly", "lifetime"].contains(option.id),
              ["academy", "federation"].contains(division),
              option.package.storeProduct.productIdentifier == expectedID else {
            throw failure("Unexpected Apple product for this YHU badge.")
        }

        let key = pendingKey(division, userID: userID)
        guard !UserDefaults.standard.bool(forKey: key) else {
            throw failure("An Apple purchase is awaiting YHU confirmation. Use Restore Purchases instead of paying again.")
        }

        // YHU_P7_RC_ACTIVE_ENTITLEMENT_CHECK_20261120
        let customerInfo = try await Purchases.shared.customerInfo()
        let entitlementID = division == "academy" ? "yha_access" : "yhf_access"

        guard customerInfo.entitlements.all[entitlementID]?.isActive != true else {
            throw failure("Your App Store badge is already active. Use Restore Purchases if YHU has not updated yet.")
        }

        // Verify current YHU access before showing Apple's payment sheet.
        let snapshot = try await YHUAPI.requestObject(
            "/api/payments/subscriptions", expectedToken: token
        )

        guard snapshot["success"] as? Bool == true,
              let plans = snapshot["paymentPlans"] as? [[String: Any]],
              plans.contains(where: {
                ($0["key"] as? String) == "verified_badge" && ($0["division"] as? String) == division &&
                    $0["active"] is Bool
              }) else {
            throw failure("Could not confirm existing badge access. Purchase cancelled before Apple billing.")
        }

        guard !plans.contains(where: { plan in
            (plan["key"] as? String) == "verified_badge" &&
            (plan["division"] as? String) == division &&
            (plan["active"] as? Bool) == true
        }) else {
            throw failure("This YHU badge is already active. No additional Apple purchase is needed.")
        }

        // Confirm the backend's RevenueCat verification is operational.
        // A 409 for an inactive entitlement is expected before purchase.
        // Any other error blocks purchase before Apple charges the user.
        do {
            try await sync(division, userID: userID, token: token)
            throw failure("An existing Apple purchase was verified. Refresh Settings before purchasing again.")
        } catch {
            guard inactiveEntitlement(error) else { throw error }
        }

        // YHU_P7_SERVER_READY_BEFORE_CHARGE_20261120
        _ = try requireAccount(userID, token: token)
        let result = try await Purchases.shared.purchase(
            package: option.package
        )

        if result.userCancelled {
            return false
        }

        UserDefaults.standard.set(true, forKey: key)
        guard try YHUKeychain.read() == token else {
            throw failure(
                "Your YHU account changed during purchase. Sign in to the original account and restore."
            )
        }

        do {
            try await sync(division, userID: userID, token: token, expectedPlan: option.id)
            UserDefaults.standard.removeObject(forKey: key)
            return true
        } catch {
            throw failure("Apple purchase received, but YHU has not confirmed it. Use Restore Purchases. Do not pay again.")
        }
    }

    static func restore(
        division: String,
        userID: String
    ) async throws {
        try beginOperation()
        defer { operationInProgress = false }
        let token = try await verifiedToken(userID)
        try await prepare(userID: userID)
        _ = try requireAccount(userID, token: token)

        guard ["academy", "federation"].contains(division) else { throw failure("Unsupported badge division.") }
        let key = pendingKey(division, userID: userID)
        if UserDefaults.standard.bool(forKey: key) {
            do {
                try await sync(division, userID: userID, token: token)
                UserDefaults.standard.removeObject(forKey: key)
                return
            } catch {
                guard inactiveEntitlement(error) else { throw error }
            }
        }

        _ = try await Purchases.shared.restorePurchases()

        guard try YHUKeychain.read() == token else {
            throw failure(
                "Your YHU account changed during restoration."
            )
        }

        try await sync(division, userID: userID, token: token)
        UserDefaults.standard.removeObject(forKey: key)
    }
}

// YHU_P7_REVENUECAT_END_20261120
