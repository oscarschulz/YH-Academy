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
    static let card = Color(
        red: 11.0/255,
        green: 29.0/255,
        blue: 51.0/255
    )

    static let border = YHUTheme.cyan.opacity(0.20)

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

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 15
                    ) {
                        Text("UNIVERSE REFERRAL PROGRAM")
                            .font(.caption.bold())
                            .tracking(1.5)
                            .foregroundColor(YHUTheme.cyan)

                        Text("Invite members. Earn from their purchases.")
                            .font(.title2.bold())
                            .foregroundColor(.white)

                        Text(
                            "Share your Universe link. When someone you invited makes a purchase or payment, you earn 2.81% commission from that payment inside the wallet system."
                        )
                        .font(.subheadline)
                        .foregroundColor(YHUTheme.muted)

                        if loading {
                            ProgressView("Refreshing referral data...")
                                .tint(YHUTheme.cyan)
                        }

                        if !errorText.isEmpty {
                            YHUUtilityCard {
                                VStack(
                                    alignment: .leading,
                                    spacing: 9
                                ) {
                                    Text(errorText)
                                        .foregroundColor(.orange)

                                    Button("Retry") {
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
            .navigationTitle("Referrals")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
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
                Text("YOUR REFERRAL LINK")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                Text(
                    referralLink.isEmpty
                        ? "Referral link unavailable"
                        : referralLink
                )
                .font(.footnote)
                .foregroundColor(.white)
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
                    .font(.subheadline.bold())
                    .frame(maxWidth: .infinity)
                    .padding(11)
                }
                .buttonStyle(.borderedProminent)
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
                    .font(.caption2.bold())
                    .foregroundColor(YHUTheme.muted)

                Text(value)
                    .font(.headline.bold())
                    .foregroundColor(.white)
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
                        Text("RECENT REFERRALS")
                            .font(.caption.bold())
                            .foregroundColor(YHUTheme.cyan)

                        Text("Referral commission activity")
                            .font(.headline)
                            .foregroundColor(.white)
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
                        "No referrals yet. Copy your link and invite your first member into YH Universe."
                    )
                    .font(.footnote)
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
                    .font(.subheadline.bold())
                    .foregroundColor(.white)

                Spacer(minLength: 8)

                Text(status)
                    .font(.caption2.bold())
                    .foregroundColor(
                        status == "Commission Earned"
                            ? .green
                            : YHUTheme.cyan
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
            .font(.caption2)
            .foregroundColor(YHUTheme.muted)

            if commissionCount > 0 {
                Text("\(commissionCount) payment\(commissionCount == 1 ? "" : "s")")
                    .font(.caption2)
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
                .font(.footnote.bold())
                .foregroundColor(.green)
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
                        Text("QUICK ACCESS")
                            .font(.caption.bold())
                            .tracking(1.5)
                            .foregroundColor(YHUTheme.cyan)

                        Text("Partnerships and Resources")
                            .font(.title2.bold())
                            .foregroundColor(.white)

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
                                    .foregroundColor(YHUTheme.cyan)

                                    VStack(
                                        alignment: .leading,
                                        spacing: 5
                                    ) {
                                        Text(resource.eyebrow.uppercased())
                                            .font(.caption2.bold())
                                            .foregroundColor(YHUTheme.muted)

                                        Text(resource.name)
                                            .font(.headline)
                                            .foregroundColor(.white)

                                        Text(resource.copy)
                                            .font(.caption)
                                            .foregroundColor(YHUTheme.muted)
                                            .fixedSize(horizontal: false, vertical: true)
                                    }

                                    Spacer()

                                    Image(systemName: "arrow.up.right")
                                        .font(.footnote.bold())
                                        .foregroundColor(YHUTheme.cyan)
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
            .navigationTitle("Resources")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
    }
}
