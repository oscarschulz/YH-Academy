import SwiftUI

// YHU_P7_BADGE_UI_20261120

private enum YHUAppleBadgeBilling: String, CaseIterable {
    case monthly, one_time, lifetime

    var label: String {
        switch self {
        case .monthly:
            return "Monthly Subscription"
        case .one_time:
            return "One-Time Access (30 days)"
        case .lifetime:
            return "Lifetime Access"
        }
    }
}

struct YHUAppleBadgeView: View {
    let division: String
    let userID: String
    let onVerified: () -> Void

    @Environment(\.dismiss) private var dismiss

    @State private var options: [YHUAppleBadgeOption] = []
    @State private var selection = "monthly"
    @State private var loading = false
    @State private var busy = false
    @State private var errorText = ""

    private var code: String {
        division == "federation" ? "YHF" : "YHA"
    }

    private var choice: YHUAppleBadgeOption? {
        options.first { $0.id == selection }
    }

    var body: some View {
        NavigationView {
            ScrollView {
                VStack(
                    alignment: .leading,
                    spacing: 15
                ) {
                    Text("OPTIONAL VERIFICATION ADD-ON")
                        .font(.caption.bold())
                        .foregroundColor(YHUTheme.cyan)

                    Text("\(code) Verification Badge")
                        .font(.title2.bold())

                    Text(
                        division == "academy"
                        ? "YHA verification on your profile and Learn From access inside the Academy AI Coach."
                        : "YHF verification on your profile and access to the private Federation Telegram group."
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)

                    if loading {
                        ProgressView(
                            "Loading App Store prices..."
                        )
                        .tint(YHUTheme.cyan)
                    }

                    if !YHUAppleBadgePurchases.isConfigured {
                        Text(
                            "Apple purchase setup required: the public RevenueCat SDK key has not been configured."
                        )
                        .font(.footnote)
                        .foregroundColor(.orange)
                    }

                    if !errorText.isEmpty {
                        Text(errorText)
                            .font(.footnote)
                            .foregroundColor(.orange)
                    }

                    Text("CHOOSE BILLING OPTION")
                        .font(.caption.bold())
                        .foregroundColor(YHUTheme.cyan)

                    ForEach(
                        YHUAppleBadgeBilling.allCases,
                        id: \.rawValue
                    ) { billing in
                        let item = options.first {
                            $0.id == billing.rawValue
                        }

                        Button {
                            selection = billing.rawValue
                        } label: {
                            HStack(spacing: 11) {
                                Image(
                                    systemName:
                                        selection == billing.rawValue
                                        ? "largecircle.fill.circle"
                                        : "circle"
                                )
                                .foregroundColor(YHUTheme.cyan)

                                VStack(
                                    alignment: .leading,
                                    spacing: 3
                                ) {
                                    Text(billing.label)
                                        .font(.subheadline.bold())

                                    Text(
                                        item?.detail
                                        ?? (billing == .one_time
                                            ? "30-day Apple purchases are unavailable until backend expiry verification is supported."
                                            : "Not available in the App Store")
                                    )
                                    .font(.caption)
                                    .foregroundColor(YHUTheme.muted)
                                }

                                Spacer(minLength: 4)

                                Text(item?.price ?? "—")
                                    .font(.subheadline.bold())
                                    .foregroundColor(YHUTheme.cyan)
                            }
                            .padding(13)
                            .background(
                                Color.white.opacity(
                                    selection == billing.rawValue
                                    ? 0.13 : 0.055
                                )
                            )
                            .clipShape(
                                RoundedRectangle(cornerRadius: 12)
                            )
                        }
                        .buttonStyle(.plain)
                        .disabled(item == nil || busy)
                    }

                    Text(
                        "The App Store determines the final price for your Apple Account region. Monthly plans renew automatically unless canceled in Apple Account settings."
                    )
                    .font(.caption)
                    .foregroundColor(YHUTheme.muted)

                    Button {
                        Task { await buy() }
                    } label: {
                        Label(
                            busy
                                ? "Processing..."
                                : "Continue with Apple",
                            systemImage: "apple.logo"
                        )
                        .frame(
                            maxWidth: .infinity,
                            minHeight: 45
                        )
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(
                        choice == nil || busy || loading
                    )

                    Button {
                        Task { await restore() }
                    } label: {
                        Label(
                            "Restore Purchases",
                            systemImage: "arrow.clockwise"
                        )
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .disabled(
                        busy ||
                        loading ||
                        !YHUAppleBadgePurchases.isConfigured
                    )

                    HStack(spacing: 12) {
                        Link(
                            "Terms",
                            destination: URL(
                                string: "https://www.younghustlersuniverse.com/terms.html"
                            )!
                        )

                        Link(
                            "Privacy",
                            destination: URL(
                                string: "https://www.younghustlersuniverse.com/privacy.html"
                            )!
                        )

                        Link(
                            "Apple EULA",
                            destination: URL(
                                string: "https://www.apple.com/legal/internet-services/itunes/dev/stdeula/"
                            )!
                        )
                    }
                    .font(.caption)
                }
                .frame(maxWidth: 660)
                .frame(maxWidth: .infinity)
                .padding(18)
            }
            .background(
                YHUTheme.background.ignoresSafeArea()
            )
            .navigationTitle("\(code) Badge")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Done") {
                        dismiss()
                    }
                    .disabled(busy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .task {
            await load()
        }
    }

    @MainActor
    private func load() async {
        guard !loading, !busy else { return }

        loading = true
        defer { loading = false }

        errorText = ""

        do {
            options = try await YHUAppleBadgePurchases.options(
                division: division,
                userID: userID
            )

            if !options.contains(where: {
                $0.id == selection
            }) {
                selection = options.first?.id ?? "monthly"
            }

            if options.isEmpty {
                errorText =
                    "No matching \(code) App Store packages are configured."
            }
        } catch {
            options = []
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func buy() async {
        guard !busy, let selected = choice else {
            return
        }

        busy = true
        defer { busy = false }

        errorText = ""

        do {
            let verified = try await YHUAppleBadgePurchases.buy(
                selected,
                division: division,
                userID: userID
            )

            if verified {
                onVerified()
                dismiss()
            }
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func restore() async {
        guard !busy else { return }

        busy = true
        defer { busy = false }

        errorText = ""

        do {
            try await YHUAppleBadgePurchases.restore(
                division: division,
                userID: userID
            )

            onVerified()
            dismiss()

        } catch {
            errorText = error.localizedDescription
        }
    }
}

// YHU_P7_BADGE_UI_END_20261120
