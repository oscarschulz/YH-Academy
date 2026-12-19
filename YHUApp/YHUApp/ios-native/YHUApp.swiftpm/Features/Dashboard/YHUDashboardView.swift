import SwiftUI

// YHU_UI_SINGLE_PASS_20261121_V2
// Native Dashboard uses the existing YHU backend.
// No direct Firebase/Supabase connection or second database.

enum YHUDash {
    static let panel = YHUTheme.panel

    static let line = YHUTheme.edge

    static let divisions = [
        "academy",
        "plazas",
        "federation"
    ]

    static let activityImages = [
        "/images/YHA/photo_2026-04-23_11-11-56.webp",
        "/images/YHA/photo_2026-04-23_11-11-55.webp",
        "/images/YHA/photo_2026-04-23_11-11-55%20%282%29.webp",
        "/images/YHA/photo_2026-04-23_11-11-54.webp",
        "/images/YHA/photo_2026-04-23_11-11-50.webp",
        "/images/YHA/photo_2026-04-23_11-11-52%20%282%29.webp",
        "/images/YHA/photo_2026-04-23_11-11-50%20%282%29.webp",
        "/images/YHA/photo_2026-04-23_11-11-49.webp",
        "/images/YHA/photo_2026-04-23_11-11-48.webp",
        "/images/YHA/photo_2026-04-23_11-11-48%20%282%29.webp",
        "/images/YHA/photo_2026-04-23_11-11-47.webp",
        "/images/YHA/photo_2026-04-23_11-11-46.webp",
        "/images/YHA/photo_2026-04-23_11-11-45.webp",
        "/images/YHA/photo_2026-04-23_11-11-44.webp",
        "/images/YHA/photo_2026-04-23_11-11-43.webp",
        "/images/YHA/photo_2026-04-23_11-11-42.webp"
    ]

    static func icon(_ id: String) -> String {
        switch id {
        case "academy": return "star.circle.fill"
        case "plazas": return "globe"
        default: return "hexagon.fill"
        }
    }

    static func statusRoute(_ id: String) -> String {
        switch id {
        case "academy":
            return "/api/academy/membership-status"
        case "plazas":
            return "/api/plaza/application-status"
        default:
            return "/api/federation/application-status"
        }
    }

    static func scoreRoute(_ id: String) -> String {
        switch id {
        case "academy":
            return "/api/academy/progression"
        case "plazas":
            return "/api/plaza/reputation?limit=50"
        default:
            return "/api/federation/influence?limit=50"
        }
    }

