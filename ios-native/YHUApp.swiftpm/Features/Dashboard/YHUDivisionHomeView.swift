import SwiftUI

// YHU_NATIVE_DIVISION_ENTRY_20261120
// Backend remains the sole division access authority.

private enum YHUDivisionTool {
    case squad, search, contacts, referrals, profile, businessChats, messages
}

struct YHUDivisionHomeView: View {
    let division: String
    let currentUserId: String
    let onReturnToDashboard: () -> Void

    @State private var checking = false
    @State private var checked = false
    @State private var approved = false
    @State private var status = ""
    @State private var error = ""
    @State private var ledgerError = ""
    @State private var ledger: [String: Any] = [:]
    @State private var home: [String: Any] = [:]

    private var heading: String {
        division == "plazas" ? "Plazas" : division.capitalized
    }

    private var score: [String: Any] {
        let key = division == "academy" ? "progression" : "profile"
        let nested = YHUDash.object(ledger[key])
        return nested.isEmpty ? ledger : nested
    }

    private var total: Int? {
        YHUDash.number(
            score,
            division == "academy" ? "totalXp"
                : division == "plazas" ? "totalReputation"
                : "totalInfluence"
        )
    }

    private var unit: String {
        division == "academy" ? "XP"
            : division == "plazas" ? "Reputation" : "Influence"
    }

