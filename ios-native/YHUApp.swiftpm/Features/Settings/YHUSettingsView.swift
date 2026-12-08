import SwiftUI
import Foundation

private enum YHUSettingsValues {
    static func object(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    static func text(
        _ data: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let value = data[key] as? String,
               !value.isEmpty {
                return value
            }
        }

        return ""
    }

    static func number(_ value: Any?) -> Double? {
        if let value = value as? NSNumber {
            return value.doubleValue
        }

        if let value = value as? String {
            return Double(value)
        }

        return nil
    }

    static func money(
        _ value: Double,
        currency: String
    ) -> String {
        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = currency
        formatter.maximumFractionDigits = 2

        return formatter.string(
            from: NSNumber(value: value)
        ) ?? "\(currency) \(String(format: "%.2f", value))"
    }

    static func formattedDate(_ raw: String) -> String {
        guard !raw.isEmpty else {
            return ""
        }

        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        let standard = ISO8601DateFormatter()

        guard let date =
            fractional.date(from: raw)
            ?? standard.date(from: raw) else {
            return raw
        }

        let output = DateFormatter()
        output.dateStyle = .medium
        output.timeStyle = .none

        return output.string(from: date)
    }
}

private struct YHUSettingsPlan: Identifiable {
    let raw: [String: Any]
    let index: Int

    private var plan: [String: Any] {
        YHUSettingsValues.object(raw["plan"])
    }

    private var badge: [String: Any] {
        YHUSettingsValues.object(raw["badge"])
    }

    private var payment: [String: Any] {
        YHUSettingsValues.object(raw["payment"])
    }

    var id: String {
        let value = YHUSettingsValues.text(
            raw, "id", "key", "product"
        )

        return (value.isEmpty ? "plan" : value)
            + ":\(index)"
    }

    var division: String {
        let direct = YHUSettingsValues.text(
            raw, "division"
        )

        if !direct.isEmpty {
            return direct.lowercased()
        }

        let nested = YHUSettingsValues.text(
            plan, "division"
        )

        return nested.isEmpty
            ? YHUSettingsValues.text(
                badge, "division"
              ).lowercased()
            : nested.lowercased()
    }

    var productKey: String {
        let direct = YHUSettingsValues.text(
            raw, "key", "product", "sourceFeature"
        )

        if !direct.isEmpty {
            return direct.lowercased()
        }

        return YHUSettingsValues.text(
            plan, "product", "sourceFeature"
        ).lowercased()
    }

    var code: String {
        let value = YHUSettingsValues.text(
            raw, "code"
        )

        if !value.isEmpty {
            return value
        }

        let nested = YHUSettingsValues.text(
            plan, "code"
        )

        if !nested.isEmpty {
            return nested
        }

        return division == "federation"
            ? "YHF"
            : "YHA"
    }

    var name: String {
        let direct = YHUSettingsValues.text(
            raw, "name"
        )

        if !direct.isEmpty {
            return direct
        }

        let nested = YHUSettingsValues.text(
            plan, "publicName", "name"
        )

        return nested.isEmpty
            ? "\(code) Badge"
            : nested
    }

    var active: Bool {
        raw["active"] as? Bool == true
    }

    var includedWith: String {
        YHUSettingsValues.text(
            raw, "includedWith", "includedBySubscription"
        )
    }

    var provider: String {
        let direct = YHUSettingsValues.text(
            raw, "provider"
        )

        if !direct.isEmpty {
            return direct.lowercased()
        }

        let badgeProvider = YHUSettingsValues.text(
            badge, "provider"
        )

        return (
            badgeProvider.isEmpty
            ? YHUSettingsValues.text(payment, "provider")
            : badgeProvider
        ).lowercased()
    }

    var appStoreManaged: Bool {
        let value = provider

        return [
            "apple",
            "app_store",
            "appstore",
            "revenuecat",
            "storekit",
            "ios"
        ].contains(value)
    }

    var status: String {
        if active {
            return "Active"
        }

        let rawStatus = YHUSettingsValues.text(
            raw, "status"
        )

        let badgeStatus = YHUSettingsValues.text(
            badge, "status"
        )

        let value = (
            rawStatus.isEmpty ? badgeStatus : rawStatus
        ).lowercased()

        switch value {
        case "pending_payment":
            return "Pending Payment"
        case "checkout_started":
            return "Checkout Started"
        case "cancelled", "canceled":
            return "Cancelled"
        case "expired":
            return "Expired"
        case "failed":
            return "Failed"
        case "included_with_yha":
            return "Included with YHA"
        case "unlocked_by_yha":
            return "Unlock with YHA"
        case "":
            return "Not Active"
        default:
            return value
                .replacingOccurrences(
                    of: "_",
                    with: " "
                )
                .capitalized
        }
    }

