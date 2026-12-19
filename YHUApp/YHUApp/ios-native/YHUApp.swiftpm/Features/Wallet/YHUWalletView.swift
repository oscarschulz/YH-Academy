import SwiftUI

// YHU_DASHBOARD_P5_WALLET_VIEW_20261120

struct YHUWalletView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss
    @StateObject private var store = YHUWalletStore()
    @StateObject private var referralStore = YHUReferralMoneyStore()
    @State private var referralWithdrawal = YHUReferralWithdrawal()

    @State private var tab: String
    private let payoutID: String?

    init(payoutID: String? = nil) {
        self.payoutID = payoutID
        _tab = State(initialValue: payoutID == nil ? "overview" : "payout-history")
    }
    @State private var selectedCurrency = "USD"
    @State private var withdrawal = YHUWalletWithdrawal()

    private let tabs: [(String, String)] = [
        ("overview", "Overview"),
        ("referral-money", "Referral Money"),
        ("payment-methods", "Payment Methods"),
        ("payout-methods", "Payout Methods"),
        ("request-withdrawal", "Request Withdrawal"),
        ("payment-history", "Payment History"),
        ("payout-history", "Payout History")
    ]

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 15
                    ) {
                        Text("YH UNIVERSE")
                            .font(YHUFont.text(.caption2).bold())
                            .tracking(2)
                            .foregroundColor(YHUTheme.accent)

                        YHUStaticText("Universal Wallet", key: "universal wallet")
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.text)

                        Text(
                            "Manage your balance, payment methods and payout requests."
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)

                        ScrollView(
                            .horizontal,
                            showsIndicators: false
                        ) {
                            HStack(spacing: 7) {
                                ForEach(tabs, id: \.0) { item in
                                    Button {
                                        tab = item.0
                                    } label: {
                                        Text(item.1)
                                            .font(YHUFont.text(.caption).bold())
                                            .foregroundColor(YHUTheme.text)
                                            .padding(.horizontal, 13)
                                            .frame(minHeight: 40)
                                            .background(
                                                tab == item.0
                                                    ? YHUTheme.raised
                                                    : YHUTheme.panel
                                            )
                                            .clipShape(
                                                RoundedRectangle(
                                                    cornerRadius: 9
                                                )
                                            )
                                            .overlay {
                                                if tab == item.0 {
                                                    RoundedRectangle(cornerRadius: 9)
                                                        .strokeBorder(YHUTheme.goldEdge, lineWidth: 1)
                                                }
                                            }
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                        }

                        if tab != "referral-money" && store.loading {
                            ProgressView("Refreshing wallet...")
                                .tint(YHUTheme.accent)
                        }

                        // YHU_DASH_CONSOLIDATED_20261121_V1 — retained snapshot currency.
                        if tab != "referral-money", store.loaded,
                           store.currency != selectedCurrency {
                            Text(
                                "Showing last confirmed balance in \(store.currency) while \(selectedCurrency) refreshes."
                            )
                            .font(YHUFont.text(.footnote))
                            .foregroundColor(YHUTheme.muted)
                        }

                        if tab != "referral-money" && !store.errorText.isEmpty {
                            Text(store.errorText)
                                .font(YHUFont.text(.footnote))
                                .foregroundColor(YHUTheme.warning)
                                .walletSurface()
                        }

                        if tab != "referral-money" && !store.notice.isEmpty {
                            Text(store.notice)
                                .font(YHUFont.text(.footnote))
                                .foregroundColor(YHUTheme.success)
                                .walletSurface()
                        }

                        if tab == "referral-money" {
                            referralMoney
                        } else if store.loaded {
                            switch tab {
                            case "payment-methods":
                                methodList(
                                    store.paymentMethods,
                                    heading: "Payment Methods",
                                    subtitle:
                                        "Existing web payment providers. Eligible digital purchases in this native app use Apple In-App Purchase in Account Settings."
                                )

                            case "payout-methods":
                                methodList(
                                    store.payoutMethods,
                                    heading: "Payout Methods",
                                    subtitle:
                                        "How approved earnings can be withdrawn after admin review."
                                )

                            case "request-withdrawal":
                                withdrawalForm

                            case "payment-history":
                                ledger(
                                    store.payments,
                                    payout: false
                                )

                            case "payout-history":
                                ledger(
                                    store.payouts,
                                    payout: true
                                )

                            default:
                                overview
                            }

                        } else if !store.loading &&
                                  store.errorText.isEmpty {
                            Text(
                                "Wallet data unavailable. Tap Refresh to retry."
                            )
                            .foregroundColor(YHUTheme.muted)
                        }
                    }
                    .frame(maxWidth: 1000)
                    .frame(maxWidth: .infinity)
                    .padding(16)
                }
                .refreshable { await refreshActiveTab() }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.wallet", language: commonActionLanguage, fallback: "Wallet"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarLeading
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }

                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button {
                        Task { await refreshActiveTab() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(
                        tab == "referral-money" ? referralStore.loading || referralStore.submitting
                            : store.loading || store.submitting
                    )
                    .accessibilityLabel("Refresh Wallet")
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task(id: tab) {
            if tab == "referral-money" { await referralStore.load() }
        }
        .task {
            await store.load(
                currency: selectedCurrency
            )
            if let payoutID {
                await store.focusPayout(payoutID)
            }
        }
    }

    @MainActor
    private func refreshActiveTab() async {
        if tab == "referral-money" { await referralStore.load() }
        else { await store.load(currency: selectedCurrency) }
    }

    private var referralMoney: some View {
        VStack(alignment: .leading, spacing: 12) {
            YHUStaticText("Referral Money", key: "referral money").font(YHUFont.text(.headline))
            if referralStore.loading { ProgressView("Refreshing referral balance...") }
            if !referralStore.errorText.isEmpty {
                Text(referralStore.errorText).font(YHUFont.text(.footnote)).foregroundColor(YHUTheme.warning)
            }
            if !referralStore.notice.isEmpty {
                Text(referralStore.notice).font(YHUFont.text(.footnote)).foregroundColor(YHUTheme.success)
            }
            if let snapshot = referralStore.snapshot {
                let balance = snapshot.balance
                Text("\(snapshot.commissionRatePercent.formatted())% on eligible referral purchases. Separate from your regular Wallet.")
                    .font(YHUFont.text(.footnote)).foregroundColor(YHUTheme.muted)
                balanceCard("Available to Withdraw", Double(balance.availableMinor) / 100,
                            "\(balance.payingReferrals) paying referrals", currency: "USD")
                balanceCard("Total Earned", Double(balance.earnedMinor) / 100, "Eligible USD commissions", currency: "USD")
                balanceCard("Pending Withdrawals", Double(balance.reservedMinor) / 100, "Reserved for review", currency: "USD")
                if balance.heldMinor > 0 {
                    balanceCard("Held for Payment Review", Double(balance.heldMinor) / 100,
                                "Not available for withdrawal", currency: "USD")
                }
                balanceCard("Paid Out", Double(balance.paidMinor) / 100, "Confirmed payouts", currency: "USD")
                if balance.availableMinor > 0 || referralStore.hasPending {
                    referralWithdrawalForm
                } else {
                    Text("No referral balance available to withdraw.").foregroundColor(YHUTheme.muted)
                }
                Text("Referral Withdrawal History").font(YHUFont.text(.headline))
                if snapshot.withdrawals.isEmpty { Text("No referral withdrawals yet.").foregroundColor(YHUTheme.muted) }
                ForEach(snapshot.withdrawals) { row in
                    VStack(alignment: .leading, spacing: 5) {
                        Text(YHUWalletData.money(NSDecimalNumber(decimal: row.amount).doubleValue, row.currency))
                            .font(YHUFont.text(.subheadline).bold())
                        Text(YHUWalletData.label(row.status)).font(YHUFont.text(.caption)).foregroundColor(YHUTheme.accent)
                        if let stamp = row.createdAt {
                            let date = YHUBiz.date(stamp)
                            if date != .distantPast { Text(date.formatted(date: .abbreviated, time: .omitted)).font(YHUFont.text(.caption)) }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .walletSurface()
                }
            }
        }
    }

    private var referralWithdrawalForm: some View {
        VStack(alignment: .leading, spacing: 11) {
            Text("Request a referral withdrawal").font(YHUFont.text(.headline))
            Text(referralStore.hasPending
                 ? "One request is awaiting confirmation. Retry with the original amount and bank details."
                 : "USD bank transfer requests are reviewed before any money is sent.")
                .font(YHUFont.text(.footnote)).foregroundColor(YHUTheme.muted)
            Group {
                TextField("Amount (USD)", text: $referralWithdrawal.amount).keyboardType(.decimalPad)
                TextField("Bank Country", text: $referralWithdrawal.bankCountry)
                TextField("Bank Name", text: $referralWithdrawal.bankName)
                TextField("Account Holder", text: $referralWithdrawal.accountName)
                TextField("Account Number or IBAN", text: $referralWithdrawal.accountNumber).privacySensitive()
            }
            .textFieldStyle(.roundedBorder)
            .disabled(referralStore.submitting)
            Button {
                Task {
                    if await referralStore.submit(referralWithdrawal) {
                        referralWithdrawal = YHUReferralWithdrawal()
                    }
                }
            } label: {
                Text(referralStore.submitting ? "Submitting..." :
                     referralStore.hasPending ? "Check or Retry Request" : "Submit Withdrawal Request")
                    .frame(maxWidth: .infinity)
            }
            .buttonStyle(YHUWebPrimaryButtonStyle())
            .disabled(referralStore.loading || referralStore.submitting)
        }
        .walletSurface()
    }

    private var overview: some View {
        VStack(
            alignment: .leading,
            spacing: 15
        ) {
            HStack {
                Text("BALANCE OVERVIEW")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                Spacer()

                Picker(
                    "Currency",
                    selection: $selectedCurrency
                ) {
                    ForEach(
                        YHUWalletData.currencies,
                        id: \.self
                    ) { value in
                        Text(value).tag(value)
                    }
                }
                .pickerStyle(.menu)
                .onChange(
                    of: selectedCurrency
                ) { currency in
                    Task {
                        await store.load(currency: currency)
                    }
                }
            }

            LazyVGrid(
                columns: [
                    GridItem(
                        .adaptive(
                            minimum: 170
                        ),
                        spacing: 11
                    )
                ],
                spacing: 11
            ) {
                balanceCard(
                    "Available to Withdraw",
                    store.available,
                    "After reserved withdrawals are removed"
                )

                balanceCard(
                    "Total Approved Earnings",
                    store.approved,
                    "Approved from YH economy activity"
                )

                balanceCard(
                    "Reserved Withdrawals",
                    store.reserved,
                    "Funds linked to payout requests"
                )
            }

            VStack(
                alignment: .leading,
                spacing: 10
            ) {
                YHUStaticText("DIVISION BALANCE BREAKDOWN", key: "division balance breakdown")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                Text(
                    "Academy, Plazas and Federation earnings tracked through one wallet."
                )
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

                let breakdown = YHUWalletData.object(
                    store.balance["divisionBreakdown"]
                )

                ForEach(
                    ["universe", "academy", "plaza", "federation"],
                    id: \.self
                ) { division in
                    let data = YHUWalletData.object(
                        breakdown[division]
                    )

                    let approved = YHUWalletData.amount(
                        data["approvedEarnings"]
                    )

                    let reserved = YHUWalletData.amount(
                        data["reservedWithdrawals"]
                    )

                    let available =
                        data["available"] == nil
                        ? max(0, approved - reserved)
                        : YHUWalletData.amount(
                            data["available"]
                        )

                    HStack(alignment: .top) {
                        VStack(
                            alignment: .leading,
                            spacing: 4
                        ) {
                            Text(
                                YHUWalletData.text(data, "label").isEmpty
                                    ? (division == "plaza" ? "Plazas" : division == "universe" ? "Universe Referrals" : division.capitalized)
                                    : YHUWalletData.text(data, "label")
                            )
                            .font(YHUFont.text(.subheadline).bold())

                            Text(
                                "Approved: " +
                                YHUWalletData.money(
                                    approved, store.currency
                                )
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)

                            Text(
                                "Reserved: " +
                                YHUWalletData.money(
                                    reserved, store.currency
                                )
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer(minLength: 6)

                        Text(
                            YHUWalletData.money(
                                available, store.currency
                            )
                        )
                        .font(YHUFont.text(.subheadline).bold())
                        .foregroundColor(YHUTheme.accent)
                    }

                    if division != "federation" {
                        Divider()
                    }
                }
            }
            .walletSurface()

            Button {
                Task {
                    await store.load(
                        currency: selectedCurrency
                    )
                }
            } label: {
                Label(
                    "Refresh Wallet",
                    systemImage: "arrow.clockwise"
                )
                .frame(maxWidth: .infinity)
            }
            .buttonStyle(YHUWebPrimaryButtonStyle())
            .disabled(
                store.loading || store.submitting
            )
        }
    }

    private func balanceCard(
        _ name: String,
        _ value: Double,
        _ note: String,
        currency: String? = nil
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 8
        ) {
            Text(name.uppercased())
                .font(YHUFont.text(.caption2).bold())
                .foregroundColor(YHUTheme.accent)

            Text(
                YHUWalletData.money(
                    value, currency ?? store.currency
                )
            )
            .font(YHUFont.title(.title3).bold())
            .foregroundColor(YHUTheme.text)
            .minimumScaleFactor(0.7)
            .lineLimit(1)

            Text(note)
                .font(YHUFont.text(.caption2))
                .foregroundColor(YHUTheme.muted)
        }
        .frame(
            maxWidth: .infinity,
            alignment: .leading
        )
        .walletSurface()
    }

    private func methodList(
        _ rows: [[String: Any]],
        heading: String,
        subtitle: String
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 12
        ) {
            Text(heading)
                .font(YHUFont.text(.headline))

            Text(subtitle)
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

            if rows.isEmpty {
                YHUStaticText("No methods available yet.", key: "no methods available yet.")
                    .foregroundColor(YHUTheme.muted)
            }

            ForEach(
                Array(rows.enumerated()),
                id: \.offset
            ) { entry in
                let method = entry.element

                let label = YHUWalletData.text(
                    method,
                    "label", "id", "provider"
                )

                let status = YHUWalletData.text(
                    method, "status"
                )

                HStack(
                    alignment: .top,
                    spacing: 12
                ) {
                    Image(systemName: "creditcard.fill")
                        .font(YHUFont.title(.title3))
                        .foregroundColor(YHUTheme.accent)

                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(
                            label.isEmpty
                                ? "Method"
                                : label
                        )
                        .font(YHUFont.text(.subheadline).bold())

                        Text(
                            YHUWalletData.text(
                                method, "provider", "id"
                            )
                        )
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)

                        Text(
                            YHUWalletData.methodHint(method)
                        )
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 8)

                    Text(
                        status.isEmpty
                            ? "Available"
                            : YHUWalletData.label(status)
                    )
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(
                        status == "active"
                            ? .green
                            : YHUTheme.accent
                    )
                }
                .walletSurface()
            }
        }
    }

    private func ledger(
        _ records: [[String: Any]],
        payout: Bool
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 12
        ) {
            Text(
                payout
                    ? "Payout History"
                    : "Payment History"
            )
            .font(YHUFont.text(.headline))

            Text(
                payout
                    ? "Withdrawal requests and admin payout status updates."
                    : "Badge, division and other money-in records."
            )
            .font(YHUFont.text(.footnote))
            .foregroundColor(YHUTheme.muted)

            if records.isEmpty {
                Text(
                    payout
                        ? "No payouts yet."
                        : "No payments yet."
                )
                .foregroundColor(YHUTheme.muted)
            }

            ForEach(
                Array(records.prefix(12).enumerated()),
                id: \.offset
            ) { entry in
                let record = entry.element

                let rawCurrency = YHUWalletData.text(
                    record, "currency"
                )

                let currency = rawCurrency.isEmpty
                    ? "USD"
                    : rawCurrency.uppercased()

                let status = YHUWalletData.text(
                    record, "status"
                )

                HStack(
                    alignment: .top,
                    spacing: 10
                ) {
                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(
                            YHUWalletData.title(
                                record,
                                payout: payout
                            )
                        )
                        .font(YHUFont.text(.subheadline).bold())

                        Text(
                            [
                                YHUWalletData.text(
                                    record, "provider"
                                ),
                                YHUWalletData.methodLabel(
                                    YHUWalletData.text(
                                        record,
                                        "paymentMethod",
                                        "method"
                                    )
                                )
                            ]
                            .filter { !$0.isEmpty }
                            .joined(separator: " · ")
                        )
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 4)

                    VStack(
                        alignment: .trailing,
                        spacing: 5
                    ) {
                        Text(
                            YHUWalletData.money(
                                YHUWalletData.amount(
                                    record["amount"]
                                ),
                                currency
                            )
                        )
                        .font(YHUFont.text(.subheadline).bold())

                        Text(
                            status.isEmpty
                                ? "Not Set"
                                : YHUWalletData.label(status)
                        )
                        .font(YHUFont.text(.caption2))
                        .foregroundColor(YHUTheme.accent)
                    }
                }
                .walletSurface()
            }
        }
    }

    private var withdrawalForm: some View {
        VStack(
            alignment: .leading,
            spacing: 12
        ) {
            YHUStaticText("Request Withdrawal", key: "request withdrawal")
                .font(YHUFont.text(.headline))

            Text(
                "Use available balance. Payouts are reviewed by an administrator."
            )
            .font(YHUFont.text(.footnote))
            .foregroundColor(YHUTheme.muted)

            VStack(
                alignment: .leading,
                spacing: 11
            ) {
                TextField(
                    "Amount",
                    text: $withdrawal.amount
                )
                .keyboardType(.decimalPad)
                .textFieldStyle(.roundedBorder)
                .accessibilityLabel("Withdrawal amount")

                Picker(
                    "Currency",
                    selection: $withdrawal.currency
                ) {
                    ForEach(
                        YHUWalletData.currencies,
                        id: \.self
                    ) { item in
                        Text(item).tag(item)
                    }
                }

                Picker(
                    "Payout Method",
                    selection: $withdrawal.method
                ) {
                    ForEach(
                        YHUWalletData.methods,
                        id: \.self
                    ) { item in
                        Text(
                            YHUWalletData.methodLabel(item)
                        )
                        .tag(item)
                    }
                }

                if withdrawal.method == "local_bank"
                    || withdrawal.method == "card" {
                    TextField(
                        "Bank Country",
                        text: $withdrawal.bankCountry
                    )
                    .textFieldStyle(.roundedBorder)

                    TextField(
                        "Bank Name",
                        text: $withdrawal.bankName
                    )
                    .textFieldStyle(.roundedBorder)

                    TextField(
                        "Account Name",
                        text: $withdrawal.accountName
                    )
                    .textFieldStyle(.roundedBorder)

                    TextField(
                        "Account / Card Number",
                        text: $withdrawal.accountNumber
                    )
                    .textFieldStyle(.roundedBorder)
                    .privacySensitive()
                }

                if withdrawal.method == "crypto" {
                    TextField(
                        "Crypto Currency (e.g. USDT)",
                        text: $withdrawal.cryptoCurrency
                    )
                    .textFieldStyle(.roundedBorder)

                    TextField(
                        "Crypto Network (e.g. TRC20)",
                        text: $withdrawal.cryptoNetwork
                    )
                    .textFieldStyle(.roundedBorder)
                }

                YHUStaticText("Wallet Address / Note", key: "wallet address / note")
                    .font(YHUFont.text(.caption).bold())

                TextEditor(
                    text: $withdrawal.walletAddress
                )
                .frame(height: 78)
                .padding(5)
                .background(YHUTheme.text.opacity(0.07))
                .clipShape(
                    RoundedRectangle(cornerRadius: 9)
                )
                .privacySensitive()

                Button {
                    Task {
                        if await store.submit(withdrawal) {
                            selectedCurrency =
                                withdrawal.currency

                            withdrawal =
                                YHUWalletWithdrawal()

                            tab = "payout-history"
                        }
                    }
                } label: {
                    Text(
                        store.submitting
                            ? "Submitting..."
                            : "Submit Withdrawal Request"
                    )
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(YHUWebPrimaryButtonStyle())
                .disabled(
                    store.submitting || store.loading
                )
            }
            .walletSurface()
        }
    }
}

private struct YHUWalletSurface: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(14)
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .background(
                YHUTheme.text.opacity(0.06)
            )
            .overlay {
                RoundedRectangle(cornerRadius: 14)
                    .stroke(
                        YHUTheme.accent.opacity(0.18)
                    )
            }
            .clipShape(
                RoundedRectangle(cornerRadius: 14)
            )
    }
}

private extension View {
    func walletSurface() -> some View {
        modifier(YHUWalletSurface())
    }
}

// YHU_P5_VIEW_END_20261120
