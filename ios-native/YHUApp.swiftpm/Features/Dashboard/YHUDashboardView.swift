import SwiftUI

// YHU_UI_SINGLE_PASS_20261121_V2
// Native Dashboard uses the existing YHU backend.
// No direct Firebase/Supabase connection or second database.

enum YHUDash {
    static let panel = YHUTheme.panel

    static let line = YHUTheme.cyan.opacity(0.20)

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
    var workspaceAllowed = false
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

private struct YHUDivisionCardBodyHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0

    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

private struct YHUDashDivision: Identifiable {
    let id: String
    let showMembership: Bool
    let requestID = UUID()
}

// YHU_DASH_CONSOLIDATED_20261121_V1: native notification destinations.
private struct YHUDashNotificationDestination {
    let target: String
    let id: String
}

struct YHUDashboardView: View {
    @EnvironmentObject private var session: YHUSession
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    let user: YHUUser

    @State private var profile: [String: Any] = [:]
    @State private var access: [String: YHUDashAccess] = [:]
    @State private var leaderboard: [[String: Any]] = []
    @State private var squad: [String: Any] = [:]

    @State private var divisionCardBodyHeight: CGFloat = 0
    @State private var selectedDivision: YHUDashDivision?
    @State private var showingDivisionApplication = false
    @State private var accountOpen = false
    @State private var showingProfile = false
    @State private var profileAfterAccount = false
    @State private var divisionEntryAccess: YHUDashAccess?
    @State private var academyHome: [String: Any] = [:]
    @State private var leaderboardMeta: [String: Any] = [:]
    @State private var activityVisual: YHUDashActivity?
    @State private var activityEntered = false
    @State private var activityIndex = 0
    @State private var showingNotifications = false

    @State private var pendingNotification:
        YHUDashNotificationDestination?

    @State private var notificationRoomID = ""
    @State private var notificationBusinessID = ""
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

    private var divisionIsOpen: Binding<Bool> {
        Binding(
            get: { selectedDivision != nil },
            set: { if !$0 { closeDivision() } }
        )
    }

    @ViewBuilder
    private var selectedDivisionScreen: some View {
        if let division = selectedDivision {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                if let verified = divisionEntryAccess {
                    if !division.showMembership && verified.workspaceAllowed && verified.error.isEmpty {
                        YHUDivisionHomeView(
                            division: division.id,
                            currentUserId: user.id ?? user.uid ?? "",
                            verifiedInitialStatus: verified.status,
                            onReturnToDashboard: closeDivision
                        )
                    } else {
                        divisionMembership(division, item: verified)
                    }
                } else {
                    YHULoadingLogo(message: "Checking division access", size: 44)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .navigationTitle(division.id == "plazas" ? "Plazas" : division.id.capitalized)
                        .navigationBarTitleDisplayMode(.inline)
                }
            }
            .task(id: division.requestID) { await verifyDivisionEntry(division) }
        }
    }

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                YHUPullToRefreshScrollView(action: {
                    await refreshDashboard()
                }) {
                    VStack(alignment: .leading, spacing: 16) {
                        sessionNotice
                        operatorPanel

                        Button {
                            showingSearch = true
                        } label: {
                            Label(
                                "Search across YH Universe...",
                                systemImage: "magnifyingglass"
                            )
                            .font(.subheadline.bold())
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(12)
                        }
                        .buttonStyle(.bordered)
                        .tint(YHUTheme.cyan)
                        .frame(maxWidth: horizontalSizeClass == .regular ? 440 : .infinity, alignment: .leading)

                        Text("YOUR DIVISIONS")
                            .font(.caption.bold())
                            .tracking(2)
                            .foregroundColor(YHUTheme.cyan)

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
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    nativeBottomNavigation
                }
            }
            .background(
                NavigationLink(isActive: divisionIsOpen) {
                    selectedDivisionScreen
                } label: {
                    EmptyView()
                }
                .accessibilityHidden(true)
            )
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    let logoSize: CGFloat = horizontalSizeClass == .regular ? 40 : 34
                    HStack(spacing: 8) {
                        Image("YHULogo", bundle: YHUAssets.bundle)
                            .resizable()
                            .scaledToFit()
                            .frame(width: logoSize, height: logoSize)
                            .layoutPriority(1)

                        Text("YH Universe")
                            .font(.subheadline.bold())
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
                        .accessibilityLabel("Business Chats")
                    }