    var body: some View {
        ZStack {
            YHUTheme.background.ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 15) {
                    Label(
                        heading,
                        systemImage: YHUDash.icon(division)
                    )
                    .font(.title2.bold())
                    .foregroundColor(YHUTheme.gold)

                    if checking {
                        ProgressView(
                            "Verifying native division access..."
                        )
                        .tint(YHUTheme.cyan)
                    }

                    if !error.isEmpty {
                        Text(error)
                            .foregroundColor(.orange)
                    }

                    if checked && approved {
                        VStack(
                            alignment: .leading,
                            spacing: 12
                        ) {
                            Text("APPROVED MEMBERSHIP")
                                .font(.caption.bold())
                                .foregroundColor(.green)

                            if let total {
                                Text(
                                    "\(max(0, total).formatted()) \(unit)"
                                )
                                .font(
                                    .system(
                                        size: 30,
                                        weight: .bold
                                    )
                                )
                                .foregroundColor(.white)

                                let weeklyKey =
                                    division == "academy"
                                    ? "weeklyXp"
                                    : division == "plazas"
                                        ? "weeklyReputation"
                                        : "weeklyInfluence"

                                if let weekly = YHUDash.number(
                                    score,
                                    weeklyKey
                                ) {
                                    Text(
                                        "\(max(0, weekly).formatted()) this week"
                                    )
                                    .foregroundColor(YHUTheme.muted)
                                }

                                let rank = YHUDash.text(
                                    score,
                                    "rank"
                                )

                                if !rank.isEmpty {
                                    Text("Current rank: \(rank)")
                                        .foregroundColor(YHUTheme.muted)
                                }
                            } else {
                                Text(
                                    ledgerError.isEmpty
                                        ? "Verified ledger data unavailable."
                                        : ledgerError
                                )
                                .foregroundColor(YHUTheme.muted)
                            }

                            if division == "academy",
                               let readiness = YHUDash.number(
                                YHUDash.object(
                                    home["plazaReadiness"]
                                ),
                                "score"
                               ) {
                                Text(
                                    "Plaza readiness: \(max(0, min(100, readiness)))/100"
                                )
                                .foregroundColor(.white)

                                ProgressView(
                                    value: Double(
                                        max(0, min(100, readiness))
                                    ),
                                    total: 100
                                )
                                .tint(YHUTheme.cyan)
                            }
                        }
                        .divisionSurface(featured: true)

                        if !workspaces.isEmpty {
                            VStack(alignment: .leading, spacing: 12) {
                                Text("WORKSPACE")
                                    .font(.caption.bold())
                                    .foregroundColor(YHUTheme.cyan)

                                ForEach(workspaces, id: \.self) { workspace in
                                    NavigationLink {
                                        if workspace == .plazas(.plazaDirectory) {
                                            YHUPlazaDirectoryView(currentUserId: currentUserId)
                                        } else {
                                            YHUDivisionWorkspaceView(workspace: workspace)
                                        }
                                    } label: {
                                        Label(workspace.title, systemImage: workspace.icon)
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                }

                                if division == "plazas" {
                                    NavigationLink(destination: YHUPlazaPatronView()) {
                                        Label("Plaza Patron", systemImage: "person.crop.circle.badge.checkmark")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    NavigationLink(destination: YHUPlazaPatronDeskView()) {
                                        Label("Patron Desk", systemImage: "list.bullet.clipboard")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    action("Business Chats", "bubble.left.and.bubble.right", .businessChats)
                                } else if division == "academy" {
                                    NavigationLink(destination: YHUAcademyLeadMissionsView()) {
                                        Label("Lead & Opportunity Missions", systemImage: "briefcase")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    NavigationLink(destination: YHUAcademyQuestsView()) {
                                        Label("Quests", systemImage: "target")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    NavigationLink(destination: YHUAcademyCoachView()) {
                                        Label("AI Coach", systemImage: "sparkles")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    NavigationLink(destination: YHUAcademyCallsView(video: false)) {
                                        Label("Voice Rooms", systemImage: "mic")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    NavigationLink(destination: YHUAcademyCallsView(video: true)) {
                                        Label("Video Rooms", systemImage: "video")
                                            .font(.caption.bold())
                                            .frame(maxWidth: .infinity, minHeight: 48)
                                    }
                                    .buttonStyle(.bordered)
                                    action("Messages", "bubble.left.and.bubble.right", .messages)
                                }
                            }
                            .divisionSurface(featured: true)
                        }

                        VStack(
                            alignment: .leading,
                            spacing: 12
                        ) {
                            Text("MEMBER TOOLS")
                                .font(.caption.bold())
                                .foregroundColor(YHUTheme.cyan)

                            LazyVGrid(
                                columns: [
                                    GridItem(.flexible()),
                                    GridItem(.flexible())
                                ],
                                spacing: 9
                            ) {
                                if division == "academy" {
                                    action(
                                        "Academy Squad",
                                        "person.3.fill",
                                        .squad
                                    )
                                }

                                action(
                                    "Search Members",
                                    "magnifyingglass",
                                    .search
                                )

                                action(
                                    "My Contacts",
                                    "person.crop.rectangle.stack",
                                    .contacts
                                )

                                action(
                                    "Universe Referrals",
                                    "person.2",
                                    .referrals
                                )

                                action(
                                    "My Profile",
                                    "person.crop.circle",
                                    .profile
                                )
                            }
                        }
                        .divisionSurface(featured: true)

                    } else if checked && error.isEmpty {
                        Text(
                            status.isEmpty
                                ? "Access not active. Check your application in Dashboard."
                                : "Membership status: \(status.capitalized)"
                        )
                        .foregroundColor(YHUTheme.muted)
                        .divisionSurface()
                    }

                    Button {
                        Task { await reload() }
                    } label: {
                        Label(
                            "Refresh Division",
                            systemImage: "arrow.clockwise"
                        )
                        .frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.bordered)
                    .disabled(checking)
                }
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
                .padding(16)
            }
            .refreshable {
                await reload()
            }
        }
        .navigationTitle(heading)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                Button(action: onReturnToDashboard) {
                    Label("Dashboard", systemImage: "house").labelStyle(.titleAndIcon)
                }
            }
        }
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .task {
            await reload()
        }
    }

    @ViewBuilder
    private func memberTool(_ target: YHUDivisionTool) -> some View {
        switch target {
        case .squad:
            YHUDashboardSquadView(approved: approved, showsNavigationShell: false) {
                Task { await reload() }
            }
        case .search:
            YHUUniverseSearchView(currentUserId: currentUserId, showsNavigationShell: false)
        case .contacts:
            YHUContactsView(showsNavigationShell: false)
        case .referrals:
            YHUReferralsView(showsNavigationShell: false)
        case .profile:
            YHUProfileView(protectsNavigationDraft: true)
        case .businessChats:
            YHUBusinessChatsView(currentUserId: currentUserId, showsNavigationShell: false)
        case .messages:
            YHUMessagesView(currentUserId: currentUserId, showsNavigationShell: false)
        }
    }

    private var workspaces: [YHUDivisionWorkspace] {
        switch division {
        case "academy": return YHUAcademyWorkspace.allCases.map(YHUDivisionWorkspace.academy)
        case "plazas": return YHUPlazaWorkspace.allCases.map(YHUDivisionWorkspace.plazas)
        case "federation": return YHUFederationWorkspace.allCases.map(YHUDivisionWorkspace.federation)
        default: return []
        }
    }

    private func action(
        _ title: String,
        _ icon: String,
        _ destination: YHUDivisionTool
    ) -> some View {
        NavigationLink {
            memberTool(destination)
        } label: {
            Label(title, systemImage: icon)
                .font(.caption.bold())
                .frame(
                    maxWidth: .infinity,
                    minHeight: 48
                )
        }
        .buttonStyle(.bordered)
    }

    @MainActor
    private func reload() async {
        guard !checking else { return }

        checking = true
        defer { checking = false }

        error = ""
        ledgerError = ""
        ledger = [:]
        home = [:]
        checked = false
        approved = false

        do {
            let result = try await YHUAPI.requestObject(
                YHUDash.statusRoute(division)
            )

            status = YHUDash.text(
                result,
                "applicationStatus"
            )

            checked = true

            let key =
                division == "academy"
                    ? "canEnterAcademy"
                    : division == "plazas"
                        ? "canEnterPlaza"
                        : "canEnterFederation"

            guard result[key] as? Bool == true else {
                return
            }

            approved = true

            do {
                ledger = try await YHUAPI.requestObject(
                    YHUDash.scoreRoute(division)
                )
            } catch {
                ledgerError = error.localizedDescription
            }

            if division == "academy" {
                home = (
                    try? await YHUAPI.requestObject(
                        "/api/academy/home"
                    )
                ) ?? [:]
            }

        } catch {
            checked = true
            self.error = error.localizedDescription
        }
    }
}

private struct YHUDivisionSurface: ViewModifier {
    let featured: Bool

    func body(content: Content) -> some View {
        content
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(16)
            .background(YHUDash.panel)
            .yhuCardLining(cornerRadius: 15, featured: featured, neutral: YHUDash.line)
            .clipShape(
                RoundedRectangle(cornerRadius: 15)
            )
    }
}

private extension View {
    func divisionSurface(featured: Bool = false) -> some View {
        modifier(YHUDivisionSurface(featured: featured))
    }
}

typealias YHUDivisionWorkspaceConfiguration = (
    title: String, icon: String, route: String, keys: [String],
    names: [String], descriptions: [String], metadata: [[String]]
)

private enum YHUDivisionWorkspace: Hashable {
    case academy(YHUAcademyWorkspace)
    case plazas(YHUPlazaWorkspace)
    case federation(YHUFederationWorkspace)

    var title: String { configuration.title }
    var icon: String { configuration.icon }

    var divisionLabel: String {
        switch self {
        case .academy: return "Academy"
        case .plazas: return "Plazas"
        case .federation: return "Federation"
        }
    }

    // Render only fields exposed to members; never show the raw payload.
    var configuration: YHUDivisionWorkspaceConfiguration {
        switch self {
        case .academy(let workspace): return workspace.configuration
        case .plazas(let workspace): return workspace.configuration
        case .federation(let workspace): return workspace.configuration
        }
    }

    private func unexpectedResponse() -> NSError {
        NSError(domain: "YHU", code: 502, userInfo: [
            NSLocalizedDescriptionKey: "The server returned an unexpected response."
        ])
    }

    var composer: YHUDivisionComposerKind? {
        switch self {
        case .academy(.community): return .academyPost
        case .plazas(.feed): return .plazaSignal
        case .plazas(.opportunities): return .plazaOpportunity
        case .plazas(.plazaRequests): return .plazaRequest
        case .plazas(.plazaBridge): return .plazaBridge
        case .federation(.federationConnect): return .connectRequest
        case .federation(.dealRooms): return .dealRoom
        default: return nil
        }
    }

    func rows(from payload: [String: Any]) throws -> [YHUDivisionWorkspaceRow] {
        if self == .federation(.federationCommand) || self == .federation(.federationReferrals) {
            let root = YHUDash.object(payload[self == .federation(.federationCommand) ? "command" : "referrals"])
            let values = self == .federation(.federationCommand) ? YHUDash.object(root["stats"]) : root
            guard !values.isEmpty else { throw unexpectedResponse() }
            let fields: [(String, String)] = self == .federation(.federationCommand)
                ? [("approvedMembers", "Approved members"), ("countriesActive", "Active countries"),
                   ("sectorsLive", "Active sectors"), ("connectOpportunities", "Connect opportunities"),
                   ("myRequests", "My requests"), ("pendingRequests", "Pending requests"),
                   ("completedRequests", "Completed requests")]
                : [("total", "Total referrals"), ("pending", "Pending"),
                   ("shortlisted", "Shortlisted"), ("approved", "Approved")]
            var summary = fields.enumerated().compactMap { entry -> YHUDivisionWorkspaceRow? in
                guard let value = YHUDash.number(values, entry.element.0) else { return nil }
                return YHUDivisionWorkspaceRow(id: entry.offset, title: entry.element.1,
                                              detail: value.formatted(), metadata: "", journal: nil)
            }
            if self == .federation(.federationReferrals), let code = values["referralCode"] as? String, !code.isEmpty {
                summary.insert(YHUDivisionWorkspaceRow(id: -1, title: "Your referral code",
                                                      detail: code, metadata: "", journal: nil), at: 0)
            }
            return summary
        }

        let config = configuration
        guard let records = config.keys.lazy.compactMap({ payload[$0] as? [[String: Any]] }).first else {
            throw unexpectedResponse()
        }

        func firstText(_ record: [String: Any], _ keys: [String]) -> String {
            for key in keys {
                if let value = record[key] as? String {
                    let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
                    if !trimmed.isEmpty { return trimmed }
                }
            }
            return ""
        }

        let dates = ISO8601DateFormatter()
        let fractionalDates = ISO8601DateFormatter()
        fractionalDates.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return records.enumerated().compactMap { index, record in
            let name = firstText(record, config.names)
            let description = firstText(record, config.descriptions)
            var fields = config.metadata.map { firstText(record, $0) }.filter { !$0.isEmpty }

            if self == .plazas(.meetups) {
                let raw = firstText(record, ["scheduledAt", "startsAt", "startAt"])
                if let date = dates.date(from: raw) ?? fractionalDates.date(from: raw) {
                    fields.append(date.formatted(date: .abbreviated, time: .shortened))
                }
            }

            guard !name.isEmpty || !description.isEmpty || !fields.isEmpty else { return nil }
            let fallback = self == .plazas(.feed) ? "Plaza update" : self == .academy(.community) ? "Community post" : "Details"
            return YHUDivisionWorkspaceRow(id: index, title: name.isEmpty ? fallback : name,
                                           detail: description, metadata: fields.joined(separator: " · "),
                                           journal: self == .academy(.roadmap) ? YHUAcademyJournal(record: record) : nil,
                                           meetup: self == .plazas(.meetups) ? YHUMeetupDraft(record: record) : nil,
                    communityPost: self == .academy(.community) ? YHUAcademyCommunityPost(record: record) : nil,
                                           ownedRequest: self == .plazas(.plazaRequests) ? YHUPlazaOwnedRequest(record: record) : nil,
                                           connectTarget: self == .federation(.federationConnect) ? YHUFederationConnectTarget(record: record) : nil,
                                           federationRequest: self == .federation(.federationRequests) ? YHUFederationRequestDetail(record: record) : nil)
        }
    }
}

private enum YHUMeetupSelection: Identifiable {
    case create
    case edit(YHUMeetupDraft)
    var id: String {
        switch self { case .create: return "create"; case .edit(let draft): return "edit:" + draft.id }
    }
    var draft: YHUMeetupDraft? {
        if case .edit(let draft) = self { return draft }
        return nil
    }
}

private struct YHUDivisionWorkspaceRow: Identifiable {
    let id: Int
    let title: String
    let detail: String
    let metadata: String
    let journal: YHUAcademyJournal?
    var meetup: YHUMeetupDraft? = nil
    var communityPost: YHUAcademyCommunityPost? = nil
    var ownedRequest: YHUPlazaOwnedRequest? = nil
    var connectTarget: YHUFederationConnectTarget? = nil
    var federationRequest: YHUFederationRequestDetail? = nil
}

private struct YHUDivisionWorkspaceView: View {
    @State private var journal: YHUAcademyJournal?
    @State private var meetupSelection: YHUMeetupSelection?
    @State private var communityPost: YHUAcademyCommunityPost?
    @State private var ownedRequest: YHUPlazaOwnedRequest?
    @State private var federationRequest: YHUFederationRequestDetail?
    @State private var notice = ""
    @State private var composerSelection: YHUDivisionComposerSelection?
    @State private var hasCreated = false
    @State private var creationNotice = ""
    @State private var checkInSignals: [String: Int]?
    @State private var showingCheckIn = false
    @State private var roadmapSetupToken: String?
    @State private var showingRoadmapSetup = false
    @State private var rows: [YHUDivisionWorkspaceRow] = []
    @State private var loading = true
    @State private var requestInFlight = false
    @State private var error = ""

    let workspace: YHUDivisionWorkspace

    var body: some View {
        ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    Label(workspace.divisionLabel, systemImage: workspace.icon)
                        .font(.caption.bold())
                        .foregroundColor(YHUTheme.gold)
                        .accessibilityAddTraits(.isHeader)
                        .divisionSurface(featured: true)

                    if !creationNotice.isEmpty {
                        Text(creationNotice).foregroundColor(YHUTheme.cyan).divisionSurface()
                    }
                    if !notice.isEmpty {
                        Text(notice).foregroundColor(YHUTheme.muted).divisionSurface()
                    }

                    if loading {
                        if workspace == .academy(.roadmap) {
                            VStack(spacing: 12) {
                                Image("YHULogo", bundle: YHUAssets.bundle)
                                    .resizable()
                                    .scaledToFit()
                                    .frame(width: 44, height: 44)
                                    .accessibilityHidden(true)
                                Text("Loading your Roadmap")
                                    .font(.subheadline.weight(.semibold))
                                YHUIndeterminateLoadingBar()
                                    .frame(width: 140, height: 4)
                                    .accessibilityHidden(true)
                            }
                            .frame(maxWidth: 300)
                            .divisionSurface(featured: true)
                            .frame(maxWidth: .infinity)
                            .accessibilityElement(children: .combine)
                        } else {
                            ProgressView("Loading…")
                                .tint(YHUTheme.gold)
                                .divisionSurface()
                        }
                    } else if !error.isEmpty {
                        VStack(alignment: .leading, spacing: 12) {
                            Text(error)
                                .foregroundColor(.orange)
                            Button("Try Again") { Task { await reload() } }
                                .buttonStyle(.bordered)
                        }
                        .divisionSurface()
                    } else if roadmapSetupToken != nil {
                        VStack(alignment: .leading, spacing: 12) {
                            Text("Build Your First Roadmap").font(.headline)
                            Text("Set your focus, goal, and available time for your first 28 days.")
                                .foregroundColor(YHUTheme.muted)
                            Button("Set Up Roadmap") { showingRoadmapSetup = true }
                                .buttonStyle(YHUGoldPrimaryButtonStyle())
                                .disabled(requestInFlight)
                        }
                        .divisionSurface(featured: true)
                    } else if rows.isEmpty {
                        Text("Nothing to show yet.")
                            .foregroundColor(YHUTheme.muted)
                            .divisionSurface()
                    } else {
                        ForEach(rows) { row in
                            VStack(alignment: .leading, spacing: 8) {
                                Text(row.title).font(.headline)
                                if !row.metadata.isEmpty {
                                    Text(row.metadata)
                                        .font(.subheadline)
                                        .foregroundColor(YHUTheme.cyan)
                                }
                                if !row.detail.isEmpty {
                                    Text(row.detail)
                                        .foregroundColor(YHUTheme.muted)
                                }
                                if let target = row.connectTarget {
                                    Button("Request Introduction") {
                                        composerSelection = YHUDivisionComposerSelection(kind: .connectRequest, target: target)
                                    }
                                    .buttonStyle(.bordered)
                                }
                                if let request = row.federationRequest {
                                    Button("Request Details") { federationRequest = request }.buttonStyle(.bordered)
                                }
                                if let meetup = row.meetup {
                                    Button("Manage Meetup") { meetupSelection = .edit(meetup) }
                                        .buttonStyle(.bordered)
                                }
                                if let request = row.ownedRequest {
                                    Button("Manage Request") { ownedRequest = request }
                                        .buttonStyle(.bordered)
                                }
                                if let post = row.communityPost {
                                    Button("Open Post") { communityPost = post }
                                        .buttonStyle(.bordered)
                                }
                                if let entry = row.journal {
                                    Button("Mission Journal") { journal = entry }
                                        .buttonStyle(.bordered)
                                }
                            }
                            .divisionSurface(featured: true)
                        }
                    }
                }
                .frame(maxWidth: 760)
                .frame(maxWidth: .infinity)
                .padding(16)
            }
            .background(YHUTheme.background.ignoresSafeArea())
            .refreshable { await reload() }
            .navigationTitle(workspace.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarTrailing) {
                    if workspace == .plazas(.meetups) {
                        Button("New Meetup") { meetupSelection = .create }
                            .disabled(loading || !error.isEmpty)
                    } else if let composer = workspace.composer {
                        Button(composer.title) { composerSelection = YHUDivisionComposerSelection(kind: composer, target: nil) }
                            .disabled(loading || !error.isEmpty)
                    } else if workspace == .academy(.roadmap), checkInSignals != nil {
                        Button("Check In") { showingCheckIn = true }
                            .disabled(loading || !error.isEmpty)
                    }
                }
            }
            .task { await reload() }
            .sheet(isPresented: $showingRoadmapSetup, onDismiss: { Task { await reload() } }) {
                if let roadmapSetupToken {
                    YHUAcademyRoadmapIntakeView(expectedToken: roadmapSetupToken) { message in
                        creationNotice = message
                    }
                }
            }
            .sheet(isPresented: $showingCheckIn, onDismiss: {
                if hasCreated {
                    hasCreated = false
                    Task { await reload() }
                }
            }) {
                if let checkInSignals {
                    YHUAcademyCheckInView(missionSignals: checkInSignals) { notice in
                        creationNotice = notice
                        hasCreated = true
                    }
                }
            }
            .sheet(item: $composerSelection, onDismiss: {
                if hasCreated {
                    hasCreated = false
                    Task { await reload() }
                }
            }) { selection in
                YHUDivisionComposer(kind: selection.kind, connectTarget: selection.target) { message in
                    creationNotice = message
                    hasCreated = true
                }
            }
            .sheet(item: $meetupSelection, onDismiss: { Task { await reload() } }) { selection in
                YHUPlazaMeetupEditor(meetup: selection.draft) { message in creationNotice = message }
            }
            .sheet(item: $journal, onDismiss: { Task { await reload() } }) { entry in
                YHUAcademyJournalView(entry: entry)
            }
            .sheet(item: $communityPost, onDismiss: { Task { await reload() } }) { post in
                YHUAcademyCommunityPostView(post: post)
            }
            .sheet(item: $federationRequest, onDismiss: { Task { await reload() } }) { request in
                YHUFederationRequestDetailView(request: request)
            }
            .sheet(item: $ownedRequest, onDismiss: { Task { await reload() } }) { request in
                YHUPlazaOwnedRequestView(request: request) { notice in
                    creationNotice = notice
                }
            }
    }

