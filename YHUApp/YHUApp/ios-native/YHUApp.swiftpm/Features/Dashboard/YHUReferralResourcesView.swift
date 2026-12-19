import SwiftUI
import UIKit

enum YHUUtilityDestination: String, Identifiable {
    case wallet
    case referrals
    case resources
    case contacts

    var id: String { rawValue }
}

private enum YHUUtilityStyle {
    static let card = YHUTheme.surface

    static let border = YHUTheme.accent.opacity(0.20)

    static func money(
        _ value: Any?,
        currency: String
    ) -> String {
        let amount: Double

        if let number = value as? NSNumber {
            amount = number.doubleValue
        } else if let string = value as? String {
            amount = Double(string) ?? 0
        } else {
            amount = 0
        }

        let formatter = NumberFormatter()
        formatter.numberStyle = .currency
        formatter.currencyCode = currency
        formatter.maximumFractionDigits = 2

        return formatter.string(
            from: NSNumber(value: amount)
        ) ?? "\(currency) \(String(format: "%.2f", amount))"
    }

    static func date(_ value: String) -> String {
        guard !value.isEmpty else {
            return "No date yet"
        }

        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        let date = formatter.date(from: value)
            ?? ISO8601DateFormatter().date(from: value)

        guard let date else {
            return value
        }

        return date.formatted(
            date: .abbreviated,
            time: .omitted
        )
    }

    static func status(
        _ item: [String: Any]
    ) -> String {
        let status = YHUDash.text(
            item, "status"
        ).lowercased()

        let reward = YHUDash.text(
            item, "rewardStatus"
        ).lowercased()

        if ["commission_created", "created"].contains(reward)
            || ["commission_earned", "reward_created"].contains(status) {
            return "Commission Earned"
        }

        if status == "qualified"
            || reward == "qualified" {
            return "Paying Referral"
        }

        if status == "rejected"
            || reward == "rejected" {
            return "Rejected"
        }

        if status == "pending"
            || reward == "awaiting_payment"
            || status.isEmpty {
            return "Awaiting First Purchase"
        }

        return status
            .replacingOccurrences(of: "_", with: " ")
            .capitalized
    }

    static func name(
        _ item: [String: Any]
    ) -> String {
        let name = YHUDash.text(
            item, "referredName"
        )

        if !name.isEmpty {
            return name
        }

        let username = YHUDash.text(
            item, "referredUsername"
        )

        if !username.isEmpty {
            return "@" + username.trimmingCharacters(
                in: CharacterSet(charactersIn: "@")
            )
        }

        let fallback = YHUDash.text(
            item, "referredEmail", "referredUid"
        )

        return fallback.isEmpty
            ? "Referred member"
            : fallback
    }
}

private struct YHUUtilityCard<Content: View>: View {
    @ViewBuilder var content: () -> Content

    var body: some View {
        content()
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(16)
            .background(YHUUtilityStyle.card)
            .overlay {
                RoundedRectangle(cornerRadius: 15)
                    .stroke(YHUUtilityStyle.border)
            }
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
    }
}