    static func object(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    static func array(_ value: Any?) -> [[String: Any]] {
        (value as? [Any] ?? []).compactMap {
            $0 as? [String: Any]
        }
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

    static func number(
        _ data: [String: Any],
        _ keys: String...
    ) -> Int? {
        for key in keys {
            if let value = data[key] as? NSNumber {
                return value.intValue
            }

            if let value = data[key] as? String,
               let number = Int(value) {
                return number
            }
        }
        return nil
    }

    static func fetch(
        _ route: String
    ) async throws -> [String: Any] {
        try await YHUAPI.requestObject(route)
    }
}

private struct YHUDashAccess {
    var checked = false
    var hasApplication = false
    var approved = false
    var pending = false
    var status = ""
    var error = ""
    var details: [String: Any] = [:]

    var label: String {
        if !error.isEmpty { return "Check failed" }
        if !checked { return "Checking" }
        if approved { return "Approved" }
        if ["rejected", "declined", "denied"].contains(status) {
            return "Rejected"
        }
        if status == "waitlisted" { return "Waitlisted" }
        if status == "shortlisted" { return "Shortlisted" }
        if pending { return "Pending" }
        if hasApplication { return "Under Review" }
        return "Not Applied"
    }
}

private struct YHUDashActivity: Identifiable {
    let id: String
    let title: String
}

private struct YHUDashDivision: Identifiable {
    let id: String
}

private enum YHUDashMembershipDestination: String, Identifiable {
    case application, workspace
    var id: String { rawValue }
}

// YHU_DASH_CONSOLIDATED_20261121_V1: native notification destinations.
private struct YHUDashNotificationDestination {
    let target: String
    let id: String
}

struct YHUDashboardView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @EnvironmentObject private var session: YHUSession
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let user: YHUUser

    @State private var profile: [String: Any] = [:]
    @State private var access: [String: YHUDashAccess] = [:]
    @State private var leaderboard: [[String: Any]] = []
    @State private var squad: [String: Any] = [:]

    @State private var selectedDivision: YHUDashDivision?
    @State private var membershipDestination: YHUDashMembershipDestination?
    @State private var accountOpen = false
    @State private var showingProfile = false
    @State private var profileAfterAccount = false
    @State private var openingDivision: String?
    @State private var academyHome: [String: Any] = [:]
    @State private var leaderboardMeta: [String: Any] = [:]
    @State private var activityVisual: YHUDashActivity?
    @State private var activityEntered = false
    @State private var activityIndex = 0
    @State private var showingNotifications = false

    @State private var pendingNotification:
        YHUDashNotificationDestination?

    @State private var notificationRoomID = ""
    @State private var messageScope: YHUMessageScope = .universal
    @State private var notificationBusinessID = ""
    @State private var notificationPlazaDestination: YHUPlazaAlertDestination?
    @State private var notificationPayoutID: String?
    @State private var notificationSquadMissionID = ""
    @State private var showingMessages = false
    @State private var showingBusinessChats = false
    @State private var checkingBusinessChats = false
    @State private var businessAccessAlert = false
    @State private var businessAccessMessage = ""
    @State private var messagesUnread = 0
    @State private var showingSearch = false
    @State private var showingSupport = false
    @State private var showingSquad = false
    @StateObject private var notifications = YHUNotificationCenter()
    @State private var activeUtility: YHUUtilityDestination?
    @State private var loading = false
    @State private var errorText = ""
    @State private var revision = 0

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        sessionNotice
                        operatorPanel

                        Button {
                            showingSearch = true
                        } label: {
                            Label(
                                YHUNativeCopy.text("ui.static.search across yh universe...", language: yhuAccountScreenLanguage, fallback: "Search across YH Universe..."),
                                systemImage: "magnifyingglass"
                            )
                            .font(YHUFont.text(.subheadline).bold())
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                        }
                        .buttonStyle(.bordered)
                        .tint(YHUTheme.accent)
                        .frame(maxWidth: horizontalSizeClass == .regular ? 440 : .infinity, alignment: .leading)

                        Text(YHUNativeCopy.text("ui.static.your divisions", language: yhuAccountScreenLanguage, fallback: "YOUR DIVISIONS"))
                            .font(YHUFont.text(.caption).bold())
                            .tracking(2)
                            .foregroundColor(YHUTheme.accent)

                        divisionCards

                        leaderboardPanel
                        squadPanel
                        universeActivity
                    }
                    .frame(maxWidth: horizontalSizeClass == .regular ? 1180 : 850)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, 16)
                    .padding(.top, 16)
                    .padding(.bottom, 32)
                }
                .refreshable {
                    await refreshDashboard()
                }
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    nativeBottomNavigation
                }
            }
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    HStack(spacing: 8) {
                        Image("YHULogo", bundle: YHUAssets.bundle)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 27, height: 27)

                        Text("YH Universe")
                            .font(YHUFont.text(.subheadline).bold())
                            .lineLimit(1)
                            .minimumScaleFactor(0.8)
                    }
                    .accessibilityElement(children: .combine)
                }

                ToolbarItemGroup(placement: .navigationBarTrailing) {
                    if horizontalSizeClass == .regular {
                        Button {
                            Task { await openBusinessChats() }
                        } label: {
                            Image(systemName: "bubble.left.and.bubble.right.fill")
                        }
                        .disabled(checkingBusinessChats)
                        .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.business chats", language: commonActionLanguage, fallback: "Business Chats")))
                    }

                    Button {
                        openMessages(scope: .universal)
                    } label: {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: "bubble.left.and.bubble.right")

                            if messagesUnread > 0 {
                                Text(messagesUnread > 99 ? "99+" : "\(messagesUnread)")
                                    .font(.system(size: 8, weight: .bold))
                                    .foregroundColor(.white)
                                    .padding(3)
                                    .background(Color.red)
                                    .clipShape(Capsule())
                                    .offset(x: 11, y: -9)
                            }
                        }
                    }
                    .accessibilityLabel("Messages, \(messagesUnread) unread")

                    Button {
                        showingNotifications = true
                    } label: {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: "bell")

                            if notifications.unreadCount > 0 {
                                Circle()
                                    .fill(Color.red)
                                    .frame(width: 8, height: 8)
                                    .offset(x: 4, y: -4)
                            }
                        }
                    }
                    .accessibilityLabel(YHUNativeCopy.text("ui.static.notifications", language: commonActionLanguage, fallback: "Notifications"))

                    Menu {
                        if horizontalSizeClass != .regular {
                            Button(YHUNativeCopy.text("ui.static.business chats", language: commonActionLanguage, fallback: "Business Chats")) {
                                Task { await openBusinessChats() }
                            }
                        }

                        Button(YHUNativeCopy.text("ui.static.search members", language: yhuAccountScreenLanguage, fallback: "Search Members")) {
                            showingSearch = true
                        }

                        Button(YHUNativeCopy.text("ui.static.academy squad", language: yhuAccountScreenLanguage, fallback: "Academy Squad")) {
                            showingSquad = true
                        }

                        Button(YHUNativeCopy.text("ui.static.support", language: yhuAccountScreenLanguage, fallback: "Support")) {
                            showingSupport = true
                        }

                        if horizontalSizeClass != .regular {
                            Button(YHUNativeCopy.text("ui.static.my account", language: commonActionLanguage, fallback: "My Account")) {
                                accountOpen = true
                            }

                            Button(YHUNativeCopy.text("ui.static.refresh dashboard", language: yhuAccountScreenLanguage, fallback: "Refresh Dashboard")) {
                                Task { await reload() }
                            }
                            .disabled(loading)
                        }

                        Button {
                            activeUtility = .wallet
                        } label: {
                            Label(YHUNativeCopy.text("ui.static.wallet", language: commonActionLanguage, fallback: "Wallet"), systemImage: "creditcard")
                        }

                        Button {
                            activeUtility = .referrals
                        } label: {
                            Label(YHUNativeCopy.text("ui.static.referrals", language: commonActionLanguage, fallback: "Referrals"), systemImage: "person.2")
                        }

                        Button {
                            activeUtility = .resources
                        } label: {
                            Label(YHUNativeCopy.text("ui.static.resources", language: yhuAccountScreenLanguage, fallback: "Resources"), systemImage: "link")
                        }

                        Button {
                            activeUtility = .contacts
                        } label: {
                            Label(YHUNativeCopy.text("ui.static.my contacts", language: yhuAccountScreenLanguage, fallback: "My Contacts"), systemImage: "person.crop.rectangle.stack")
                        }
                    } label: {
                        Image(systemName: "square.grid.2x2.fill")
                    }

                    if horizontalSizeClass == .regular {
                        Button {
                            Task { await reload() }
                        } label: {
                            Image(systemName: "arrow.clockwise")
                        }
                        .disabled(loading)
                    }

                    if horizontalSizeClass == .regular {
                        Button {
                            accountOpen = true
                        } label: {
                            Image(systemName: "person.crop.circle.fill")
                        }
                        .accessibilityLabel(YHUNativeCopy.text("ui.static.my account", language: commonActionLanguage, fallback: "My Account"))
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            notifications.start(
                user: user.id ?? user.uid ?? ""
            )
            await reload()
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                notifications.start(
                    user: user.id ?? user.uid ?? ""
                )

                if !loading {
                    Task { await reload() }
                }
            } else {
                notifications.stop()
            }
        }
        .task {
            while !Task.isCancelled {
                if scenePhase == .active {
                    await refreshMessageUnread()
                }

                do {
                    try await Task.sleep(
                        nanoseconds: 20_000_000_000
                    )
                } catch {
                    break
                }
            }
        }
        .onChange(of: showingMessages) { opened in
            if !opened {
                Task { await refreshMessageUnread() }
            }
        }
        .onDisappear {
            notifications.stop()
        }
        .sheet(item: $selectedDivision, onDismiss: {
            membershipDestination = nil
        }) { division in
            divisionSheet(division.id)
        }
        .sheet(isPresented: $accountOpen, onDismiss: {
            if profileAfterAccount {
                profileAfterAccount = false
                showingProfile = true
            }
        }) {
            accountSheet
        }
        .fullScreenCover(isPresented: $showingProfile, onDismiss: {
            Task { await reload() }
        }) {
            NavigationView {
                YHUProfileView(onClose: { showingProfile = false })
            }
            .navigationViewStyle(.stack)
        }
        .fullScreenCover(item: $notificationPlazaDestination) { destination in
            YHUPlazaAlertWorkspaceView(destination: destination)
        }
        .fullScreenCover(isPresented: $showingBusinessChats, onDismiss: {
            notificationBusinessID = ""
        }) {
            YHUBusinessChatsView(
                currentUserId: user.id ?? user.uid ?? "",
                initialConversationID: notificationBusinessID
            )
        }
        .alert(YHUNativeCopy.text("ui.static.business chats", language: commonActionLanguage, fallback: "Business Chats"), isPresented: $businessAccessAlert) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(businessAccessMessage)
        }
        .fullScreenCover(isPresented: $showingMessages, onDismiss: {
            notificationRoomID = ""
            Task { await refreshMessageUnread() }
        }) {
            YHUMessagesView(
                currentUserId: user.id ?? user.uid ?? "",
                initialRoomId: notificationRoomID,
                scope: messageScope
            )
        }
        .sheet(
            isPresented: $showingNotifications,
            onDismiss: openNotificationDestination
        ) {
            YHUNotificationsView(
                center: notifications,
                currentUserId: user.id ?? user.uid ?? "",
                onTargetOpen: { target, targetID in
                    pendingNotification =
                        YHUDashNotificationDestination(
                            target: target,
                            id: targetID
                        )

                    showingNotifications = false
                }
            )
        }
        .fullScreenCover(isPresented: $showingSearch) {
            YHUUniverseSearchView(
                currentUserId: user.id ?? user.uid ?? ""
            )
        }
        .sheet(isPresented: $showingSupport) {
            YHUDashboardSupportView()
        }
        .sheet(
            isPresented: $showingSquad,
            onDismiss: {
                notificationSquadMissionID = ""
            }
        ) {
            YHUDashboardSquadView(
                approved: access["academy"]?.approved == true,
                initialMissionID: notificationSquadMissionID
            ) {
                Task {
                    await reload()
                }
            }
        }
        .sheet(item: $activityVisual) { visual in
            NavigationView {
                ZStack {
                    YHUTheme.background.ignoresSafeArea()

                    AsyncImage(
                        url: URL(
                            string: visual.id,
                            relativeTo: YHUAPI.baseURL
                        )
                    ) { image in
                        image
                            .resizable()
                            .scaledToFit()
                    } placeholder: {
                        ProgressView()
                            .tint(YHUTheme.accent)
                    }
                    .padding(12)
                }
                .navigationTitle(visual.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(
                        placement: .navigationBarTrailing
                    ) {
                        Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                            activityVisual = nil
                        }
                    }
                }
            }
            .navigationViewStyle(.stack)
        }
        .fullScreenCover(item: $activeUtility, onDismiss: {
            notificationPayoutID = nil
        }) { destination in
            switch destination {
            case .wallet:
                YHUWalletView(payoutID: notificationPayoutID)
            case .referrals:
                YHUReferralsView()
            case .resources:
                YHUResourcesView()
            case .contacts:
                YHUContactsView()
            }
        }
    }

    private func openNotificationDestination() {
        guard let jump = pendingNotification else {
            return
        }

        pendingNotification = nil

        if let kind = YHUPlazaAlertKind.resolve(jump.target) {
            let recordID = jump.id.trimmingCharacters(in: .whitespacesAndNewlines)
            if kind == .conversation {
                Task { await openBusinessChats(conversationID: recordID) }
            } else {
                Task { await openPlazaAlert(kind, recordID: recordID) }
            }
            return
        }

        switch jump.target {
        case "payout":
            notificationPayoutID = YHUWalletData.validPayoutID(jump.id)
            activeUtility = .wallet

        case "wallet":
            notificationPayoutID = nil
            activeUtility = .wallet

        case "account", "settings":
            accountOpen = true

        case "universal-inbox":
            openMessages(scope: .universal, roomID: jump.id)

        case "messages":
            openMessages(scope: .academy, roomID: jump.id)

        case "business-chats":
            Task { await openBusinessChats(conversationID: jump.id) }

        case "squad":
            notificationSquadMissionID = jump.id
            showingSquad = true

        case "referrals":
            activeUtility = .referrals

        case "resources":
            activeUtility = .resources

        case "contacts":
            activeUtility = .contacts

        case "support":
            showingSupport = true

        case "academy", "plazas", "federation":
            Task {
                await openDivision(jump.target)
            }

        default:
            break
        }
    }

    // YHU_NATIVE_DASHBOARD_NAV_20261120
    private var nativeBottomNavigation: some View {
        HStack(spacing: 2) {
            navigationAction("Home", "house.fill") {
                selectedDivision = nil
                Task { await reload() }
            }
            navigationAction("Academy", "star.circle.fill") {
                Task { await openDivision("academy") }
            }
            navigationAction("Plazas", "globe") {
                Task { await openDivision("plazas") }
            }
            navigationAction("Federation", "hexagon.fill") {
                Task { await openDivision("federation") }
            }
        }
        .frame(maxWidth: horizontalSizeClass == .regular ? 720 : .infinity)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 8)
        .padding(.vertical, 10)
        .background(YHUDash.panel.ignoresSafeArea(edges: .bottom))
        .overlay(alignment: .top) {
            Rectangle()
                .fill(YHUDash.line)
                .frame(height: 1)
        }
    }

    private func navigationAction(
        _ label: String,
        _ icon: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 5) {
                Image(systemName: icon)
                    .font(.system(size: 18, weight: .semibold))
                Text(label)
                    .font(.system(size: 10, weight: .semibold))
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .foregroundColor(YHUTheme.accent)
            .frame(maxWidth: .infinity, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }

    private func openMessages(scope: YHUMessageScope, roomID: String = "") {
        messageScope = scope
        notificationRoomID = roomID
        showingMessages = true
    }

    // YHU_P2_DASHBOARD_ENTRY_PLAIN_20261120
    @MainActor
    private func refreshMessageUnread() async {
        do {
            let scope = YHUMessageScope.universal
            let result = try await YHUAPI.requestObject(scope.roomsPath)
            guard scope.acceptsList(result),
                  let rooms = result["rooms"] as? [[String: Any]] else { return }

            messagesUnread = rooms.filter { scope.acceptsRoom($0) }.reduce(0) { total, room in
                let count =
                    (room["unread_count"] as? NSNumber)?.intValue
                    ?? (room["unreadCount"] as? NSNumber)?.intValue
                    ?? 0

                return total + max(0, count)
            }
        } catch {
            // Badge failure must not block Dashboard.
        }
    }

    // YHU_P3_BUSINESS_CHATS_DASHBOARD_20261120
    // YHU_DASHBOARD_P5_WALLET_ENTRY_20261120
    private var walletLauncher: some View {
        HStack(spacing: 10) {
            Button {
                activeUtility = .wallet
            } label: {
                Label(
                    YHUNativeCopy.text("ui.static.universal wallet", language: yhuAccountScreenLanguage, fallback: "Universal Wallet"),
                    systemImage: "creditcard.fill"
                )
                .font(YHUFont.text(.subheadline).bold())
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)

            Button {
                activeUtility = .referrals
            } label: {
                Label(
                    YHUNativeCopy.text("ui.static.referrals", language: commonActionLanguage, fallback: "Referrals"),
                    systemImage: "person.2.fill"
                )
                .font(YHUFont.text(.subheadline).bold())
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
        }
        .tint(YHUTheme.accent)
    }

    private var businessChatsLauncher: some View {
        Button {
            Task { await openBusinessChats() }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "bubble.left.and.bubble.right.fill")
                    .font(YHUFont.title(.title3))
                    .foregroundColor(YHUTheme.accent)

                VStack(alignment: .leading, spacing: 4) {
                    YHUStaticText("Business Chats", key: "business chats")
                        .font(YHUFont.text(.headline))
                        .foregroundColor(YHUTheme.text)

                    Text(
                        access["plazas"]?.approved == true
                            ? "Find approved members and manage business conversations"
                            : "Unlocks after Plazas approval"
                    )
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.muted)
                }

                Spacer(minLength: 4)

                if checkingBusinessChats {
                    ProgressView()
                        .tint(YHUTheme.accent)
                } else {
                    Image(systemName: "chevron.right")
                        .foregroundColor(YHUTheme.accent)
                }
            }
            .dashPanel()
        }
        .buttonStyle(.plain)
        .disabled(checkingBusinessChats)
        .accessibilityHint(
            "Verify membership to open Business Chats"
        )
    }

    @MainActor
    private func openBusinessChats(conversationID: String = "") async {
        guard !checkingBusinessChats else { return }

        checkingBusinessChats = true
        defer { checkingBusinessChats = false }

        do {
            let data = try await YHUAPI.requestObject(
                "/api/plaza/application-status"
            )

            if data["canEnterPlaza"] as? Bool == true {
                notificationBusinessID = conversationID
                showingBusinessChats = true
            } else {
                businessAccessMessage =
                    "Business Chats unlock after Plazas membership approval."
                businessAccessAlert = true
            }

        } catch {
            businessAccessMessage =
                "Unable to verify Plazas access: "
                + error.localizedDescription

            businessAccessAlert = true
        }
    }

    @MainActor
    private func openPlazaAlert(_ kind: YHUPlazaAlertKind, recordID: String) async {
        guard openingDivision == nil, let token = try? YHUKeychain.read(), !token.isEmpty else { return }
        openingDivision = "plazas"
        defer { openingDivision = nil }
        let verified = await check("plazas")
        guard !Task.isCancelled, (try? YHUKeychain.read()) == token else { return }
        access["plazas"] = verified
        if verified.approved {
            notificationPlazaDestination = YHUPlazaAlertDestination(kind: kind, recordID: recordID)
        } else {
            selectedDivision = YHUDashDivision(id: "plazas")
        }
    }

    private var displayName: String {
        let name = YHUDash.text(
            profile,
            "display_name",
            "displayName",
            "fullName",
            "full_name",
            "name"
        )

        if !name.isEmpty { return name }

        return user.fullName
            ?? user.username
            ?? "YH Member"
    }

    @ViewBuilder
    private var sessionNotice: some View {
        if session.refreshError != nil {
            VStack(alignment: .leading, spacing: 8) {
                Label(YHUNativeCopy.text("ui.static.account check unavailable. you're still signed in.", language: yhuAccountScreenLanguage, fallback: "Account check unavailable. You're still signed in."), systemImage: "wifi.exclamationmark")
                    .font(YHUFont.text(.subheadline))
                    .foregroundColor(YHUTheme.warning)

                Button(YHUNativeCopy.text("ui.static.try again", language: commonActionLanguage, fallback: "Try Again")) {
                    Task { await refreshDashboard() }
                }
                .buttonStyle(.bordered)
                .disabled(loading)
            }
            .dashPanel()
        }
    }

    @MainActor
    private func refreshDashboard() async {
        await session.revalidateIfNeeded()
        if case .signedIn = session.state { await reload() }
    }

    @MainActor
    private func reload() async {
        revision += 1
        let currentRevision = revision

        loading = true
        defer { if revision == currentRevision { loading = false } }
        errorText = ""

        async let profileResult =
            try? YHUDash.fetch("/api/universe/profile")

        async let academyResult = check("academy")
        async let plazasResult = check("plazas")
        async let federationResult = check("federation")

        let (member, academy, plazas, federation) =
            await (
                profileResult,
                academyResult,
                plazasResult,
                federationResult
            )

        guard currentRevision == revision else { return }

        if let member {
            profile = YHUDash.object(
                member["profile"] ?? member["user"]
            )
        } else {
            errorText = "Profile could not be refreshed."
        }

        access = [
            "academy": academy,
            "plazas": plazas,
            "federation": federation
        ]

        // YHU_PHASE8_SAFE_RETRY_20261121_V2: initialize Business Chat notifications.
        notifications.setBusinessAllowed(plazas.approved)

        if academy.approved {
            async let ranking =
                try? YHUDash.fetch(
                    "/api/academy/leaderboard?period=weekly&limit=5"
                )

            async let team =
                try? YHUDash.fetch("/api/academy/squad")

            async let home =
                try? YHUDash.fetch("/api/academy/home")

            let (rankingResponse, teamResponse, homeResponse) =
                await (ranking, team, home)

            guard currentRevision == revision else { return }

            leaderboard = YHUDash.array(
                rankingResponse?["leaderboard"]
            )
            leaderboardMeta = rankingResponse ?? [:]
            academyHome = homeResponse ?? [:]

            squad = teamResponse ?? [:]
        } else {
            leaderboard = []
            leaderboardMeta = [:]
            academyHome = [:]
            squad = [:]
        }
    }

    private func check(
        _ division: String
    ) async -> YHUDashAccess {
        do {
            let response = try await YHUDash.fetch(
                YHUDash.statusRoute(division)
            )

            let application = YHUDash.object(
                response["application"]
            )

            let reported = YHUDash.text(
                response,
                "applicationStatus"
            )

            let status = (
                reported.isEmpty
                ? YHUDash.text(application, "status")
                : reported
            )
            .lowercased()
            .replacingOccurrences(of: "_", with: " ")
            .replacingOccurrences(of: "-", with: " ")

            let authorityKey =
                division == "academy"
                ? "canEnterAcademy"
                : division == "plazas"
                    ? "canEnterPlaza"
                    : "canEnterFederation"

            let approved = (response[authorityKey] as? Bool)
                ?? (status == "approved")

            let hasApplication =
                response["hasApplication"] as? Bool == true
                || !application.isEmpty

            let pendingStatuses: Set<String> = [
                "new", "pending", "pending review", "under review",
                "review", "screening", "shortlisted", "waitlisted"
            ]

            var result = YHUDashAccess(
                checked: true,
                hasApplication: hasApplication,
                approved: approved,
                pending: hasApplication
                    && !approved
                    && pendingStatuses.contains(status),
                status: status
            )

            if approved {
                do {
                    result.details = try await YHUDash.fetch(
                        YHUDash.scoreRoute(division)
                    )
                } catch {
                    // A failed score request must not change
                    // an already verified membership decision.
                }
            }

            return result
        } catch {
            return YHUDashAccess(
                error: error.localizedDescription
            )
        }
    }

    // YHU_NATIVE_DASHBOARD_PARITY_20261120
    // YHU_DASHBOARD_FOUNDATION_P1_20261120

    private func metric(for division: String) -> (
        score: Int, rank: String, total: Int?, weekly: Int?,
        level: Int?, unit: String, next: String
    ) {
        let item = access[division] ?? YHUDashAccess()
        let raw = item.details

        let profile = YHUDash.object(raw["profile"])
        let kind = division == "plazas" ? "reputation" : "influence"
        let secondary = YHUDash.object(raw[kind])
        let progression = YHUDash.object(raw["progression"])

        let data = division == "academy"
            ? (progression.isEmpty ? raw : progression)
            : (!profile.isEmpty ? profile : secondary.isEmpty ? raw : secondary)

        if division == "academy" {
            if let xp = YHUDash.number(data, "totalXp") {
                let rank = YHUDash.text(data, "rank")
                let nextRank = YHUDash.text(data, "nextRank")

                return (
                    max(0, min(100, YHUDash.number(data, "rankProgress") ?? 0)),
                    rank.isEmpty ? "Initiate" : rank,
                    max(0, xp),
                    max(0, YHUDash.number(data, "weeklyXp") ?? 0),
                    max(1, YHUDash.number(data, "level") ?? 1),
                    "XP",
                    nextRank.isEmpty || nextRank == "Max Rank"
                        ? "Maintain Academy Elite status" : "Reach " + nextRank
                )
            }

            let readiness = YHUDash.object(academyHome["plazaReadiness"])
            let breakdown = YHUDash.object(readiness["scoreBreakdown"])

            let fallback = YHUDash.number(readiness, "score")
                ?? YHUDash.number(academyHome, "academyScore")
                ?? YHUDash.number(breakdown, "overallScore", "missionExecutionScore")
                ?? YHUDash.number(readiness, "missionExecutionScore")

            guard let fallback else {
                return (
                    0,
                    item.approved ? "Loading Progress" : "Initiate",
                    nil, nil, nil, "XP",
                    item.approved
                        ? "Syncing verified Academy progression"
                        : "Activate Academy access"
                )
            }

            let score = max(0, min(100, fallback))

            let rank = score >= 90 ? "Master Builder"
                : score >= 75 ? "Elite Builder"
                : score >= 55 ? "Mission Operator"
                : score >= 30 ? "Builder"
                : score >= 10 ? "Apprentice" : "Initiate"

            return (
                score, rank, nil, nil, nil,
                "XP", "Loading persistent Academy XP"
            )
        }

        if division == "plazas" {
            guard let rawTotal = YHUDash.number(
                data, "totalReputation"
            ) else {
                return (
                    0,
                    item.approved ? "Syncing Ledger" : "Awaiting Signal",
                    nil, nil, nil, "Reputation",
                    item.approved
                        ? "Sync canonical Plaza Reputation"
                        : "Activate Plaza access"
                )
            }

            let total = max(0, rawTotal)

            let rank = total >= 100 ? "World Builder"
                : total >= 50 ? "Regional Operator"
                : total >= 20 ? "Connector"
                : total >= 5 ? "Explorer" : "Newcomer"

            let next = total < 5
                ? "Earn your first verified Opportunity approval"
                : total < 20
                    ? "Build toward Connector rank"
                    : total < 50
                        ? "Build toward Regional Operator rank"
                        : total < 100
                            ? "Build toward World Builder rank"
                            : "Expand your verified Plaza impact"

            return (
                min(100, total),
                rank,
                total,
                max(0, YHUDash.number(data, "weeklyReputation") ?? 0),
                nil,
                "Reputation",
                next
            )
        }

        guard let rawTotal = YHUDash.number(
            data, "totalInfluence"
        ) else {
            return (
                0,
                item.approved ? "Syncing Ledger" : "Observer",
                nil, nil, nil, "Influence",
                item.approved
                    ? "Sync canonical Federation Influence"
                    : "Activate Federation access"
            )
        }

        let total = max(0, rawTotal)

        let thresholds: [(Int, Int, String, String)] = [
            (250, 250, "Federation Commander", "Max Rank"),
            (100, 250, "Regional Leader", "Federation Commander"),
            (50, 100, "Council Member", "Regional Leader"),
            (20, 50, "Strategist", "Council Member"),
            (5, 20, "Representative", "Strategist"),
            (0, 5, "Delegate", "Representative")
        ]

        let tier = thresholds.first(where: {
            total >= $0.0
        }) ?? thresholds[5]

        let score = tier.0 == tier.1
            ? 100
            : max(
                0,
                min(
                    100,
                    (total - tier.0) * 100 / (tier.1 - tier.0)
                )
            )

        let next = tier.3 == "Max Rank"
            ? "Expand verified Federation impact"
            : "Reach " + tier.3 + " at "
                + String(tier.1) + " Influence"

        return (
            score,
            tier.2,
            total,
            max(0, YHUDash.number(data, "weeklyInfluence") ?? 0),
            nil,
            "Influence",
            next
        )
    }

    private var operatorReady: Bool {
        YHUDash.divisions.allSatisfy { division in
            guard let item = access[division], item.checked else {
                return false
            }

            return !item.approved
                || metric(for: division).total != nil
                || (
                    division == "academy"
                    && metric(for: division).rank != "Loading Progress"
                )
        }
    }

    private var operatorReadiness: Int {
        let total = YHUDash.divisions.reduce(0) {
            result, division in
            result + metric(for: division).score
        }

        return Int(
            (Double(total) / Double(YHUDash.divisions.count))
                .rounded()
        )
    }

    private var operatorRank: String {
        let value = operatorReadiness

        return value >= 90 ? "Architect"
            : value >= 75 ? "Strategist"
            : value >= 55 ? "Connector"
            : value >= 35 ? "Operator"
            : value >= 15 ? "Builder" : "Initiate"
    }

    private var divisionCards: some View {
        Group {
            if horizontalSizeClass == .regular {
                LazyVGrid(
                    columns: Array(
                        repeating: GridItem(.flexible(), spacing: 12),
                        count: 3
                    ),
                    alignment: .leading,
                    spacing: 12
                ) {
                    ForEach(YHUDash.divisions, id: \.self) { division in
                        divisionCard(division)
                    }
                }
            } else {
                VStack(spacing: 12) {
                    ForEach(YHUDash.divisions, id: \.self) { division in
                        divisionCard(division)
                    }
                }
            }
        }
    }

    @MainActor
    private func openDivision(_ division: String) async {
        guard openingDivision == nil else { return }

        openingDivision = division
        defer { openingDivision = nil }

        access[division] = await check(division)
        selectedDivision = YHUDashDivision(id: division)
    }

    private var operatorPanel: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(YHUNativeCopy.text("ui.static.yhu operator progression", language: yhuAccountScreenLanguage, fallback: "YHU OPERATOR PROGRESSION"))
                .font(YHUFont.text(.caption2).bold())
                .tracking(2)
                .foregroundColor(YHUTheme.accent)

            Text(displayName)
                .font(.system(size: 30, weight: .bold))
                .foregroundColor(YHUTheme.text)

            Text(YHUNativeCopy.text("ui.static.build in academy, expand through the plazas, and earn strategic influence in the federation.", language: yhuAccountScreenLanguage, fallback: "Build in Academy, expand through the Plazas, and earn strategic influence in the Federation."))
                .font(YHUFont.text(.subheadline))
                .foregroundColor(YHUTheme.muted)

            if operatorReady {
                LazyVGrid(
                    columns: horizontalSizeClass == .regular
                        ? [
                            GridItem(.flexible(), spacing: 12),
                            GridItem(.flexible(), spacing: 12)
                          ]
                        : [GridItem(.flexible())],
                    spacing: 12
                ) {
                    VStack(alignment: .leading, spacing: 7) {
                        Label(
                            YHUNativeCopy.text("ui.static.global operator rank", language: yhuAccountScreenLanguage, fallback: "GLOBAL OPERATOR RANK"),
                            systemImage: "shield.lefthalf.filled"
                        )
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(YHUTheme.muted)

                        Text(operatorRank)
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.text)

                        if let level = metric(for: "academy").level {
                            Text("Academy Level \(level)")
                                .font(YHUFont.text(.caption))
                                .foregroundColor(YHUTheme.accent)
                        }
                    }
                    .frame(
                        maxWidth: .infinity,
                        minHeight: 106,
                        alignment: .leading
                    )
                    .padding(16)
                    .background(YHUTheme.text.opacity(0.055))
                    .clipShape(RoundedRectangle(cornerRadius: 14))

                    VStack(alignment: .leading, spacing: 7) {
                        Label(
                            YHUNativeCopy.text("ui.static.current readiness", language: yhuAccountScreenLanguage, fallback: "CURRENT READINESS"),
                            systemImage: "chart.bar.fill"
                        )
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(YHUTheme.muted)

                        Text("\(operatorReadiness)%")
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.accent)

                        ProgressView(
                            value: Double(operatorReadiness),
                            total: 100
                        )
                        .tint(YHUTheme.accent)
                        .animation(
                            reduceMotion
                                ? nil
                                : .easeOut(duration: 0.45),
                            value: operatorReadiness
                        )
                        .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.current readiness", language: yhuAccountScreenLanguage, fallback: "Current readiness")))
                        .accessibilityValue(
                            "\(operatorReadiness) percent"
                        )
                    }
                    .frame(
                        maxWidth: .infinity,
                        minHeight: 106,
                        alignment: .leading
                    )
                    .padding(16)
                    .background(YHUTheme.text.opacity(0.055))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                }
            } else if loading {
                ProgressView("Syncing verified division ledgers...")
                    .tint(YHUTheme.accent)

            } else {
                Text(YHUNativeCopy.text("ui.static.operator rank will appear when the division access checks and available ledgers finish syncing.", language: yhuAccountScreenLanguage, fallback: "Operator rank will appear when the division access checks and available ledgers finish syncing."))
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.muted)
            }

            if !errorText.isEmpty {
                Text(errorText)
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.warning)
            }
        }
        .dashPanel()
    }

    private func divisionCard(_ division: String) -> some View {
        let item = access[division] ?? YHUDashAccess()
        let data = metric(for: division)
        let rejected = ["rejected", "declined", "denied"].contains(item.status)

        let action = item.approved ? "View Membership"
            : rejected ? "Contact Admin"
            : item.pending ? "Pending"
            : item.hasApplication ? "View Status" : "Apply"

        return Button {
            Task { await openDivision(division) }
        } label: {
            VStack(alignment: .leading, spacing: 12) {
                HStack(spacing: 10) {
                    Image(systemName: YHUDash.icon(division))
                        .font(YHUFont.title(.title2))
                        .foregroundColor(YHUTheme.accent)

                    VStack(alignment: .leading, spacing: 2) {
                        Text(division == "plazas" ? "Plazas" : division.capitalized)
                            .font(YHUFont.text(.headline))

                        Text(division == "academy" ? "Solo Progression"
                             : division == "plazas" ? "Open World"
                             : "Strategic Endgame")
                            .font(YHUFont.text(.caption2))
                            .foregroundColor(YHUTheme.muted)
                    }

                    Spacer(minLength: 6)

                    Text(item.approved ? "Active" : item.label)
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(
                            item.approved ? .green : YHUTheme.accent
                        )
                        .lineLimit(1)
                }

                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 2) {
                        YHUStaticText("CURRENT RANK", key: "current rank")
                            .font(.system(size: 10, weight: .bold))
                            .foregroundColor(YHUTheme.muted)

                        Text(data.rank)
                            .font(YHUFont.text(.subheadline).bold())
                            .foregroundColor(YHUTheme.text)
                    }

                    Spacer(minLength: 8)

                    VStack(alignment: .trailing, spacing: 2) {
                        Text(
                            data.total == nil ? "READINESS SIGNAL"
                                : division == "academy" ? "RANK PROGRESS"
                                : division == "plazas" ? "TOTAL REPUTATION"
                                : "TOTAL INFLUENCE"
                        )
                        .font(.system(size: 10, weight: .bold))
                        .foregroundColor(YHUTheme.muted)

                        Text(
                            data.total != nil && division != "academy"
                                ? "\(data.total ?? 0) pts"
                                : "\(data.score)/100"
                        )
                        .font(YHUFont.text(.subheadline).bold())
                        .foregroundColor(YHUTheme.accent)
                    }
                }

                ProgressView(
                    value: Double(data.score),
                    total: 100
                )
                .tint(YHUTheme.accent)
                .accessibilityLabel("\(division.capitalized) progress")
                .accessibilityValue("\(data.score) of 100")

                if item.approved && data.total != nil {
                    if division == "academy" {
                        HStack(spacing: 8) {
                            Text("Level \(data.level ?? 1)")
                            Spacer(minLength: 4)
                            Text("\(data.total ?? 0) XP")
                            Spacer(minLength: 4)
                            Text("\(data.weekly ?? 0) this week")
                        }
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(YHUTheme.muted)

                        academyPreview(item.details)
                    } else {
                        Text("\(data.weekly ?? 0) this week")
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)
                    }
                } else if !item.error.isEmpty {
                    Text(item.error)
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.warning)
                } else if rejected {
                    Text(
                        YHUNativeCopy.text("ui.static.application was not approved. contact support for assistance.", language: yhuAccountScreenLanguage, fallback: "Application was not approved. Contact support for assistance.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                } else if item.pending {
                    Text(
                        "Application under review: \(item.status.capitalized)"
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                }

                VStack(alignment: .leading, spacing: 4) {
                    YHUStaticText("NEXT OBJECTIVE", key: "next objective")
                        .font(YHUFont.text(.caption2).bold())
                        .foregroundColor(YHUTheme.muted)

                    Text(data.next)
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.text)
                }

                HStack {
                    if openingDivision == division {
                        ProgressView()
                            .tint(YHUTheme.accent)
                    }

                    Text(
                        openingDivision == division
                            ? "Checking..." : action
                    )

                    Spacer()

                    Image(systemName: "chevron.right")
                }
                .font(YHUFont.text(.caption).bold())
                .foregroundColor(YHUTheme.accent)
            }
            .foregroundColor(YHUTheme.text)
            .dashPanel()
        }
        .buttonStyle(.plain)
        .disabled(openingDivision != nil)
        .accessibilityHint(
            "Checks membership and opens its status or application"
        )
    }

    private func academyPreview(
        _ response: [String: Any]
    ) -> some View {
        let progression = YHUDash.object(response["progression"])
        let source = progression.isEmpty ? response : progression
        let solo = YHUDash.object(source["soloMode"])
        let campaign = YHUDash.object(solo["campaign"])

        let storedQuestState = YHUDash.object(
            source["questAchievementState"]
        )

        let questState =
            storedQuestState.isEmpty
            && source["quests"] != nil
            && source["achievements"] != nil
                ? source : storedQuestState

        let strongest = YHUDash.text(
            YHUDash.object(solo["strongestGrowthArea"]),
            "label"
        )

        let quests = YHUDash.object(questState["quests"])
        let achievements = YHUDash.object(
            questState["achievements"]
        )

        return VStack(alignment: .leading, spacing: 7) {
            HStack {
                YHUStaticText("SOLO CAMPAIGN", key: "solo campaign")
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(YHUTheme.accent)

                Spacer()

                Text(
                    "\(max(0, min(100, YHUDash.number(campaign, "percentage") ?? 0)))%"
                )
                .font(YHUFont.text(.caption).bold())
            }

            Text(
                YHUDash.text(campaign, "goal").isEmpty
                    ? "Personal Roadmap"
                    : YHUDash.text(campaign, "goal")
            )
            .font(YHUFont.text(.caption).bold())

            HStack(spacing: 10) {
                Text(
                    "\(YHUDash.number(campaign, "completed") ?? 0)/\(YHUDash.number(campaign, "total") ?? 0) Campaign"
                )
                Text(
                    "\(YHUDash.number(solo, "verifiedMissionCount") ?? 0) Verified"
                )
                Text(
                    "\(YHUDash.number(solo, "totalGrowthPoints") ?? 0) Growth"
                )
            }
            .font(.system(size: 10))
            .foregroundColor(YHUTheme.muted)

            Text(
                "Strongest Growth: " +
                (strongest.isEmpty ? "Not established" : strongest)
            )
            .font(YHUFont.text(.caption2))
            .foregroundColor(YHUTheme.muted)

            if !questState.isEmpty {
                YHUStaticText("QUEST LEDGER", key: "quest ledger")
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(YHUTheme.accent)

                HStack(spacing: 10) {
                    Text(
                        "\(YHUDash.number(quests, "completedUnclaimed") ?? 0) Ready"
                    )
                    Text(
                        "\(YHUDash.number(quests, "claimed") ?? 0) Claimed"
                    )
                    Text(
                        "\(YHUDash.number(achievements, "unlockedCount") ?? 0)/\(YHUDash.number(achievements, "totalAvailable") ?? 0) Achievements"
                    )
                }
                .font(.system(size: 10))
                .foregroundColor(YHUTheme.muted)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(YHUTheme.background.opacity(0.45))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private var leaderboardPanel: some View {
        let freshness = YHUDash.text(
            YHUDash.object(leaderboardMeta["freshness"]),
            "status"
        )

        let freshLabel = freshness == "fresh" ? "Fresh"
            : freshness == "mixed_aging" ? "Some aging"
            : freshness == "mixed_stale" ? "Some stale"
            : "Server ranked"

        let playerPosition =
            YHUDash.number(leaderboardMeta, "playerPosition") ?? 0

        return VStack(alignment: .leading, spacing: 12) {
            HStack {
                VStack(alignment: .leading, spacing: 3) {
                    Text(
                        leaderboard.isEmpty
                            ? "DIVISION PROGRESS"
                            : "ACADEMY LEADERBOARD"
                    )
                    .font(YHUFont.text(.caption2).bold())
                    .tracking(1.5)
                    .foregroundColor(YHUTheme.accent)

                    Text(
                        leaderboard.isEmpty
                            ? "Your Current Readiness"
                            : "Weekly Top Members"
                    )
                    .font(YHUFont.text(.headline))
                }

                Spacer()

                Text(
                    leaderboard.isEmpty
                        ? "Live Summary"
                        : (
                            playerPosition > 0
                                ? "You: #\(playerPosition) · "
                                : "Weekly · "
                        ) + freshLabel
                )
                .font(YHUFont.text(.caption2).bold())
                .foregroundColor(YHUTheme.muted)
            }

            if leaderboard.isEmpty {
                ForEach(
                    YHUDash.divisions,
                    id: \.self
                ) { division in
                    let state = access[division] ?? YHUDashAccess()
                    let data = metric(for: division)

                    HStack(spacing: 10) {
                        Image(
                            systemName: YHUDash.icon(division)
                        )
                        .foregroundColor(YHUTheme.accent)

                        VStack(alignment: .leading, spacing: 3) {
                            Text(division.capitalized)
                                .font(YHUFont.text(.subheadline).bold())

                            Text(
                                state.approved ? data.rank : state.label
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer()

                        Text(
                            state.approved && data.total == nil
                                ? "—" : "\(data.score)"
                        )
                        .font(YHUFont.text(.subheadline).bold())
                        .foregroundColor(YHUTheme.accent)
                    }
                }

                Text(
                    loading
                        ? "Loading verified Academy progression and rankings."
                        : "No weekly Academy rankings are currently available."
                )
                .font(YHUFont.text(.caption))
                .foregroundColor(YHUTheme.muted)

            } else {
                ForEach(
                    Array(leaderboard.prefix(5).enumerated()),
                    id: \.offset
                ) { entry in
                    let row = entry.element
                    let name = YHUDash.text(
                        row,
                        "displayName",
                        "display_name",
                        "username"
                    )

                    HStack(alignment: .top, spacing: 10) {
                        Text(
                            "#\(YHUDash.number(row, "position") ?? entry.offset + 1)"
                        )
                        .foregroundColor(YHUTheme.accent)

                        VStack(alignment: .leading, spacing: 3) {
                            Text(
                                name.isEmpty ||
                                [
                                    "academy member",
                                    "yh member",
                                    "hustler",
                                    "member",
                                    "user"
                                ].contains(name.lowercased())
                                    ? "YH Member" : name
                            )
                            .font(YHUFont.text(.subheadline).bold())

                            Text(
                                "\(YHUDash.text(row, "rank").isEmpty ? "Initiate" : YHUDash.text(row, "rank")) · Level \(YHUDash.number(row, "level") ?? 1)\(row["stale"] as? Bool == true ? " · Stale" : "")"
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer()

                        Text(
                            "\(max(0, YHUDash.number(row, "xp") ?? 0)) XP"
                        )
                        .font(YHUFont.text(.caption).bold())
                        .foregroundColor(YHUTheme.accent)
                    }
                }

                Text(
                    YHUNativeCopy.text("ui.static.weekly ranking is based on verified academy mission, check-in, streak, and completion events.", language: yhuAccountScreenLanguage, fallback: "Weekly ranking is based on verified Academy mission, check-in, streak, and completion events.")
                )
                .font(YHUFont.text(.caption))
                .foregroundColor(YHUTheme.muted)
            }
        }
        .foregroundColor(YHUTheme.text)
        .dashPanel()
    }

    private var squadPanel: some View {
        let approved = access["academy"]?.approved == true
        let detail = YHUDash.object(squad["squad"])
        let joined = approved
            && squad["joined"] as? Bool == true
            && !detail.isEmpty

        return Button {
            showingSquad = true
        } label: {
            VStack(alignment: .leading, spacing: 11) {
                HStack {
                    YHUStaticText("SQUAD SYSTEM", key: "squad system")
                        .font(YHUFont.text(.caption2).bold())
                        .tracking(1.5)
                        .foregroundColor(YHUTheme.accent)

                    Spacer()

                    Text(
                        joined
                            ? YHUDash.text(detail, "role").capitalized
                            : approved ? "Live" : "Locked"
                    )
                    .font(YHUFont.text(.caption2))
                    .foregroundColor(YHUTheme.muted)
                }

                Text(
                    joined
                        ? YHUDash.text(detail, "name")
                        : approved
                            ? "No Squad Yet"
                            : "Squad Locked"
                )
                .font(YHUFont.text(.headline))
                .foregroundColor(YHUTheme.text)

                Text(
                    joined
                        ? "\(YHUDash.number(detail, "memberCount") ?? 0) members · \(YHUDash.number(detail, "totalXp") ?? 0) XP"
                        : "Create or join an Academy team for shared missions and rankings."
                )
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

                HStack {
                    Text(
                        joined
                            ? "Open Squad"
                            : approved
                                ? "Create or Join Squad"
                                : "View Access Requirements"
                    )

                    Spacer()

                    Image(systemName: "chevron.right")
                }
                .font(YHUFont.text(.caption).bold())
                .foregroundColor(YHUTheme.accent)
            }
            .dashPanel()
        }
        .buttonStyle(.plain)
    }

    private var universeActivity: some View {
        VStack(alignment: .leading, spacing: 10) {
            YHUStaticText("LIVE UNIVERSE ACTIVITY", key: "live universe activity")
                .font(YHUFont.text(.caption2).bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.accent)

            ScrollViewReader { proxy in
              ScrollView(.horizontal, showsIndicators: false) {
                HStack(spacing: 10) {
                    ForEach(
                        Array(YHUDash.activityImages.enumerated()),
                        id: \.offset
                    ) { item in
                        Button {
                            activityVisual = YHUDashActivity(
                                id: item.element,
                                title: "Academy visual \(item.offset + 1)"
                            )
                        } label: {
                            AsyncImage(
                                url: URL(
                                    string: item.element,
                                    relativeTo: YHUAPI.baseURL
                                )
                            ) { image in
                                image
                                    .resizable()
                                    .scaledToFill()
                            } placeholder: {
                                ProgressView()
                                    .tint(YHUTheme.accent)
                            }
                            .frame(width: horizontalSizeClass == .regular ? 205 : 166, height: 112)
                            .clipped()
                            .clipShape(
                                RoundedRectangle(cornerRadius: 12)
                            )
                        }
                        .buttonStyle(.plain)
                        .id(item.offset)
                        .opacity(
                            reduceMotion || activityEntered ? 1 : 0
                        )
                        .offset(
                            y: reduceMotion || activityEntered ? 0 : 8
                        )
                        .animation(
                            reduceMotion
                                ? nil
                                : .easeOut(duration: 0.4)
                                    .delay(Double(min(item.offset, 5)) * 0.05),
                            value: activityEntered
                        )
                        .accessibilityLabel(
                            "Open Academy visual \(item.offset + 1)"
                        )
                    }
                }
              }
              .onAppear {
                  activityEntered = true
              }
              .task {
                  guard !reduceMotion else { return }

                  while !Task.isCancelled {
                      do {
                          try await Task.sleep(
                              nanoseconds: 6_500_000_000
                          )
                      } catch {
                          break
                      }

                      guard scenePhase == .active else {
                          continue
                      }

                      let next = activityIndex + 1

                      if next >= YHUDash.activityImages.count {
                          activityIndex = 0
                          proxy.scrollTo(0, anchor: .leading)
                      } else {
                          activityIndex = next

                          withAnimation(
                              .easeInOut(duration: 0.65)
                          ) {
                              proxy.scrollTo(
                                  next,
                                  anchor: .leading
                              )
                          }
                      }
                  }
              }
            }
        }
        .dashPanel()
    }

    private func divisionSheet(_ division: String) -> some View {
        let item = access[division] ?? YHUDashAccess()

        let rejected = [
            "rejected",
            "declined",
            "denied"
        ].contains(item.status)

        let canApply =
            item.checked
            && item.error.isEmpty
            && !item.approved
            && (
                !item.hasApplication ||
                (division != "academy" && rejected)
            )

        return NavigationView {
            ScrollView {
                VStack(spacing: 15) {
                    Image(
                        systemName: YHUDash.icon(division)
                    )
                    .font(.system(size: 46))
                    .foregroundColor(YHUTheme.accent)

                    Text(
                        division == "plazas"
                            ? "Plazas" : division.capitalized
                    )
                    .font(YHUFont.title(.title).bold())
                    .foregroundColor(YHUTheme.text)

                    Text(item.label)
                        .font(YHUFont.text(.headline))
                        .foregroundColor(
                            item.approved ? .green : YHUTheme.accent
                        )

                    if !item.status.isEmpty {
                        Text(
                            "Application status: \(item.status.capitalized)"
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)
                    }

                    if !item.error.isEmpty {
                        Text(item.error)
                            .font(YHUFont.text(.footnote))
                            .foregroundColor(YHUTheme.warning)

                    } else if item.approved {
                        Text(
                            YHUNativeCopy.text("ui.static.your membership is approved. open your division to see the available member tools.", language: yhuAccountScreenLanguage, fallback: "Your membership is approved. Open your division to see the available member tools.")
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)
                        .multilineTextAlignment(.center)

                    } else if item.pending {
                        Text(
                            YHUNativeCopy.text("ui.static.your application remains under review. you can refresh to check for a decision.", language: yhuAccountScreenLanguage, fallback: "Your application remains under review. You can refresh to check for a decision.")
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)
                        .multilineTextAlignment(.center)

                    } else if rejected {
                        Text(
                            YHUNativeCopy.text("ui.static.your application was not approved. contact support if you need assistance.", language: yhuAccountScreenLanguage, fallback: "Your application was not approved. Contact support if you need assistance.")
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(YHUTheme.muted)
                        .multilineTextAlignment(.center)

                        NavigationLink(
                            destination: YHUDashboardSupportView()
                        ) {
                            Label(
                                YHUNativeCopy.text("ui.static.contact support", language: yhuAccountScreenLanguage, fallback: "Contact Support"),
                                systemImage: "bubble.left.and.bubble.right"
                            )
                        }
                        .buttonStyle(.bordered)
                    }

                    if item.approved && item.error.isEmpty {
                        Button {
                            membershipDestination = .workspace
                        } label: {
                            Label(YHUNativeCopy.text("ui.static.open workspace", language: yhuAccountScreenLanguage, fallback: "Open Workspace"), systemImage: "arrow.right.circle")
                        }
                        .buttonStyle(YHUWebPrimaryButtonStyle())
                    }

                    if canApply {
                        Button {
                            membershipDestination = .application
                        } label: {
                            Text(
                                "Apply to " +
                                (
                                    division == "plazas"
                                        ? "Plazas" : division.capitalized
                                )
                            )
                        }
                        .buttonStyle(YHUWebPrimaryButtonStyle())
                    }

                    Button {
                        Task { await reload() }
                    } label: {
                        Label(
                            YHUNativeCopy.text("ui.static.refresh membership status", language: yhuAccountScreenLanguage, fallback: "Refresh Membership Status"),
                            systemImage: "arrow.clockwise"
                        )
                    }
                    .buttonStyle(.bordered)
                    .disabled(loading)
                }
                .frame(maxWidth: 520)
                .frame(maxWidth: .infinity)
                .padding(24)
            }
            .background(YHUTheme.background)
            .refreshable { await reload() }
            .navigationTitle("Membership")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        selectedDivision = nil
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .sheet(item: $membershipDestination, onDismiss: {
            Task { await reload() }
        }) { destination in
            switch destination {
            case .application:
                YHUDivisionApplicationView(
                    kind: division == "academy" ? .academy : division == "plazas" ? .plazas : .federation,
                    user: user,
                    onSubmitted: { membershipDestination = nil }
                )
            case .workspace:
                YHUDivisionHomeView(
                    division: division,
                    currentUserId: user.id ?? user.uid ?? ""
                )
            }
        }
    }

    private var accountSheet: some View {
        NavigationView {
            VStack(spacing: 14) {
                Image(systemName: "person.crop.circle.fill")
                    .font(.system(size: 48))
                    .foregroundColor(YHUTheme.accent)

                Text(displayName)
                    .font(YHUFont.title(.title2).bold())

                Text(
                    YHUDash.text(profile, "username")
                )
                .foregroundColor(YHUTheme.muted)

                Text(
                    YHUDash.text(profile, "email")
                )
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

                Button(YHUNativeCopy.text("ui.static.refresh", language: yhuAccountScreenLanguage, fallback: "Refresh")) {
                    Task { await reload() }
                }
                .buttonStyle(.bordered)

                Button {
                    profileAfterAccount = true
                    accountOpen = false
                } label: {
                    Label(YHUNativeCopy.text("ui.static.my profile", language: yhuAccountScreenLanguage, fallback: "My Profile"), systemImage: "person.crop.circle")
                }

                NavigationLink(
                    destination: YHUSettingsView()
                ) {
                    Label(
                        YHUNativeCopy.text("ui.static.account settings", language: commonActionLanguage, fallback: "Account Settings"),
                        systemImage: "gearshape"
                    )
                }

                Button(YHUNativeCopy.text("ui.static.log out", language: yhuAccountScreenLanguage, fallback: "Log Out")) {
                    session.logout()
                }
                .foregroundColor(YHUTheme.error)
            }
            .padding(24)
            .frame(
                maxWidth: .infinity,
                maxHeight: .infinity
            )
            .background(YHUTheme.background)
            .navigationTitle(YHUNativeCopy.text("ui.static.my account", language: commonActionLanguage, fallback: "My Account"))
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        accountOpen = false
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}

private struct YHUDashPanel: ViewModifier {
    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(17)
            .background(YHUDash.panel)
            .overlay(
                RoundedRectangle(cornerRadius: 15)
                    .stroke(YHUDash.line)
            )
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
    }
}

private extension View {
    func dashPanel() -> some View {
        modifier(YHUDashPanel())
    }
}