    @MainActor
    private func reload() async {
        guard !requestInFlight else { return }
        requestInFlight = true
        defer {
            requestInFlight = false
            loading = false
        }

        do {
            roadmapSetupToken = nil
            let isRoadmap = workspace == .academy(.roadmap)
            let token: String?
            if isRoadmap {
                token = try YHUKeychain.read()
            } else {
                token = nil
            }
            if isRoadmap {
                guard let token, !token.isEmpty else { throw URLError(.userAuthenticationRequired) }
                let membership = try await YHUAPI.requestObject("/api/academy/membership-status", expectedToken: token)
                guard !Task.isCancelled else { return }
                var offerFirstSetup = false
                if YHUAcademyRoadmapIntakeView.canStart(membership) {
                    offerFirstSetup = try await YHUAcademyRoadmapIntakeView.isFirstSetup(expectedToken: token)
                }
                if offerFirstSetup {
                    guard !Task.isCancelled else { return }
                    rows = []
                    checkInSignals = nil
                    notice = ""
                    error = ""
                    roadmapSetupToken = token
                    return
                }
            }
            let payload = try await YHUAPI.requestObject(workspace.configuration.route, expectedToken: token)
            guard !Task.isCancelled else { return }
            rows = try workspace.rows(from: payload)
            if workspace == .academy(.roadmap),
               !YHUDash.object(payload["roadmap"]).isEmpty,
               payload["roadmapPending"] as? Bool != true,
               let missions = payload["missions"] as? [[String: Any]] {
                var counts = ["total": missions.count, "completed": 0, "pending": 0, "skipped": 0, "stuck": 0]
                for mission in missions {
                    let status = YHUDash.text(mission, "status").lowercased()
                    counts[["completed", "skipped", "stuck"].contains(status) ? status : "pending", default: 0] += 1
                }
                checkInSignals = counts
            } else {
                checkInSignals = nil
            }
            notice = workspace == .academy(.roadmap) && rows.isEmpty
                ? (payload["message"] as? String ?? "") : (payload["warning"] as? String ?? "")
            error = ""
        } catch {
            guard !Task.isCancelled else { return }
            rows = []
            self.error = error.localizedDescription
        }
    }
}


