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
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @AppStorage("yhuContentLanguage") private var uiLanguage = "en"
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
        ScrollView {
            VStack(
                alignment: .leading,
                spacing: 16
            ) {
                header
                appearanceSection
                YHUContentLanguagePicker()
                subscriptionsSection
                securitySection
            }
            .padding(16)
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle(YHUNativeCopy.text("settings", language: uiLanguage, fallback: "Account Settings"))
        .navigationBarTitleDisplayMode(.inline)
        .tint(YHUTheme.accent)
        .refreshable {
            await refresh()
        }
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
            YHUNativeCopy.text("ui.static.unsubscribe from this plan?", language: yhuAccountScreenLanguage, fallback: "Unsubscribe from this plan?"),
            isPresented: $confirmCancel,
            titleVisibility: .visible
        ) {
            Button(
                YHUNativeCopy.text("ui.static.confirm unsubscribe", language: yhuAccountScreenLanguage, fallback: "Confirm Unsubscribe"),
                role: .destructive
            ) {
                if let plan = cancelPlan {
                    Task {
                        await unsubscribe(plan)
                    }
                }
            }

            Button(YHUNativeCopy.text("ui.static.keep subscription", language: yhuAccountScreenLanguage, fallback: "Keep Subscription"), role: .cancel) {
                cancelPlan = nil
            }
        } message: {
            Text(
                YHUNativeCopy.text("ui.static.cancellation will be requested from the existing yhu backend. the updated status must be confirmed by the server.", language: yhuAccountScreenLanguage, fallback: "Cancellation will be requested from the existing YHU backend. The updated status must be confirmed by the server.")
            )
        }
    }

    private func card<Content: View>(
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        content()
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(16)
            .background(
                YHUTheme.surface
            )
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 15)
                    .stroke(
                        YHUTheme.accent.opacity(0.20)
                    )
            )
    }

    private var appearanceSection: some View {
        card {
            VStack(alignment: .leading, spacing: 10) {
                Text("Appearance")
                    .font(YHUFont.text(.headline))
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
            Text(YHUNativeCopy.text("settings", language: uiLanguage, fallback: "Account Settings").uppercased())
                .font(YHUFont.text(.caption).bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.accent)

            YHUStaticText("Subscriptions, Security & Account", key: "subscriptions, security & account")
                .font(YHUFont.title(.title2).bold())
                .foregroundColor(YHUTheme.text)

            Text(
                YHUNativeCopy.text("ui.static.your account settings are synchronized with the existing yh universe backend.", language: yhuAccountScreenLanguage, fallback: "Your account settings are synchronized with the existing YH Universe backend.")
            )
            .font(YHUFont.text(.subheadline))
            .foregroundColor(YHUTheme.muted)

            if loading {
                ProgressView(YHUNativeCopy.text("ui.static.loading account settings...", language: yhuAccountScreenLanguage, fallback: "Loading account settings..."))
                    .tint(YHUTheme.accent)
            }

            if !errorText.isEmpty {
                Text(errorText)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.warning)
            }

            if !feedback.isEmpty {
                Text(feedback)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.accent)
            }

            Button {
                Task {
                    await refresh()
                }
            } label: {
                Label(
                    YHUNativeCopy.text("ui.static.refresh settings", language: yhuAccountScreenLanguage, fallback: "Refresh Settings"),
                    systemImage: "arrow.clockwise"
                )
            }
            .buttonStyle(.bordered)
            .disabled(loading)
        }
    }

    private var subscriptionsSection: some View {
        VStack(
            alignment: .leading,
            spacing: 11
        ) {
            YHUStaticText("SUBSCRIPTIONS & PAYMENT PLANS", key: "subscriptions & payment plans")
                .font(YHUFont.text(.caption).bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.accent)

            if loaded && plans.isEmpty {
                card {
                    Text(
                        YHUNativeCopy.text("ui.static.no subscriptions or payment plans were returned for this account.", language: yhuAccountScreenLanguage, fallback: "No subscriptions or payment plans were returned for this account.")
                    )
                    .font(YHUFont.text(.subheadline))
                    .foregroundColor(YHUTheme.muted)
                }
            }

            ForEach(plans) { plan in
                subscriptionCard(plan)
            }

            card {
                VStack(alignment: .leading, spacing: 12) {
                    YHUStaticText("APPLE IN-APP PURCHASES", key: "apple in-app purchases")
                        .font(YHUFont.text(.caption).bold())
                        .foregroundColor(YHUTheme.accent)

                    Text(YHUNativeCopy.text("ui.static.buy or restore yha and yhf badges using the app store. prices come directly from apple's storefront. the yhu server verifies access.", language: yhuAccountScreenLanguage, fallback: "Buy or restore YHA and YHF badges using the App Store. Prices come directly from Apple's storefront. The YHU server verifies access."))
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)

                    Button {
                        openAppleBadge("academy")
                    } label: {
                        Label(YHUNativeCopy.text("ui.static.yha badge — buy / restore", language: yhuAccountScreenLanguage, fallback: "YHA Badge — Buy / Restore"), systemImage: "apple.logo")
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(.bordered)
                    .disabled(currentUserID.isEmpty || loading)

                    Button {
                        openAppleBadge("federation")
                    } label: {
                        Label(YHUNativeCopy.text("ui.static.yhf badge — buy / restore", language: yhuAccountScreenLanguage, fallback: "YHF Badge — Buy / Restore"), systemImage: "apple.logo")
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
        card {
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
                            .font(YHUFont.text(.headline))
                            .foregroundColor(YHUTheme.text)

                        Group {
                            if plan.appStoreManaged {
                                Text(YHUNativeCopy.text("ui.static.billed through apple · see app store for local price", language: yhuAccountScreenLanguage, fallback: "Billed through Apple · see App Store for local price"))
                            } else {
                                Text(
                                    YHUSettingsValues.money(
                                        plan.amount,
                                        currency: plan.currency
                                    ) + " / " + plan.interval
                                )
                            }
                        }
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 6)

                    Text(plan.status)
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(
                            plan.active
                                ? .green
                                : YHUTheme.accent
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
                            YHUNativeCopy.text("ui.static.manage in app store", language: yhuAccountScreenLanguage, fallback: "Manage in App Store"),
                            systemImage: "apple.logo"
                        )
                    }
                    .buttonStyle(.bordered)
                } else if plan.active && plan.appStoreManaged {
                    YHUStaticText("This Apple purchase is not an auto-renewing subscription.", key: "this apple purchase is not an auto-renewing subscription.")
                        .font(YHUFont.text(.caption))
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
                    .font(YHUFont.text(.caption))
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
        .font(YHUFont.text(.caption))
    }

    private var securitySection: some View {
        VStack(
            alignment: .leading,
            spacing: 11
        ) {
            Text(verbatim: YHUNativeCopy.text("security", language: uiLanguage, fallback: "Security").uppercased(with: Locale(identifier: uiLanguage)))
                .font(YHUFont.text(.caption).bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.accent)

            card {
                VStack(
                    alignment: .leading,
                    spacing: 10
                ) {
                    YHUStaticText("Account Password", key: "account password")
                        .font(YHUFont.text(.headline))
                        .foregroundColor(YHUTheme.text)

                    Text(
                        YHUNativeCopy.text("ui.static.verify your current password before changing it. you must log in again after a successful change.", language: yhuAccountScreenLanguage, fallback: "Verify your current password before changing it. You must log in again after a successful change.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)

                    Button(YHUNativeCopy.text("ui.static.change password", language: uiLanguage, fallback: "Change Password")) {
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
                    YHUStaticText("Delete Account", key: "delete account")
                        .font(YHUFont.text(.headline))
                        .foregroundColor(YHUTheme.error)

                    Text(
                        YHUNativeCopy.text("ui.static.permanently delete your yh universe account and remove active profile access.", language: yhuAccountScreenLanguage, fallback: "Permanently delete your YH Universe account and remove active profile access.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)

                    Button(
                        YHUNativeCopy.text("ui.static.delete account", language: uiLanguage, fallback: "Delete Account"),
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
                Section(YHUNativeCopy.text("ui.static.change password", language: uiLanguage, fallback: "Change Password")) {
                    SecureField(
                        YHUNativeCopy.text("ui.static.current password", language: uiLanguage, fallback: "Current Password"),
                        text: $currentPassword
                    )
                    .textContentType(.password)

                    SecureField(
                        YHUNativeCopy.text("ui.static.new password", language: uiLanguage, fallback: "New Password"),
                        text: $newPassword
                    )
                    .textContentType(.newPassword)

                    SecureField(
                        YHUNativeCopy.text("ui.static.confirm new password", language: uiLanguage, fallback: "Confirm New Password"),
                        text: $confirmPassword
                    )
                    .textContentType(.newPassword)
                }

                if !passwordError.isEmpty {
                    Section {
                        Text(passwordError)
                            .foregroundColor(YHUTheme.warning)
                    }
                }

                Section {
                    Button(
                        passwordBusy
                            ? YHUNativeCopy.text("ui.static.changing password...", language: uiLanguage, fallback: "Updating...")
                            : "Update Password"
                    ) {
                        Task {
                            await changePassword()
                        }
                    }
                    .disabled(passwordBusy)
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.change password", language: uiLanguage, fallback: "Change Password"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage)) {
                        passwordOpen = false
                    }
                    .disabled(passwordBusy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
    }

    private var deletionSheet: some View {
        NavigationView {
            Form {
                Section {
                    Text(
                        YHUNativeCopy.text("ui.static.to permanently delete your account, type delete below.", language: uiLanguage, fallback: "To permanently delete your account, type DELETE below.")
                    )
                    .foregroundColor(YHUTheme.warning)

                    TextField(
                        YHUNativeCopy.text("ui.static.type delete to confirm", language: uiLanguage, fallback: "Type DELETE"),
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
                            .foregroundColor(YHUTheme.warning)
                    }
                }

                Section {
                    Button(
                        deletionBusy
                            ? YHUNativeCopy.text("ui.static.deleting account...", language: uiLanguage, fallback: "Deleting...")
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
            .navigationTitle(YHUNativeCopy.text("ui.static.delete account", language: uiLanguage, fallback: "Delete Account"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage)) {
                        deletionOpen = false
                    }
                    .disabled(deletionBusy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .alert(
            YHUNativeCopy.text("ui.static.permanently delete yhu account?", language: uiLanguage, fallback: "Permanently Delete YHU Account?"),
            isPresented: $deletionConfirmation
        ) {
            Button(YHUNativeCopy.text("ui.static.delete permanently", language: uiLanguage, fallback: "Delete Permanently"), role: .destructive) {
                Task { await deleteAccount() }
            }

            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        } message: {
            Text(
                YHUNativeCopy.text("ui.static.your account will be permanently deleted and you will be logged out. this action cannot be undone.", language: uiLanguage, fallback: "Your account will be permanently deleted and you will be logged out. This action cannot be undone.")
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
                YHUNativeCopy.text("ui.static.complete all password fields.", language: uiLanguage, fallback: "Complete all password fields.")
            return
        }

        guard (8...128).contains(
            newPassword.count
        ) else {
            passwordError =
                YHUNativeCopy.text("ui.static.new password must be between 8 and 128 characters.", language: uiLanguage, fallback: "New password must be between 8 and 128 characters.")
            return
        }

        guard newPassword == confirmPassword else {
            passwordError =
                YHUNativeCopy.text("ui.static.new password and confirmation do not match.", language: uiLanguage, fallback: "New password and confirmation do not match.")
            return
        }

        guard currentPassword != newPassword else {
            passwordError =
                YHUNativeCopy.text("ui.static.choose a new password that is different from your current password.", language: uiLanguage, fallback: "Choose a new password that is different from your current password.")
            return
        }

        guard let sessionToken = try? YHUKeychain.read(), !sessionToken.isEmpty else {
            session.logout()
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
                ],
                expectedToken: sessionToken
            )

            guard (try? YHUKeychain.read()) == sessionToken else { return }
            currentPassword = ""
            newPassword = ""
            confirmPassword = ""

            passwordOpen = false
            session.logout()
        } catch {
            guard (try? YHUKeychain.read()) == sessionToken else { return }
            if YHUAPI.requiresFreshLogin(error) {
                currentPassword = ""
                newPassword = ""
                confirmPassword = ""
                passwordOpen = false
                session.logout()
                return
            }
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