                    Button {
                        showingMessages = true
                    } label: {
                        ZStack(alignment: .topTrailing) {
                            Image(systemName: "bubble.left.and.bubble.right")

                            if messagesUnread > 0 {
                                Text(messagesUnread > 99 ? "99+" : "\(messagesUnread)")
                                    .font(.system(size: 8, weight: .bold))
                                    .foregroundColor(YHUTheme.text)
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
                    .accessibilityLabel("Notifications")

                    Menu {
                        if horizontalSizeClass != .regular {
                            Button("Business Chats") {
                                Task { await openBusinessChats() }
                            }
                        }

                        Button("Search Members") {
                            showingSearch = true
                        }

                        Button("Academy Squad") {
                            showingSquad = true
                        }

                        Button("Support") {
                            showingSupport = true
                        }

                        if horizontalSizeClass != .regular {
                            Button("My Account") {
                                accountOpen = true
                            }
                        }

                        Button {
                            activeUtility = .wallet
                        } label: {
                            Label("Wallet", systemImage: "creditcard")
                        }

                        Button {
                            activeUtility = .referrals
                        } label: {
                            Label("Referrals", systemImage: "person.2")
                        }

                        Button {
                            activeUtility = .resources
                        } label: {
                            Label("Resources", systemImage: "link")
                        }

                        Button {
                            activeUtility = .contacts
                        } label: {
                            Label("My Contacts", systemImage: "person.crop.rectangle.stack")
                        }
                    } label: {
                        Image(systemName: "square.grid.2x2.fill")
                    }

                    if horizontalSizeClass == .regular {
                        Button {
                            accountOpen = true
                        } label: {
                            Image(systemName: "person.crop.circle.fill")
                        }
                        .accessibilityLabel("My Account")
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.cyan)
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
        .fullScreenCover(isPresented: $showingBusinessChats, onDismiss: {
            notificationBusinessID = ""
        }) {
            YHUBusinessChatsView(
                currentUserId: user.id ?? user.uid ?? "",
                initialConversationID: notificationBusinessID
            )
        }
        .alert("Business Chats", isPresented: $businessAccessAlert) {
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
                initialRoomId: notificationRoomID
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
                    ) { phase in
                        switch phase {
                        case .success(let image):
                            image.resizable().scaledToFit()
                        case .empty:
                            YHULoadingLogo(message: "Loading image", size: 24, animated: false)
                        case .failure:
                            Image(systemName: "photo")
                                .foregroundColor(YHUTheme.muted)
                                .accessibilityLabel("Image unavailable")
                        @unknown default:
                            EmptyView()
                        }
                    }
                    .padding(12)
                }
                .navigationTitle(visual.title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(
                        placement: .navigationBarTrailing
                    ) {
                        Button("Done") {
                            activityVisual = nil
                        }
                    }
                }
            }
            .navigationViewStyle(.stack)
        }
        .fullScreenCover(item: $activeUtility) { destination in
            switch destination {
            case .wallet:
                YHUWalletView()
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

        switch jump.target {
        case "wallet":
            activeUtility = .wallet

        case "account", "settings":
            accountOpen = true

        case "messages":
            notificationRoomID = jump.id
            showingMessages = true

        case "business-chats":
            notificationBusinessID = jump.id

            Task {
                await openBusinessChats()
            }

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
            openDivision(jump.target)

        default:
            break
        }
    }

    // YHU_NATIVE_DASHBOARD_NAV_20261120
    private var nativeBottomNavigation: some View {
        HStack(spacing: 2) {
            navigationAction("Home", "house.fill", isCurrent: true) {
                closeDivision()
                Task { await reload() }
            }
            navigationAction("Academy", "star.circle.fill") {
                openDivision("academy")
            }
            navigationAction("Plazas", "globe") {
                openDivision("plazas")
            }
            navigationAction("Federation", "hexagon.fill") {
                openDivision("federation")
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
        isCurrent: Bool = false,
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
            .foregroundColor(isCurrent ? YHUTheme.gold : YHUTheme.muted)
            .frame(maxWidth: .infinity, minHeight: 44)
            .overlay(alignment: .bottom) {
                if isCurrent {
                    Capsule().fill(YHUTheme.gold).frame(width: 18, height: 2)
                        .padding(.bottom, 1)
                        .accessibilityHidden(true)
                }
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityAddTraits(isCurrent ? .isSelected : [])
    }

    // YHU_P2_DASHBOARD_ENTRY_PLAIN_20261120
    @MainActor
    private func refreshMessageUnread() async {
        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms"
            )

            let rooms = (result["rooms"] as? [Any] ?? [])
                .compactMap { $0 as? [String: Any] }

            messagesUnread = rooms.reduce(0) { total, room in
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
                    "Universal Wallet",
                    systemImage: "creditcard.fill"
                )
                .font(.subheadline.bold())
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)

            Button {
                activeUtility = .referrals
            } label: {
                Label(
                    "Referrals",
                    systemImage: "person.2.fill"
                )
                .font(.subheadline.bold())
                .frame(maxWidth: .infinity, minHeight: 44)
            }
            .buttonStyle(.bordered)
        }
        .tint(YHUTheme.cyan)
    }

    private var businessChatsLauncher: some View {
        Button {
            Task { await openBusinessChats() }
        } label: {
            HStack(spacing: 12) {
                Image(systemName: "bubble.left.and.bubble.right.fill")
                    .font(.title3)
                    .foregroundColor(YHUTheme.cyan)

                VStack(alignment: .leading, spacing: 4) {
                    Text("Business Chats")
                        .font(.headline)
                        .foregroundColor(YHUTheme.text)

                    Text(
                        access["plazas"]?.approved == true
                            ? "Find approved members and manage business conversations"
                            : "Unlocks after Plazas approval"
                    )
                    .font(.caption)
                    .foregroundColor(YHUTheme.muted)
                }

                Spacer(minLength: 4)

                if checkingBusinessChats {
                    YHULoadingLogo(message: "Checking Business Chats access", size: 20)
                } else {
                    Image(systemName: "chevron.right")
                        .foregroundColor(YHUTheme.cyan)
                }
            }
            .dashPanel(featured: true)
        }
        .buttonStyle(.plain)
        .disabled(checkingBusinessChats)
        .accessibilityHint(
            "Verify membership to open Business Chats"
        )
    }

    @MainActor
    private func openBusinessChats() async {
        guard !checkingBusinessChats else { return }

        checkingBusinessChats = true
        defer { checkingBusinessChats = false }

        do {
            let data = try await YHUAPI.requestObject(
                "/api/plaza/application-status"
            )

            if data["canEnterPlaza"] as? Bool == true {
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
                Label("Account check unavailable. You're still signed in.", systemImage: "wifi.exclamationmark")
                    .font(.subheadline)
                    .foregroundColor(.orange)

                Button("Try Again") {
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
        _ division: String,
        includeScore: Bool = true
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
                workspaceAllowed: response[authorityKey] as? Bool == true,
                pending: hasApplication
                    && !approved
                    && pendingStatuses.contains(status),
                status: status
            )

            if approved && includeScore {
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
                HStack(alignment: .top, spacing: 12) {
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
        .onPreferenceChange(YHUDivisionCardBodyHeight.self) { height in
            if abs(divisionCardBodyHeight - height) > 0.5 {
                divisionCardBodyHeight = height
            }
        }
    }

    private func openDivision(_ division: String, showMembership: Bool = false) {
        guard selectedDivision == nil else { return }
        divisionEntryAccess = nil
        selectedDivision = YHUDashDivision(id: division, showMembership: showMembership)
    }

    private func closeDivision() {
        selectedDivision = nil
        divisionEntryAccess = nil
    }

    @MainActor
    private func verifyDivisionEntry(_ entry: YHUDashDivision) async {
        var result = await check(entry.id, includeScore: false)
        guard !Task.isCancelled, selectedDivision?.requestID == entry.requestID else { return }

        if result.approved {
            result.details = access[entry.id]?.details ?? [:]
        }
        access[entry.id] = result
        divisionEntryAccess = result
    }

    private var operatorPanel: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("YHU OPERATOR PROGRESSION")
                .font(.caption2.bold())
                .tracking(2)
                .foregroundColor(YHUTheme.cyan)

            Text(displayName)
                .font(.system(size: 30, weight: .bold))
                .foregroundColor(YHUTheme.text)

            Text("Build in Academy, expand through the Plazas, and earn strategic influence in the Federation.")
                .font(.subheadline)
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
                            "GLOBAL OPERATOR RANK",
                            systemImage: "shield.lefthalf.filled"
                        )
                        .font(.caption2.bold())
                        .foregroundColor(YHUTheme.muted)

                        Text(operatorRank)
                            .font(.title2.bold())
                            .foregroundColor(YHUTheme.text)

                        if let level = metric(for: "academy").level {
                            Text("Academy Level \(level)")
                                .font(.caption)
                                .foregroundColor(YHUTheme.cyan)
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
                            "CURRENT READINESS",
                            systemImage: "chart.bar.fill"
                        )
                        .font(.caption2.bold())
                        .foregroundColor(YHUTheme.muted)

                        Text("\(operatorReadiness)%")
                            .font(.title2.bold())
                            .foregroundColor(YHUTheme.cyan)

                        ProgressView(
                            value: Double(operatorReadiness),
                            total: 100
                        )
                        .yhuProgressAppearance()
                        .tint(YHUTheme.cyan)
                        .animation(
                            reduceMotion
                                ? nil
                                : .easeOut(duration: 0.45),
                            value: operatorReadiness
                        )
                        .accessibilityLabel("Current readiness")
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
                YHULoadingLogo(message: "Syncing verified division ledgers...")

            } else {
                Text("Operator rank will appear when the division access checks and available ledgers finish syncing.")
                    .font(.caption)
                    .foregroundColor(YHUTheme.muted)
            }

            if !errorText.isEmpty {
                Text(errorText)
                    .font(.caption)
                    .foregroundColor(.orange)
            }
        }
        .dashPanel(featured: true)
    }

    private func divisionCard(_ division: String) -> some View {
        let item = access[division] ?? YHUDashAccess()
        let data = metric(for: division)
        let rejected = ["rejected", "declined", "denied"].contains(item.status)
        let title = division == "plazas" ? "Plazas" : division.capitalized

        return VStack(alignment: .leading, spacing: 12) {
            Button {
                openDivision(division)
            } label: {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 10) {
                        Image(systemName: YHUDash.icon(division))
                            .font(.title2)
                            .foregroundColor(YHUTheme.cyan)

                        VStack(alignment: .leading, spacing: 2) {
                            Text(division == "plazas" ? "Plazas" : division.capitalized)
                                .font(.headline)

                            Text(division == "academy" ? "Solo Progression"
                                 : division == "plazas" ? "Open World"
                                 : "Strategic Endgame")
                                .font(.caption2)
                                .foregroundColor(YHUTheme.muted)
                        }

                        Spacer(minLength: 6)

                        Text(item.approved ? "Active" : item.label)
                            .font(.caption2.bold())
                            .foregroundColor(
                                item.approved ? .green : YHUTheme.cyan
                            )
                            .lineLimit(1)
                    }

                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 2) {
                            Text("CURRENT RANK")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundColor(YHUTheme.muted)

                            Text(data.rank)
                                .font(.subheadline.bold())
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
                            .font(.subheadline.bold())
                            .foregroundColor(YHUTheme.cyan)
                        }
                    }

                    ProgressView(
                        value: Double(data.score),
                        total: 100
                    )
                    .yhuProgressAppearance()
                    .tint(YHUTheme.cyan)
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
                            .font(.caption2.bold())
                            .foregroundColor(YHUTheme.muted)

                            academyPreview(item.details)
                        } else {
                            Text("\(data.weekly ?? 0) this week")
                                .font(.caption)
                                .foregroundColor(YHUTheme.muted)
                        }
                    } else if !item.error.isEmpty {
                        Text(item.error)
                            .font(.footnote)
                            .foregroundColor(.orange)
                    } else if rejected {
                        Text(
                            "Application was not approved. Contact support for assistance."
                        )
                        .font(.footnote)
                        .foregroundColor(YHUTheme.muted)
                    } else if item.pending {
                        Text(
                            "Application under review: \(item.status.capitalized)"
                        )
                        .font(.footnote)
                        .foregroundColor(YHUTheme.muted)
                    }

                    VStack(alignment: .leading, spacing: 4) {
                        Text("NEXT OBJECTIVE")
                            .font(.caption2.bold())
                            .foregroundColor(YHUTheme.muted)

                        Text(data.next)
                            .font(.footnote)
                            .foregroundColor(YHUTheme.text)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
                .background {
                    GeometryReader { geometry in
                        Color.clear.preference(key: YHUDivisionCardBodyHeight.self, value: geometry.size.height)
                    }
                }
                .frame(minHeight: divisionCardBodyHeight, alignment: .topLeading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Opens the division or shows its membership status")

            Divider().overlay(YHUTheme.goldSeam)

            Button {
                openDivision(division, showMembership: true)
            } label: {
                HStack(spacing: 8) {
                    Text("View Membership")
                    Spacer(minLength: 4)
                    Image(systemName: "chevron.right")
                }
                .font(.caption.bold())
                .foregroundColor(YHUTheme.gold)
                .frame(minHeight: 44)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("View \(title) Membership")
        }
        .foregroundColor(YHUTheme.text)
        .dashPanel(featured: true)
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
                Text("SOLO CAMPAIGN")
                    .font(.caption2.bold())
                    .foregroundColor(YHUTheme.cyan)

                Spacer()

                Text(
                    "\(max(0, min(100, YHUDash.number(campaign, "percentage") ?? 0)))%"
                )
                .font(.caption.bold())
            }

            Text(
                YHUDash.text(campaign, "goal").isEmpty
                    ? "Personal Roadmap"
                    : YHUDash.text(campaign, "goal")
            )
            .font(.caption.bold())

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
            .font(.caption2)
            .foregroundColor(YHUTheme.muted)

            if !questState.isEmpty {
                Text("QUEST LEDGER")
                    .font(.caption2.bold())
                    .foregroundColor(YHUTheme.cyan)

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
                    .font(.caption2.bold())
                    .tracking(1.5)
                    .foregroundColor(YHUTheme.cyan)

                    Text(
                        leaderboard.isEmpty
                            ? "Your Current Readiness"
                            : "Weekly Top Members"
                    )
                    .font(.headline)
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
                .font(.caption2.bold())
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
                        .foregroundColor(YHUTheme.cyan)

                        VStack(alignment: .leading, spacing: 3) {
                            Text(division.capitalized)
                                .font(.subheadline.bold())

                            Text(
                                state.approved ? data.rank : state.label
                            )
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer()

                        Text(
                            state.approved && data.total == nil
                                ? "—" : "\(data.score)"
                        )
                        .font(.subheadline.bold())
                        .foregroundColor(YHUTheme.cyan)
                    }
                }

                Text(
                    loading
                        ? "Loading verified Academy progression and rankings."
                        : "No weekly Academy rankings are currently available."
                )
                .font(.caption)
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
                        .foregroundColor(YHUTheme.cyan)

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
                            .font(.subheadline.bold())

                            Text(
                                "\(YHUDash.text(row, "rank").isEmpty ? "Initiate" : YHUDash.text(row, "rank")) · Level \(YHUDash.number(row, "level") ?? 1)\(row["stale"] as? Bool == true ? " · Stale" : "")"
                            )
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        }

                        Spacer()

                        Text(
                            "\(max(0, YHUDash.number(row, "xp") ?? 0)) XP"
                        )
                        .font(.caption.bold())
                        .foregroundColor(YHUTheme.cyan)
                    }
                }

                Text(
                    "Weekly ranking is based on verified Academy mission, check-in, streak, and completion events."
                )
                .font(.caption)
                .foregroundColor(YHUTheme.muted)
            }
        }
        .foregroundColor(YHUTheme.text)
        .dashPanel(featured: true)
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
                    Text("SQUAD SYSTEM")
                        .font(.caption2.bold())
                        .tracking(1.5)
                        .foregroundColor(YHUTheme.cyan)

                    Spacer()

                    Text(
                        joined
                            ? YHUDash.text(detail, "role").capitalized
                            : approved ? "Live" : "Locked"
                    )
                    .font(.caption2)
                    .foregroundColor(YHUTheme.muted)
                }

                Text(
                    joined
                        ? YHUDash.text(detail, "name")
                        : approved
                            ? "No Squad Yet"
                            : "Squad Locked"
                )
                .font(.headline)
                .foregroundColor(YHUTheme.text)

                Text(
                    joined
                        ? "\(YHUDash.number(detail, "memberCount") ?? 0) members · \(YHUDash.number(detail, "totalXp") ?? 0) XP"
                        : "Create or join an Academy team for shared missions and rankings."
                )
                .font(.footnote)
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
                .font(.caption.bold())
                .foregroundColor(YHUTheme.cyan)
            }
            .dashPanel(featured: true)
        }
        .buttonStyle(.plain)
    }

    private var universeActivity: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("LIVE UNIVERSE ACTIVITY")
                .font(.caption2.bold())
                .tracking(1.5)
                .foregroundColor(YHUTheme.cyan)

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
                            ) { phase in
                                switch phase {
                                case .success(let image):
                                    image.resizable().scaledToFill()
                                case .empty:
                                    YHULoadingLogo(message: "Loading image", size: 24, animated: false)
                                case .failure:
                                    Image(systemName: "photo")
                                        .foregroundColor(YHUTheme.muted)
                                        .accessibilityLabel("Image unavailable")
                                @unknown default:
                                    EmptyView()
                                }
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
        .dashPanel(featured: true)
    }

    private func divisionMembership(_ entry: YHUDashDivision, item: YHUDashAccess) -> some View {
        let division = entry.id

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

        return YHUPullToRefreshScrollView(action: { await verifyDivisionEntry(entry) }) {
            VStack(spacing: 15) {
                Image(
                    systemName: YHUDash.icon(division)
                )
                .font(.system(size: 46))
                .foregroundColor(YHUTheme.cyan)

                Text(
                    division == "plazas"
                        ? "Plazas" : division.capitalized
                )
                .font(.title.bold())
                .foregroundColor(YHUTheme.text)

                Text(item.label)
                    .font(.headline)
                    .foregroundColor(
                        item.approved ? .green : YHUTheme.cyan
                    )

                if !item.status.isEmpty {
                    Text(
                        "Application status: \(item.status.capitalized)"
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)
                }

                if !item.error.isEmpty {
                    Text(item.error)
                        .font(.footnote)
                        .foregroundColor(.orange)

                } else if item.approved {
                    Text(
                        "Your membership is approved. Open your division to see the available member tools."
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                } else if item.pending {
                    Text(
                        "Your application remains under review. You can refresh to check for a decision."
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                } else if rejected {
                    Text(
                        "Your application was not approved. Contact support if you need assistance."
                    )
                    .font(.subheadline)
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                    NavigationLink(
                        destination: YHUDashboardSupportView()
                    ) {
                        Label(
                            "Contact Support",
                            systemImage: "bubble.left.and.bubble.right"
                        )
                    }
                    .buttonStyle(.bordered)
                }

                if item.workspaceAllowed && item.error.isEmpty {
                    NavigationLink {
                        YHUDivisionHomeView(
                            division: division,
                            currentUserId: user.id ?? user.uid ?? "",
                            onReturnToDashboard: closeDivision
                        )
                    } label: {
                        Label("Open Workspace", systemImage: "arrow.right.circle")
                    }
                    .buttonStyle(YHUGoldPrimaryButtonStyle())
                }

                if canApply {
                    Button {
                        showingDivisionApplication = true
                    } label: {
                        Text(
                            "Apply to " +
                            (
                                division == "plazas"
                                    ? "Plazas" : division.capitalized
                            )
                        )
                    }
                    .buttonStyle(YHUGoldPrimaryButtonStyle())
                }
            }
            .frame(maxWidth: 520)
            .frame(maxWidth: .infinity)
            .padding(24)
        }
        .background(YHUTheme.background)
        .navigationTitle("Membership")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showingDivisionApplication, onDismiss: {
            Task { await verifyDivisionEntry(entry) }
        }) {
            YHUDivisionApplicationView(
                kind: division == "academy" ? .academy : division == "plazas" ? .plazas : .federation,
                user: user,
                onSubmitted: { showingDivisionApplication = false }
            )
        }
    }

    private var accountSheet: some View {
        NavigationView {
            YHUPullToRefreshScrollView(action: { if !loading { await reload() } }) {
                VStack(spacing: 14) {
                    Image(systemName: "person.crop.circle.fill")
                        .font(.system(size: 48))
                        .foregroundColor(YHUTheme.cyan)

                    Text(displayName)
                        .font(.title2.bold())

                    Text(
                        YHUDash.text(profile, "username")
                    )
                    .foregroundColor(YHUTheme.muted)

                    Text(
                        YHUDash.text(profile, "email")
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)

                    Button {
                        profileAfterAccount = true
                        accountOpen = false
                    } label: {
                        Label("My Profile", systemImage: "person.crop.circle")
                    }

                    NavigationLink(
                        destination: YHUSettingsView()
                    ) {
                        Label(
                            "Account Settings",
                            systemImage: "gearshape"
                        )
                    }

                    Button("Log Out") {
                        session.logout()
                    }
                    .foregroundColor(.red)
                }
                .padding(24)
                .frame(maxWidth: .infinity)
            }
            .background(YHUTheme.background)
            .navigationTitle("My Account")
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Done") {
                        accountOpen = false
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}

private struct YHUDashPanel: ViewModifier {
    let featured: Bool

    func body(content: Content) -> some View {
        content
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(17)
            .background(YHUDash.panel)
            .yhuCardLining(cornerRadius: 15, featured: featured, neutral: YHUDash.line)
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
    }
}

private extension View {
    func dashPanel(featured: Bool = false) -> some View {
        modifier(YHUDashPanel(featured: featured))
    }
}