private struct YHUDivisionComposerSelection: Identifiable {
    let id = UUID()
    let kind: YHUDivisionComposerKind
    let target: YHUFederationConnectTarget?
}

private enum YHUDivisionComposerKind {
    case academyPost, plazaSignal, plazaOpportunity, plazaRequest, plazaBridge, dealRoom, connectRequest

    var title: String {
        switch self {
        case .academyPost: return "New Post"
        case .plazaSignal: return "Post Signal"
        case .plazaOpportunity: return "Post Opportunity"
        case .plazaRequest: return "New Request"
        case .plazaBridge: return "New Bridge Path"
        case .dealRoom: return "Create Deal Room"
        case .connectRequest: return "Request Contact"
        }
    }

    var route: String {
        switch self {
        case .academyPost: return ""
        case .plazaSignal: return "/api/plaza/feed/posts"
        case .plazaOpportunity: return "/api/plaza/opportunities"
        case .plazaRequest: return "/api/plaza/requests"
        case .plazaBridge: return "/api/plaza/bridge"
        case .dealRoom: return "/api/federation/deal-rooms"
        case .connectRequest: return "/api/federation/connect/requests"
        }
    }

    var responseKey: String {
        switch self {
        case .academyPost, .plazaSignal: return "post"
        case .plazaOpportunity: return "opportunity"
        case .plazaRequest, .connectRequest: return "request"
        case .plazaBridge: return "bridge"
        case .dealRoom: return "room"
        }
    }