    var amount: Double {
        for source in [raw, plan, badge] {
            for key in ["amountMonthly", "amount"] {
                if let value = YHUSettingsValues.number(
                    source[key]
                ) {
                    return value
                }
            }
        }

        return 0
    }

    var currency: String {
        for source in [raw, plan, badge] {
            let value = YHUSettingsValues.text(
                source, "currency"
            )

            if !value.isEmpty {
                return value.uppercased()
            }
        }

        return "USD"
    }

    var interval: String {
        let direct = YHUSettingsValues.text(
            raw, "interval"
        )

        if !direct.isEmpty {
            return direct
        }

        let nested = YHUSettingsValues.text(
            plan, "interval"
        )

        return nested.isEmpty ? "month" : nested
    }

    var expiration: String {
        for source in [raw, badge, plan, payment] {
            let value = YHUSettingsValues.text(
                source,
                "expiresAt",
                "currentPeriodEnd",
                "current_period_end",
                "subscriptionEndsAt",
                "subscription_ends_at",
                "renewsAt",
                "renews_at"
            )

            if !value.isEmpty {
                return YHUSettingsValues.formattedDate(value)
            }
        }

        return ""
    }

    var unsubscribeRoute: String? {
        guard active,
              includedWith.isEmpty,
              !appStoreManaged else {
            return nil
        }

        let direct = YHUSettingsValues.text(
            raw, "unsubscribeEndpoint"
        )

        let nested = YHUSettingsValues.text(
            plan, "unsubscribeEndpoint"
        )

        let supplied = direct.isEmpty ? nested : direct

        if supplied.hasPrefix("/api/") {
            return supplied
        }

        guard ["academy", "federation"].contains(
            division
        ) else {
            return nil
        }

        return "/api/payments/subscriptions/"
            + division
            + "/unsubscribe"
    }
}

struct YHUSettingsView: View {
    @AppStorage("yhu.appearance.v1") private var appearance: YHUAppearance = .dark
    @EnvironmentObject private var session: YHUSession
    @Environment(\.openURL) private var openURL

    // YHU_P7_SETTINGS_APPLE_20261120
    @State private var plans: [YHUSettingsPlan] = []
    @State private var appleBadgeDivision = "academy"
    @State private var appleBadgeOpen = false
    @State private var loading = false
    @State private var loaded = false
    @State private var errorText = ""
    @State private var feedback = ""

    @State private var passwordOpen = false
    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var passwordBusy = false
    @State private var passwordError = ""

    @State private var deletionText = ""

    // YHU_DASH_CONSOLIDATED_20261121_V1 — deletion sheet feedback.
    @State private var deletionError = ""
    @State private var deletionOpen = false
    @State private var deletionConfirmation = false
    @State private var deletionBusy = false

    @State private var cancelPlan: YHUSettingsPlan?
    @State private var confirmCancel = false
    @State private var busyPlanId = ""

    private var currentUserID: String {
        guard case .signedIn(let user) = session.state else { return "" }

        return [user.id, user.uid]
            .compactMap { $0 }
            .first {
                !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            } ?? ""
    }

    private func openAppleBadge(_ division: String) {
        guard ["academy", "federation"].contains(division),
              !currentUserID.isEmpty else { return }

        appleBadgeDivision = division
        appleBadgeOpen = true
    }

