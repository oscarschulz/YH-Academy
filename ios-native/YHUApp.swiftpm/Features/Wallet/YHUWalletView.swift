import SwiftUI

// YHU_DASHBOARD_P5_WALLET_VIEW_20261120

struct YHUWalletView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var store = YHUWalletStore()

    @State private var tab = "overview"
    @State private var selectedCurrency = "USD"
    @State private var withdrawal = YHUWalletWithdrawal()

    private let tabs: [(String, String)] = [
        ("overview", "Overview"),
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
                            .font(.caption2.bold())
                            .tracking(2)
                            .foregroundColor(YHUTheme.cyan)

                        Text("Universal Wallet")
                            .font(.title2.bold())
                            .foregroundColor(.white)

                        Text(
                            "Manage your balance, payment methods and payout requests."
                        )
                        .font(.subheadline)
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
                                            .font(.caption.bold())
                                            .foregroundColor(.white)
                                            .padding(.horizontal, 13)
                                            .frame(minHeight: 40)
                                            .background(
                                                tab == item.0
                                                    ? YHUTheme.gold.opacity(0.12)
                                                    : Color.white.opacity(0.075)
                                            )
                                            .clipShape(
                                                RoundedRectangle(
                                                    cornerRadius: 9
                                                )
                                            )
                                            .yhuCardLining(cornerRadius: 9, featured: tab == item.0)
                                    }
                                    .buttonStyle(.plain)
                                    .accessibilityAddTraits(tab == item.0 ? .isSelected : [])
                                }
                            }
                        }

                        if store.loading {
                            ProgressView("Refreshing wallet...")
                                .tint(YHUTheme.cyan)
                        }

                        // YHU_DASH_CONSOLIDATED_20261121_V1 — retained snapshot currency.
                        if store.loaded &&
                           store.currency != selectedCurrency {
                            Text(
                                "Showing last confirmed balance in \(store.currency) while \(selectedCurrency) refreshes."
                            )
                            .font(.footnote)
                            .foregroundColor(YHUTheme.muted)
                        }

                        if !store.errorText.isEmpty {
                            Text(store.errorText)
                                .font(.footnote)
                                .foregroundColor(.orange)
                                .walletSurface()
                        }

                        if !store.notice.isEmpty {
                            Text(store.notice)
                                .font(.footnote)
                                .foregroundColor(.green)
                                .walletSurface()
                        }

                        if store.loaded {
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
                .refreshable {
                    await store.load(
                        currency: selectedCurrency
                    )
                }
            }
            .navigationTitle("Wallet")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarLeading
                ) {
                    Button("Done") {
                        dismiss()
                    }
                }

                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button {
                        Task {
                            await store.load(
                                currency: selectedCurrency
                            )
                        }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(
                        store.loading || store.submitting
                    )
                    .accessibilityLabel("Refresh Wallet")
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .task {
            await store.load(
                currency: selectedCurrency
            )
        }
    }

    private var overview: some View {
        VStack(
            alignment: .leading,
            spacing: 15
        ) {
            HStack {
                Text("BALANCE OVERVIEW")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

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
                Text("DIVISION BALANCE BREAKDOWN")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                Text(
                    "Academy, Plazas and Federation earnings tracked through one wallet."
                )
                .font(.footnote)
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
                            .font(.subheadline.bold())

                            Text(
                                "Approved: " +
                                YHUWalletData.money(
                                    approved, store.currency
                                )
                            )
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)

                            Text(
                                "Reserved: " +
                                YHUWalletData.money(
                                    reserved, store.currency
                                )
                            )
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer(minLength: 6)

                        Text(
                            YHUWalletData.money(
                                available, store.currency
                            )
                        )
                        .font(.subheadline.bold())
                        .foregroundColor(YHUTheme.cyan)
                    }

                    if division != "federation" {
                        Divider()
                    }
                }
            }
            .walletSurface(featured: true)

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
            .buttonStyle(.borderedProminent)
            .disabled(
                store.loading || store.submitting
            )
        }
    }

    private func balanceCard(
        _ name: String,
        _ value: Double,
        _ note: String
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 8
        ) {
            Text(name.uppercased())
                .font(.caption2.bold())
                .foregroundColor(YHUTheme.cyan)

            Text(
                YHUWalletData.money(
                    value, store.currency
                )
            )
            .font(.title3.bold())
            .foregroundColor(.white)
            .minimumScaleFactor(0.7)
            .lineLimit(1)

            Text(note)
                .font(.caption2)
                .foregroundColor(YHUTheme.muted)
        }
        .frame(
            maxWidth: .infinity,
            alignment: .leading
        )
        .walletSurface(featured: true)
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
                .font(.headline)

            Text(subtitle)
                .font(.footnote)
                .foregroundColor(YHUTheme.muted)

            if rows.isEmpty {
                Text("No methods available yet.")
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
                        .font(.title3)
                        .foregroundColor(YHUTheme.cyan)

                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(
                            label.isEmpty
                                ? "Method"
                                : label
                        )
                        .font(.subheadline.bold())

                        Text(
                            YHUWalletData.text(
                                method, "provider", "id"
                            )
                        )
                        .font(.caption)
                        .foregroundColor(YHUTheme.muted)

                        Text(
                            YHUWalletData.methodHint(method)
                        )
                        .font(.caption)
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 8)

                    Text(
                        status.isEmpty
                            ? "Available"
                            : YHUWalletData.label(status)
                    )
                    .font(.caption2.bold())
                    .foregroundColor(
                        status == "active"
                            ? .green
                            : YHUTheme.cyan
                    )
                }
                .walletSurface(featured: true)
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
            .font(.headline)

            Text(
                payout
                    ? "Withdrawal requests and admin payout status updates."
                    : "Badge, division and other money-in records."
            )
            .font(.footnote)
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
                        .font(.subheadline.bold())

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
                        .font(.caption)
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
                        .font(.subheadline.bold())

                        Text(
                            status.isEmpty
                                ? "Not Set"
                                : YHUWalletData.label(status)
                        )
                        .font(.caption2)
                        .foregroundColor(YHUTheme.cyan)
                    }
                }
                .walletSurface(featured: true)
            }
        }
    }

    private var withdrawalForm: some View {
        VStack(
            alignment: .leading,
            spacing: 12
        ) {
            Text("Request Withdrawal")
                .font(.headline)

            Text(
                "Use available balance. Payouts are reviewed by an administrator."
            )
            .font(.footnote)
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

                Text("Wallet Address / Note")
                    .font(.caption.bold())

                TextEditor(
                    text: $withdrawal.walletAddress
                )
                .frame(height: 78)
                .padding(5)
                .background(Color.white.opacity(0.07))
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
                .buttonStyle(.borderedProminent)
                .disabled(
                    store.submitting || store.loading
                )
            }
            .walletSurface(featured: true)
        }
    }
}

private struct YHUWalletSurface: ViewModifier {
    let featured: Bool

    func body(content: Content) -> some View {
        content
            .padding(14)
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .background(
                Color.white.opacity(0.06)
            )
            .yhuCardLining(cornerRadius: 14, featured: featured, neutral: YHUTheme.cyan.opacity(0.18))
            .clipShape(
                RoundedRectangle(cornerRadius: 14)
            )
    }
}

private extension View {
    func walletSurface(featured: Bool = false) -> some View {
        modifier(YHUWalletSurface(featured: featured))
    }
}

// YHU_P5_VIEW_END_20261120