    var canRetrySafely: Bool { self == .plazaSignal || self == .plazaOpportunity || self == .plazaRequest }
}

private struct YHUDivisionComposer: View {
    @Environment(\.dismiss) private var dismiss
    @State private var title = ""
    @State private var detail = ""
    @State private var category: String
    @State private var region = "Global"
    @State private var currency = "USD"
    @State private var expectedValue = ""
    @State private var opportunity = YHUPlazaOpportunityFields()
    @State private var partner = ""
    @State private var academyNeed = ""
    @State private var busy = false
    @State private var discard = false
    @State private var errorText = ""
    @State private var uncertain = false
    @State private var clientCreateID = UUID().uuidString
    @State private var contactType = ""
    @State private var saveAsDraft = false
    @State private var bridgeFrom = "academy"
    @State private var bridgeTo = "plaza"
    @State private var bridgeNextStep = ""
    @State private var bridgeToken: String?
    @State private var country = ""
    let kind: YHUDivisionComposerKind
    let connectTarget: YHUFederationConnectTarget?
    let onCreated: (String) -> Void

    init(kind: YHUDivisionComposerKind, connectTarget: YHUFederationConnectTarget?, onCreated: @escaping (String) -> Void) {
        self.kind = kind
        self.connectTarget = connectTarget
        self.onCreated = onCreated
        _title = State(initialValue: connectTarget?.role ?? "")
        _contactType = State(initialValue: connectTarget?.type ?? "")
        _country = State(initialValue: connectTarget?.country ?? "")
        _category = State(initialValue: kind == .plazaSignal ? "introduction" : kind == .dealRoom ? "partnership" : kind == .plazaOpportunity ? "Opportunity" : "")
    }