    var body: some View {
        YHUPullToRefreshScrollView(action: {
            await refresh()
        }) {
            VStack(
                alignment: .leading,
                spacing: 16
            ) {
                card(featured: true) { header }
                appearanceSection
                subscriptionsSection
                securitySection
            }
            .padding(16)
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle("Account Settings")
        .navigationBarTitleDisplayMode(.inline)
        .tint(YHUTheme.cyan)
        .task {
            await refresh()
        }
        .sheet(isPresented: $passwordOpen) {
            passwordSheet
        }
        .sheet(isPresented: $deletionOpen) {
            deletionSheet
        }
        .sheet(isPresented: $appleBadgeOpen) {
            YHUAppleBadgeView(
                division: appleBadgeDivision,
                userID: currentUserID,
                onVerified: {
                    Task { await refresh() }
                }
            )
        }
        .confirmationDialog(
            "Unsubscribe from this plan?",
            isPresented: $confirmCancel,
            titleVisibility: .visible
        ) {
            Button(
                "Confirm Unsubscribe",
                role: .destructive
            ) {
                if let plan = cancelPlan {
                    Task {
                        await unsubscribe(plan)
                    }
                }
            }

            Button("Keep Subscription", role: .cancel) {
                cancelPlan = nil
            }
        } message: {
            Text(
                "Cancellation will be requested from the existing YHU backend. The updated status must be confirmed by the server."
            )
        }
    }

    private func card<Content: View>(
        featured: Bool = false,
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        content()
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(16)
            .background(
                YHUTheme.adaptive(light: 0xf7f3ea, dark: 0x0b1d33)
            )
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
            .yhuCardLining(cornerRadius: 15, featured: featured, neutral: YHUTheme.cyan.opacity(0.20))
    }

    private var appearanceSection: some View {
        card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Appearance")
                    .font(.headline)
                    .foregroundColor(YHUTheme.text)
                Picker("Appearance", selection: $appearance) {
                    ForEach(YHUAppearance.allCases, id: \.self) { option in
                        Text(option.title).tag(option)
                    }
                }
                .pickerStyle(.segmented)
            }
        }
    }

    private var header: some View {
        VStack(
            alignment: .leading,
            spacing: 10
        ) {
            Text("ACCOUNT SETTINGS")
                .font(.caption.bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.cyan)

            Text("Subscriptions, Security & Account")
                .font(.title2.bold())
                .foregroundColor(YHUTheme.text)

            Text(
                "Your account settings are synchronized with the existing YH Universe backend."
            )
            .font(.subheadline)
            .foregroundColor(YHUTheme.muted)

            if loading {
                YHULoadingLogo(message: "Loading account settings...")
            }

            if !errorText.isEmpty {
                Text(errorText)
                    .font(.footnote)
                    .foregroundColor(.orange)
            }

            if !feedback.isEmpty {
                Text(feedback)
                    .font(.footnote)
                    .foregroundColor(YHUTheme.cyan)
            }
        }
    }

    private var subscriptionsSection: some View {
        VStack(
            alignment: .leading,
            spacing: 11
        ) {
            Text("SUBSCRIPTIONS & PAYMENT PLANS")
                .font(.caption.bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.cyan)

            if loaded && plans.isEmpty {
                card {
                    Text(
                        "No subscriptions or payment plans were returned for this account."
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)
                }
            }

            ForEach(plans) { plan in
                subscriptionCard(plan)
            }

            card(featured: true) {
                VStack(alignment: .leading, spacing: 12) {
                    Text("APPLE IN-APP PURCHASES")
                        .font(.caption.bold())
                        .foregroundColor(YHUTheme.cyan)

                    Text("Buy or restore YHA and YHF badges using the App Store. Prices come directly from Apple's storefront. The YHU server verifies access.")
                        .font(.caption)
                        .foregroundColor(YHUTheme.muted)

                    Button {
                        openAppleBadge("academy")
                    } label: {
                        Label("YHA Badge — Buy / Restore", systemImage: "apple.logo")
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.bordered)
                    .disabled(currentUserID.isEmpty || loading)

                    Button {
                        openAppleBadge("federation")
                    } label: {
                        Label("YHF Badge — Buy / Restore", systemImage: "apple.logo")
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.bordered)
                    .disabled(currentUserID.isEmpty || loading)
                }
            }
        }
    }

    private func subscriptionCard(
        _ plan: YHUSettingsPlan
    ) -> some View {
        card(featured: true) {
            VStack(
                alignment: .leading,
                spacing: 11
            ) {
                HStack(alignment: .top) {
                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(plan.name)
                            .font(.headline)
                            .foregroundColor(YHUTheme.text)

                        Group {
                            if plan.appStoreManaged {
                                Text("Billed through Apple · see App Store for local price")
                            } else {
                                Text(
                                    YHUSettingsValues.money(
                                        plan.amount,
                                        currency: plan.currency
                                    ) + " / " + plan.interval
                                )
                            }
                        }
                        .font(.subheadline)
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 6)

                    Text(plan.status)
                        .font(.caption2.bold())
                        .foregroundColor(
                            plan.active
                                ? .green
                                : YHUTheme.cyan
                        )
                }

                if !plan.division.isEmpty {
                    detail(
                        "Division",
                        plan.division.capitalized
                    )
                }

                if !plan.provider.isEmpty {
                    detail(
                        "Provider",
                        plan.provider.capitalized
                    )
                }

                if !plan.expiration.isEmpty {
                    detail(
                        "Active Until",
                        plan.expiration
                    )
                }

                if !plan.includedWith.isEmpty {
                    detail(
                        "Included With",
                        plan.includedWith
                    )
                }

                if plan.active && plan.appStoreManaged && plan.interval == "month" {
                    Button {
                        if let url = URL(
                            string:
                                "https://apps.apple.com/account/subscriptions"
                        ) {
                            openURL(url)
                        }
                    } label: {
                        Label(
                            "Manage in App Store",
                            systemImage: "apple.logo"
                        )
                    }
                    .buttonStyle(.bordered)
                } else if plan.active && plan.appStoreManaged {
                    Text("This Apple purchase is not an auto-renewing subscription.")
                        .font(.caption)
                        .foregroundColor(YHUTheme.muted)
                } else if let route = plan.unsubscribeRoute,
                          !route.isEmpty {
                    Button(role: .destructive) {
                        cancelPlan = plan
                        confirmCancel = true
                    } label: {
                        Text(
                            busyPlanId == plan.id
                                ? "Working..."
                                : "Unsubscribe \(plan.code)"
                        )
                    }
                    .buttonStyle(.bordered)
                    .disabled(!busyPlanId.isEmpty)
                } else if plan.active {
                    Text(
                        plan.includedWith.isEmpty
                            ? "Subscription is active."
                            : "This subscription is managed by its included plan."
                    )
                    .font(.caption)
                    .foregroundColor(YHUTheme.muted)
                }
            }
        }
    }

    private func detail(
        _ label: String,
        _ value: String
    ) -> some View {
        HStack(alignment: .top) {
            Text(label + ":")
                .foregroundColor(YHUTheme.muted)

            Text(value)
                .foregroundColor(YHUTheme.text)

            Spacer(minLength: 0)
        }
        .font(.caption)
    }

    private var securitySection: some View {
        VStack(
            alignment: .leading,
            spacing: 11
        ) {
            Text("SECURITY")
                .font(.caption.bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.cyan)

            card(featured: true) {
                VStack(
                    alignment: .leading,
                    spacing: 10
                ) {
                    Text("Account Password")
                        .font(.headline)
                        .foregroundColor(YHUTheme.text)

                    Text(
                        "Verify your current password before changing it. You must log in again after a successful change."
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)

                    Button("Change Password") {
                        currentPassword = ""
                        newPassword = ""
                        confirmPassword = ""
                        passwordError = ""
                        passwordOpen = true
                    }
                    .buttonStyle(.bordered)
                }
            }

            card {
                VStack(
                    alignment: .leading,
                    spacing: 10
                ) {
                    Text("Delete Account")
                        .font(.headline)
                        .foregroundColor(.red)

                    Text(
                        "Permanently delete your YH Universe account and remove active profile access."
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)

                    Button(
                        "Delete Account",
                        role: .destructive
                    ) {
                        deletionText = ""
                        deletionError = ""
                        deletionOpen = true
                    }
                    .buttonStyle(.bordered)
                }
            }
        }
    }

    private var passwordSheet: some View {
        NavigationView {
            Form {
                Section("Change Password") {
                    SecureField(
                        "Current Password",
                        text: $currentPassword
                    )
                    .textContentType(.password)

                    SecureField(
                        "New Password",
                        text: $newPassword
                    )
                    .textContentType(.newPassword)

                    SecureField(
                        "Confirm New Password",
                        text: $confirmPassword
                    )
                    .textContentType(.newPassword)
                }

                if !passwordError.isEmpty {
                    Section {
                        Text(passwordError)
                            .foregroundColor(.orange)
                    }
                }

                Section {
                    Button(
                        passwordBusy
                            ? "Updating..."
                            : "Update Password"
                    ) {
                        Task {
                            await changePassword()
                        }
                    }
                    .disabled(passwordBusy)
                }
            }
            .navigationTitle("Change Password")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        passwordOpen = false
                    }
                    .disabled(passwordBusy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.cyan)
    }

    private var deletionSheet: some View {
        NavigationView {
            Form {
                Section {
                    Text(
                        "To permanently delete your account, type DELETE below."
                    )
                    .foregroundColor(.orange)

                    TextField(
                        "Type DELETE",
                        text: $deletionText
                    )
                    .textInputAutocapitalization(
                        .characters
                    )
                    .autocorrectionDisabled()
                }

                if !deletionError.isEmpty {
                    Section {
                        Text(deletionError)
                            .foregroundColor(.orange)
                    }
                }

                Section {
                    Button(
                        deletionBusy
                            ? "Deleting..."
                            : "Continue to Delete",
                        role: .destructive
                    ) {
                        deletionConfirmation = true
                    }
                    .disabled(
                        deletionBusy
                        || deletionText != "DELETE"
                    )
                }
            }
            .navigationTitle("Delete Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        deletionOpen = false
                    }
                    .disabled(deletionBusy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .alert(
            "Permanently Delete YHU Account?",
            isPresented: $deletionConfirmation
        ) {
            Button("Delete Permanently", role: .destructive) {
                Task { await deleteAccount() }
            }

            Button("Cancel", role: .cancel) {}
        } message: {
            Text(
                "This action cannot be undone. Your account and associated access will be deleted."
            )
        }
    }

    @MainActor
    private func refresh() async {
        guard !loading else {
            return
        }

        loading = true
        errorText = ""

        defer {
            loading = false
        }

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/payments/subscriptions"
                )

            let rawPlans = (
                response["paymentPlans"] as? [Any] ?? []
            )
            .compactMap {
                $0 as? [String: Any]
            }

            plans = rawPlans.enumerated()
                .compactMap { index, item in
                    let plan = YHUSettingsPlan(
                        raw: item,
                        index: index
                    )

                    return plan.productKey
                        == "academy_learn_from_access"
                        ? nil
                        : plan
                }

            loaded = true
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func unsubscribe(
        _ plan: YHUSettingsPlan
    ) async {
        guard let route = plan.unsubscribeRoute,
              busyPlanId.isEmpty else {
            return
        }

        busyPlanId = plan.id
        feedback = ""
        errorText = ""

        defer {
            busyPlanId = ""
            cancelPlan = nil
        }

        do {
            _ = try await YHUAPI.requestObject(
                route,
                method: "POST"
            )

            await refresh()

            if errorText.isEmpty {
                feedback =
                    "Subscription request processed. Current status refreshed from YHU."
            }
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func changePassword() async {
        passwordError = ""

        guard !currentPassword.isEmpty,
              !newPassword.isEmpty,
              !confirmPassword.isEmpty else {
            passwordError =
                "Complete all password fields."
            return
        }

        guard (8...128).contains(
            newPassword.count
        ) else {
            passwordError =
                "New password must be 8–128 characters."
            return
        }

        guard newPassword == confirmPassword else {
            passwordError =
                "New password and confirmation do not match."
            return
        }

        guard currentPassword != newPassword else {
            passwordError =
                "Use a different password."
            return
        }

        passwordBusy = true

        defer {
            passwordBusy = false
        }

        do {
            _ = try await YHUAPI.requestObject(
                "/api/academy/account/password",
                method: "PATCH",
                json: [
                    "currentPassword": currentPassword,
                    "newPassword": newPassword,
                    "confirmPassword": confirmPassword
                ]
            )

            currentPassword = ""
            newPassword = ""
            confirmPassword = ""

            passwordOpen = false
            session.logout()
        } catch {
            passwordError =
                error.localizedDescription
        }
    }

    @MainActor
    private func deleteAccount() async {
        guard deletionText == "DELETE",
              !deletionBusy else {
            return
        }

        deletionBusy = true
        deletionError = ""

        defer {
            deletionBusy = false
        }

        do {
            _ = try await YHUAPI.requestObject(
                "/api/account?confirmation=DELETE",
                method: "DELETE",
                json: [
                    "confirmation": "DELETE",
                    "deleteConfirmation": "DELETE"
                ],
                headers: [
                    "X-YH-Delete-Confirmation": "DELETE"
                ]
            )

            deletionText = ""
            deletionOpen = false
            session.logout()
        } catch {
            deletionError = error.localizedDescription
        }
    }
}