struct YHUReferralsView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss

    @State private var snapshot: [String: Any] = [:]
    @State private var loading = false
    @State private var loaded = false
    @State private var errorText = ""
    @State private var copied = false

    private var referral: [String: Any] {
        YHUDash.object(snapshot["referral"])
    }

    private var stats: [String: Any] {
        YHUDash.object(snapshot["stats"])
    }

    private var history: [[String: Any]] {
        Array(
            YHUDash.array(snapshot["referrals"])
                .prefix(8)
        )
    }

    private var currency: String {
        let first = YHUDash.text(
            stats, "currency"
        )

        let second = YHUDash.text(
            referral, "currency"
        )

        return (
            first.isEmpty
                ? (second.isEmpty ? "USD" : second)
                : first
        ).uppercased()
    }

    private var referralLink: String {
        YHUDash.text(referral, "link")
    }

    private var commissionCopy: String? {
        guard let rate = ((stats["commissionRatePercent"] ?? referral["commissionRatePercent"]) as? NSNumber)?.doubleValue,
              rate.isFinite, (0.0...100.0).contains(rate) else { return nil }
        // The localization key is legacy copy; display the percentage supplied by YHU.
        let translated = YHUNativeCopy.text("ui.static.share your universe link. when someone you invited makes a purchase or payment, you earn 2.81% commission from that payment inside the wallet system.", language: yhuAccountScreenLanguage, fallback: "Share your Universe link. When someone you invited makes a purchase or payment, you earn 2.81% commission from that payment inside the wallet system.")
        return translated.replacingOccurrences(of: "2.81", with: rate.formatted())
    }

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 15
                    ) {
                        Text(YHUNativeCopy.text("ui.static.universe referral program", language: yhuAccountScreenLanguage, fallback: "UNIVERSE REFERRAL PROGRAM"))
                            .font(YHUFont.text(.caption).bold())
                            .tracking(1.5)
                            .foregroundColor(YHUTheme.accent)

                        YHUStaticText("Invite members. Earn from their purchases.", key: "invite members. earn from their purchases.")
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.text)

                        if let commissionCopy {
                            Text(commissionCopy)
                                .font(YHUFont.text(.subheadline))
                                .foregroundColor(YHUTheme.muted)
                        }

                        if loading {
                            ProgressView("Refreshing referral data...")
                                .tint(YHUTheme.accent)
                        }

                        if !errorText.isEmpty {
                            YHUUtilityCard {
                                VStack(
                                    alignment: .leading,
                                    spacing: 9
                                ) {
                                    Text(errorText)
                                        .foregroundColor(YHUTheme.warning)

                                    Button(YHUNativeCopy.action(.retry, language: commonActionLanguage)) {
                                        Task {
                                            await refresh()
                                        }
                                    }
                                }
                            }
                        }

                        if loaded {
                            referralLinkCard

                            LazyVGrid(
                                columns: [
                                    GridItem(
                                        .adaptive(minimum: 180),
                                        spacing: 11
                                    )
                                ],
                                spacing: 11
                            ) {
                                metric(
                                    "Referral Code",
                                    value: YHUDash.text(
                                        referral, "code"
                                    ).isEmpty
                                        ? "Pending"
                                        : YHUDash.text(
                                            referral, "code"
                                        )
                                )

                                metric(
                                    "Total Invited",
                                    value: String(
                                        YHUDash.number(
                                            stats, "total"
                                        ) ?? 0
                                    )
                                )

                                metric(
                                    "Paying Referrals",
                                    value: String(
                                        YHUDash.number(
                                            stats,
                                            "payingReferrals",
                                            "qualified"
                                        ) ?? 0
                                    )
                                )

                                metric(
                                    "Total Earned",
                                    value: YHUUtilityStyle.money(
                                        stats["totalEarned"],
                                        currency: currency
                                    )
                                )
                            }

                            recentReferrals
                        }
                    }
                    .frame(maxWidth: 880)
                    .frame(maxWidth: .infinity)
                    .padding(17)
                }
                .refreshable {
                    await refresh()
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.referrals", language: commonActionLanguage, fallback: "Referrals"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            await refresh()
        }
    }

    private var referralLinkCard: some View {
        YHUUtilityCard {
            VStack(
                alignment: .leading,
                spacing: 11
            ) {
                Text(YHUNativeCopy.text("ui.static.your referral link", language: yhuAccountScreenLanguage, fallback: "YOUR REFERRAL LINK"))
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                Text(
                    referralLink.isEmpty
                        ? "Referral link unavailable"
                        : referralLink
                )
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.text)
                .textSelection(.enabled)

                Button {
                    guard !referralLink.isEmpty else {
                        return
                    }

                    UIPasteboard.general.string = referralLink
                    copied = true
                } label: {
                    Label(
                        copied ? "Link Copied" : "Copy Link",
                        systemImage: copied
                            ? "checkmark"
                            : "doc.on.doc"
                    )
                    .font(YHUFont.text(.subheadline).bold())
                    .frame(maxWidth: .infinity)
                    .padding(11)
                }
                .buttonStyle(YHUWebPrimaryButtonStyle())
                .disabled(referralLink.isEmpty)
            }
        }
    }

    private func metric(
        _ title: String,
        value: String
    ) -> some View {
        YHUUtilityCard {
            VStack(
                alignment: .leading,
                spacing: 9
            ) {
                Text(title.uppercased())
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(YHUTheme.muted)

                Text(value)
                    .font(YHUFont.text(.headline).bold())
                    .foregroundColor(YHUTheme.text)
                    .minimumScaleFactor(0.65)
                    .lineLimit(2)
            }
        }
    }

    private var recentReferrals: some View {
        YHUUtilityCard {
            VStack(
                alignment: .leading,
                spacing: 13
            ) {
                HStack {
                    VStack(
                        alignment: .leading,
                        spacing: 4
                    ) {
                        YHUStaticText("RECENT REFERRALS", key: "recent referrals")
                            .font(YHUFont.text(.caption).bold())
                            .foregroundColor(YHUTheme.accent)

                        YHUStaticText("Referral commission activity", key: "referral commission activity")
                            .font(YHUFont.text(.headline))
                            .foregroundColor(YHUTheme.text)
                    }

                    Spacer()

                    Button {
                        Task {
                            await refresh()
                        }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(loading)
                }

                if history.isEmpty {
                    Text(
                        YHUNativeCopy.text("ui.static.no referrals yet. copy your link and invite your first member into yh universe.", language: yhuAccountScreenLanguage, fallback: "No referrals yet. Copy your link and invite your first member into YH Universe.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                } else {
                    ForEach(
                        Array(history.enumerated()),
                        id: \.offset
                    ) { index, item in
                        if index > 0 {
                            Divider()
                        }

                        historyRow(item)
                    }
                }
            }
        }
    }

    private func historyRow(
        _ item: [String: Any]
    ) -> some View {
        let name = YHUUtilityStyle.name(item)
        let status = YHUUtilityStyle.status(item)

        let date = YHUDash.text(
            item,
            "latestCommissionAt",
            "rewardCreatedAt",
            "qualifiedAt",
            "capturedAt"
        )

        let division = YHUDash.text(
            item, "qualifiedDivision"
        )

        let commissionCount = YHUDash.number(item, "commissionCount") ?? 0
        let amount = item["commissionAmount"]
            ?? item["rewardAmount"]

        let itemCurrency = YHUDash.text(
            item, "currency"
        )

        return VStack(
            alignment: .leading,
            spacing: 7
        ) {
            HStack(alignment: .top) {
                Text(name)
                    .font(YHUFont.text(.subheadline).bold())
                    .foregroundColor(YHUTheme.text)

                Spacer(minLength: 8)

                Text(status)
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(
                        status == "Commission Earned"
                            ? .green
                            : YHUTheme.accent
                    )
            }

            HStack {
                Text(YHUUtilityStyle.date(date))
                Spacer(minLength: 5)

                Text(
                    division.isEmpty
                        ? "Awaiting first purchase"
                        : "Latest purchase: \(division)"
                )
            }
            .font(YHUFont.text(.caption2))
            .foregroundColor(YHUTheme.muted)

            if commissionCount > 0 {
                Text("\(commissionCount) payment\(commissionCount == 1 ? "" : "s")")
                    .font(YHUFont.text(.caption2))
                    .foregroundColor(YHUTheme.muted)
            }

            if status == "Commission Earned" {
                Text(
                    YHUUtilityStyle.money(
                        amount,
                        currency: itemCurrency.isEmpty
                            ? currency
                            : itemCurrency
                    )
                )
                .font(YHUFont.text(.footnote).bold())
                .foregroundColor(YHUTheme.success)
            }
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
            let result = try await YHUDash.fetch(
                "/api/universe/referrals/me"
            )

            snapshot = result
            loaded = true
            copied = false
        } catch {
            errorText = error.localizedDescription
        }
    }
}

// YHU_P6_RESOURCES_20261120
private struct YHUResourceItem: Identifiable {
    let id: String
    let eyebrow: String
    let name: String
    let copy: String
    let destination: URL
    let logo: URL?
}

struct YHUResourcesView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss

    private let resources: [YHUResourceItem] = [
        .init(
            id: "itruematch",
            eyebrow: "Featured Website",
            name: "itruematch.com",
            copy: "Relationship and premium-network platform.",
            destination: URL(string: "https://itruematch.com")!,
            logo: URL(string: "https://www.google.com/s2/favicons?sz=128&domain_url=https://itruematch.com")
        ),
        .init(
            id: "2812-enterprises",
            eyebrow: "Featured Website",
            name: "2812 Enterprises",
            copy: "Explore the 2812 Enterprises ecosystem.",
            destination: URL(string: "https://2812enterprises.com/")!,
            logo: URL(string: "https://www.google.com/s2/favicons?sz=128&domain_url=https://2812enterprises.com/")
        ),
        .init(
            id: "artificial-empire",
            eyebrow: "Featured Website",
            name: "Artificial Empire",
            copy: "Official Artificial Empire website.",
            destination: URL(string: "https://artificialempire.org/")!,
            logo: URL(string: "https://www.google.com/s2/favicons?sz=128&domain_url=https://artificialempire.org/")
        ),
        .init(
            id: "mylink4u",
            eyebrow: "Featured Website",
            name: "MyLink4U",
            copy: "Official MyLink4U website.",
            destination: URL(string: "https://mylink4u.com/")!,
            logo: URL(string: "https://www.google.com/s2/favicons?sz=128&domain_url=https://mylink4u.com/")
        ),
        .init(
            id: "iconnectyou",
            eyebrow: "Featured Website",
            name: "iConnectYou",
            copy: "Official iConnectYou website.",
            destination: URL(string: "https://iconnectyou.io/")!,
            logo: nil
        ),
        .init(
            id: "quality-method",
            eyebrow: "Premium Resource",
            name: "The Qu_AI_lity Method",
            copy: "Recommended external premium method.",
            destination: URL(string: "https://michaelheidelberg.gumroad.com/l/qu_ai_litymethod")!,
            logo: URL(string: "https://www.younghustlersuniverse.com/images/2812.png")
        ),
        .init(
            id: "facemax",
            eyebrow: "Premium Resource",
            name: "The FaceMax Protocol",
            copy: "External protocol resource.",
            destination: URL(string: "https://www.facemaxprotocol.com/")!,
            logo: nil
        )
    ]

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 13
                    ) {
                        YHUStaticText("QUICK ACCESS", key: "quick access")
                            .font(YHUFont.text(.caption).bold())
                            .tracking(1.5)
                            .foregroundColor(YHUTheme.accent)

                        YHUStaticText("Partnerships and Resources", key: "partnerships and resources")
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.text)

                        LazyVGrid(
                            columns: [
                                GridItem(.adaptive(minimum: 275), spacing: 12)
                            ],
                            spacing: 12
                        ) {
                            ForEach(resources) { resource in
                            Link(
                                destination: resource.destination
                            ) {
                                HStack(spacing: 13) {
                                    Group {
                                        if let url = resource.logo {
                                            AsyncImage(url: url) { image in
                                                image
                                                    .resizable()
                                                    .scaledToFit()
                                            } placeholder: {
                                                Image(systemName: "globe")
                                            }
                                        } else {
                                            Image(systemName: "globe")
                                        }
                                    }
                                    .frame(
                                        width: 30,
                                        height: 30
                                    )
                                    .foregroundColor(YHUTheme.accent)

                                    VStack(
                                        alignment: .leading,
                                        spacing: 5
                                    ) {
                                        Text(resource.eyebrow.uppercased())
                                            .font(YHUFont.text(.caption2).bold())
                                            .foregroundColor(YHUTheme.muted)

                                        Text(resource.name)
                                            .font(YHUFont.text(.headline))
                                            .foregroundColor(YHUTheme.text)

                                        Text(resource.copy)
                                            .font(YHUFont.text(.caption))
                                            .foregroundColor(YHUTheme.muted)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }

                                    Spacer()

                                    Image(systemName: "arrow.up.right")
                                        .font(YHUFont.text(.footnote).bold())
                                        .foregroundColor(YHUTheme.accent)
                                }
                                .padding(15)
                                .background(YHUUtilityStyle.card)
                                .overlay {
                                    RoundedRectangle(cornerRadius: 14)
                                        .stroke(YHUUtilityStyle.border)
                                }
                                .clipShape(
                                    RoundedRectangle(cornerRadius: 14)
                                )
                            }
                            .buttonStyle(.plain)
                            .accessibilityLabel(
                                Text(resource.name + ". " + resource.copy)
                            )
                            }
                        }
                    }
                    .frame(maxWidth: 1020)
                    .frame(maxWidth: .infinity)
                    .padding(17)
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.resources", language: yhuAccountScreenLanguage, fallback: "Resources"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
    }
}