    private var isPlaza: Bool { kind == .plazaSignal }
    private var baseCategory: String { isPlaza ? "introduction" : kind == .dealRoom ? "partnership" : kind == .plazaOpportunity ? "Opportunity" : "" }
    private var cleanTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var cleanDetail: String { detail.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var code: String { currency.trimmingCharacters(in: .whitespacesAndNewlines).uppercased() }
    private var amount: Double? { expectedValue.isEmpty ? 0 : Double(expectedValue) }
    private var dirty: Bool {
        title != (connectTarget?.role ?? "") || !detail.isEmpty || category != baseCategory || region != "Global"
            || currency != "USD" || !expectedValue.isEmpty || opportunity != YHUPlazaOpportunityFields() || !partner.isEmpty || !academyNeed.isEmpty
            || contactType != (connectTarget?.type ?? "") || country != (connectTarget?.country ?? "") || saveAsDraft
            || bridgeFrom != "academy" || bridgeTo != "plaza" || !bridgeNextStep.isEmpty
    }
    private var valid: Bool {
        if kind == .plazaBridge {
            return bridgeToken != nil && bridgeFrom != bridgeTo && !cleanTitle.isEmpty && !cleanDetail.isEmpty
                && cleanTitle.utf16.count <= 160 && cleanDetail.utf16.count <= 1600
                && region.utf16.count <= 120 && bridgeNextStep.utf16.count <= 240
        }
        if kind == .academyPost { return !cleanDetail.isEmpty && cleanDetail.utf16.count <= 2000 }
        if kind == .plazaRequest { return !cleanTitle.isEmpty && (saveAsDraft || !cleanDetail.isEmpty) && cleanTitle.utf16.count <= 120 && cleanDetail.utf16.count <= 1200 }
        if kind == .connectRequest {
            return !cleanTitle.isEmpty && cleanTitle.utf16.count <= 180
                && !contactType.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && contactType.utf16.count <= 120
                && !country.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && country.utf16.count <= 120
                && (12...1200).contains(cleanDetail.utf16.count)
        }
        guard !cleanDetail.isEmpty, cleanTitle.utf16.count <= (isPlaza ? 120 : 140),
              cleanDetail.utf16.count <= (isPlaza ? 1200 : 1600) else { return false }
        if isPlaza { return true }
        if kind == .plazaOpportunity { return !cleanTitle.isEmpty && opportunity.valid(currency: code) }
        guard let amount, amount.isFinite, amount >= 0 else { return false }
        return !cleanTitle.isEmpty && !code.isEmpty && code.utf8.count <= 8
            && code.utf8.allSatisfy { (65...90).contains($0) }
            && partner.utf16.count <= 900 && academyNeed.utf16.count <= 900
    }

    private var bridgeLanes: some View {
        ForEach(["academy", "plaza", "federation"], id: \.self) { lane in
            Text(lane.capitalized).tag(lane)
        }
    }

    private var categories: [String] {
        if kind == .plazaOpportunity { return YHUPlazaOpportunityFields.types }
        return isPlaza ? ["introduction", "question", "win", "resource", "update"]
            : ["partnership", "collaboration", "joint_venture", "operator_hiring", "investment", "service_deal"]
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text(kind.title)) {
                    YHUFormCard {
                        if isPlaza || kind == .dealRoom || kind == .plazaOpportunity {
                            Picker("Type", selection: $category) {
                                ForEach(categories, id: \.self) { item in
                                    Text(item.replacingOccurrences(of: "_", with: " ").capitalized).tag(item)
                                }
                            }
                        }
                        if kind == .connectRequest {
                            if let connectTarget, !connectTarget.title.isEmpty {
                                Text(connectTarget.title).font(.headline)
                            }
                            TextField("Contact role", text: $title)
                            TextField("Contact type", text: $contactType)
                            TextField("Country", text: $country)
                            Text("Explain why you need this contact (at least 12 characters).")
                                .font(.caption)
                        } else if kind != .academyPost {
                            TextField(kind == .plazaRequest ? "Objective" : "Title", text: $title)
                        }
                        if isPlaza || kind == .plazaRequest || kind == .plazaOpportunity || kind == .plazaBridge { TextField("Region", text: $region) }
                        if kind == .plazaBridge {
                            Picker("From", selection: $bridgeFrom) { bridgeLanes }
                            Picker("To", selection: $bridgeTo) { bridgeLanes }
                            TextField("Next step", text: $bridgeNextStep)
                        }
                        if kind == .plazaRequest { Toggle("Save as Draft", isOn: $saveAsDraft) }
                        TextEditor(text: $detail).frame(minHeight: 100).accessibilityLabel("Description")
                    }
                }
                if kind == .plazaOpportunity {
                    YHUPlazaOpportunityForm(fields: $opportunity, currency: $currency, isService: category == "Service Listing" || category == "Service Request")
                }
                if kind == .dealRoom {
                    Section(header: Text("Deal details")) {
                        YHUFormCard {
                            TextField("Currency", text: $currency)
                            TextField("Expected value (optional)", text: $expectedValue).keyboardType(.decimalPad)
                            TextField("Partner needed (optional)", text: $partner)
                            TextField("Academy mission needed (optional)", text: $academyNeed)
                        }
                    }
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(.orange) }
            }
            .disabled(busy || uncertain)
            .navigationTitle(kind.title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if dirty { discard = true } else { dismiss() }
                    }.disabled(busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(busy ? "Sending..." : saveAsDraft ? "Save Draft" : "Submit") { Task { await submit() } }
                        .disabled(!valid || busy || uncertain)
                }
            }
        }
        .navigationViewStyle(.stack)
        .task {
            if kind == .plazaBridge {
                bridgeToken = try? YHUKeychain.read()
                if bridgeToken == nil { errorText = "Sign in again to create a Bridge path." }
            }
        }
        .interactiveDismissDisabled(dirty || busy)
        .confirmationDialog("Discard this draft?", isPresented: $discard, titleVisibility: .visible) {
            Button("Discard Draft", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
    }

    @MainActor
    private func submit() async {
        guard valid, !busy, !uncertain else { return }
        busy = true
        defer { busy = false }
        errorText = ""
        let payload: [String: Any]
        if isPlaza {
            let trimmedRegion = region.trimmingCharacters(in: .whitespacesAndNewlines)
            payload = ["title": cleanTitle, "text": cleanDetail, "type": category,
                       "region": trimmedRegion.isEmpty ? "Global" : trimmedRegion, "clientCreateId": clientCreateID]
        } else if kind == .plazaOpportunity {
            let trimmedRegion = region.trimmingCharacters(in: .whitespacesAndNewlines)
            payload = opportunity.payload(currency: code, isService: category == "Service Listing" || category == "Service Request").merging([
                "title": cleanTitle, "text": cleanDetail, "type": category,
                "region": trimmedRegion.isEmpty ? "Global" : trimmedRegion, "clientCreateId": clientCreateID
            ]) { _, value in value }
        } else if kind == .plazaRequest {
            payload = ["title": cleanTitle, "objective": cleanTitle, "message": cleanDetail, "sourceType": "general",
                       "region": region.trimmingCharacters(in: .whitespacesAndNewlines),
                       "status": saveAsDraft ? "Draft" : "Submitted", "requestIntent": "manual_plaza_request",
                       "requestPriority": "normal", "clientRequestId": clientCreateID]
        } else if kind == .plazaBridge {
            let next = bridgeNextStep.trimmingCharacters(in: .whitespacesAndNewlines)
            let area = region.trimmingCharacters(in: .whitespacesAndNewlines)
            payload = ["title": cleanTitle, "text": cleanDetail, "type": "Bridge Path",
                       "left": bridgeFrom, "right": bridgeTo, "region": area.isEmpty ? "Global" : area,
                       "nextStep": next.isEmpty ? "Review and decide the next structured move." : next,
                       "clientCreateId": clientCreateID]
        } else if kind == .connectRequest {
            payload = ["ownerUid": connectTarget?.ownerID ?? "", "leadId": connectTarget?.leadID ?? "",
                       "city": connectTarget?.city ?? "", "requestedTier": connectTarget?.tier ?? "",
                       "contactRole": cleanTitle, "contactType": contactType.trimmingCharacters(in: .whitespacesAndNewlines),
                       "country": country.trimmingCharacters(in: .whitespacesAndNewlines),
                       "requestReason": cleanDetail, "budgetRange": "not_sure", "urgency": "normal",
                       "preferredIntroType": "admin_brokered"]
        } else if kind == .academyPost {
            payload = [:]
        } else {
            payload = ["title": cleanTitle, "description": cleanDetail, "roomType": category,
                       "currency": code, "expectedValueAmount": amount ?? 0,
                       "partnerNeed": partner, "academyMissionNeed": academyNeed]
        }
        do {
            if kind == .academyPost {
                try await YHUAPI.postToAcademyCommunity(cleanDetail)
                onCreated("Posted to Global Community.")
                dismiss()
                return
            }
            let result = try await YHUAPI.requestObject(kind.route, method: "POST", json: payload, expectedToken: bridgeToken)
            guard result["success"] as? Bool == true,
                  let record = result[kind.responseKey] as? [String: Any], !record.isEmpty else {
                uncertain = !kind.canRetrySafely
                errorText = "Could not confirm submission. Check the list before trying again."
                return
            }
            switch kind {
            case .plazaSignal:
                onCreated(result["published"] as? Bool == true ? "Plaza signal posted." : "Plaza signal submitted for admin review.")
            case .plazaOpportunity:
                onCreated(result["published"] as? Bool == true ? "Plaza opportunity published." : "Plaza opportunity submitted for admin review.")
            case .plazaBridge: onCreated(result["published"] as? Bool == true ? "Bridge path posted." : "Bridge path submitted for review.")
            case .plazaRequest: onCreated(saveAsDraft ? "Plaza draft saved." : "Plaza request submitted.")
            case .dealRoom: onCreated("Deal room created.")
            case .connectRequest: onCreated("Submitted. The status is in Connect Requests.")
            case .academyPost: break
            }
            dismiss()
        } catch {
            let status = (error as NSError).code
            uncertain = !kind.canRetrySafely && ((error as NSError).domain != "YHU" || !(400..<500).contains(status))
            errorText = uncertain ? "Submission could not be confirmed. Cancel and refresh the list before trying again." : error.localizedDescription
        }
    }
}
