import SwiftUI
import UIKit

private enum YHUSquadValue {
    static func dict(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    static func list(_ value: Any?) -> [[String: Any]] {
        (value as? [Any] ?? []).compactMap {
            $0 as? [String: Any]
        }
    }

    static func text(
        _ item: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let value = item[key] as? String,
               !value.isEmpty {
                return value
            }

            if let value = item[key] as? NSNumber {
                return value.stringValue
            }
        }

        return ""
    }

    static func number(
        _ item: [String: Any],
        _ keys: String...
    ) -> Int {
        for key in keys {
            if let value = item[key] as? NSNumber {
                return value.intValue
            }

            if let value = item[key] as? String,
               let number = Int(value) {
                return number
            }
        }

        return 0
    }

    static func encoded(_ input: String) -> String {
        input.addingPercentEncoding(
            withAllowedCharacters: CharacterSet(
                charactersIn:
                    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
            )
        ) ?? ""
    }

    static func invite(_ input: String) -> String {
        String(
            input.uppercased()
                .filter {
                    $0.isASCII &&
                    ($0.isNumber || $0.isLetter)
                }
                .prefix(10)
        )
    }

    static func time(_ input: String) -> String {
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        guard let date =
            fractional.date(from: input)
            ?? ISO8601DateFormatter().date(from: input)
        else {
            return "Time unavailable"
        }

        return date.formatted(
            date: .abbreviated,
            time: .shortened
        )
    }
}

private enum YHUSquadTab:
    String, CaseIterable, Identifiable {

    case overview
    case missions
    case rankings
    case members
    case activity

    var id: String { rawValue }

    var title: String {
        rawValue.capitalized
    }
}

private struct YHUSquadAction {
    let title: String
    let detail: String
    let button: String
    let endpoint: String
    let method: String
    let payload: [String: Any]?
    let ownerOnly: Bool
    let clearsSquad: Bool
}

private struct YHUSquadMissionEdit: Identifiable {
    let id: String
    let initial: [String: Any]

    init(_ source: [String: Any] = [:]) {
        id = YHUSquadValue.text(source, "id")
        initial = source
    }
}

private struct YHUSquadMissionEditor: View {
    @Environment(\.dismiss)
    private var dismiss

    let mission: YHUSquadMissionEdit
    let onSaved: () -> Void

    @State private var title: String
    @State private var description: String
    @State private var type: String
    @State private var target: String
    @State private var reward: String
    @State private var deadline: String

    @State private var saving = false
    @State private var errorText = ""

    init(
        mission: YHUSquadMissionEdit,
        onSaved: @escaping () -> Void
    ) {
        self.mission = mission
        self.onSaved = onSaved

        _title = State(
            initialValue: YHUSquadValue.text(
                mission.initial, "title"
            )
        )

        _description = State(
            initialValue: YHUSquadValue.text(
                mission.initial, "description"
            )
        )

        let originalType = YHUSquadValue.text(
            mission.initial, "missionType"
        )

        _type = State(
            initialValue: originalType.isEmpty
                ? "academy_missions"
                : originalType
        )

        _target = State(
            initialValue: String(
                max(
                    1,
                    YHUSquadValue.number(
                        mission.initial, "target"
                    )
                )
            )
        )

        _reward = State(
            initialValue: String(
                max(
                    0,
                    YHUSquadValue.number(
                        mission.initial, "rewardXp"
                    )
                )
            )
        )

        _deadline = State(
            initialValue: String(
                YHUSquadValue.text(
                    mission.initial, "deadline"
                ).prefix(16)
            )
        )
    }

    var body: some View {
        NavigationView {
            Form {
                Section("Shared Squad Mission") {
                    TextField(
                        "Mission Title",
                        text: $title
                    )

                    Picker(
                        "Mission Type",
                        selection: $type
                    ) {
                        ForEach(
                            [
                                "academy_missions",
                                "verified_leads",
                                "daily_checkins",
                                "squad_xp",
                                "mission_playbooks",
                                "custom"
                            ],
                            id: \.self
                        ) { option in
                            Text(
                                option.replacingOccurrences(
                                    of: "_",
                                    with: " "
                                ).capitalized
                            )
                            .tag(option)
                        }
                    }

                    TextField(
                        "Target",
                        text: $target
                    )
                    .keyboardType(.numberPad)

                    TextField(
                        "Reward XP",
                        text: $reward
                    )
                    .keyboardType(.numberPad)

                    TextField(
                        "Deadline (YYYY-MM-DDTHH:mm)",
                        text: $deadline
                    )
                    .textInputAutocapitalization(.never)

                    Text("Mission Description")
                        .font(.caption)

                    TextEditor(text: $description)
                        .frame(minHeight: 100)
                }

                if !errorText.isEmpty {
                    Section {
                        Text(errorText)
                            .foregroundColor(.orange)
                    }
                }

                Section {
                    Button(
                        saving
                            ? "Saving..."
                            : mission.id.isEmpty
                                ? "Create Mission"
                                : "Save Changes"
                    ) {
                        Task {
                            await save()
                        }
                    }
                    .disabled(saving)
                }
            }
            .navigationTitle(
                mission.id.isEmpty
                    ? "Create Mission"
                    : "Edit Mission"
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        dismiss()
                    }
                    .disabled(saving)
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
    }

    @MainActor
    private func save() async {
        let cleanTitle = title.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard (3...100).contains(cleanTitle.count) else {
            errorText =
                "Mission title must contain 3–100 characters."
            return
        }

        guard let count = Int(target),
              (1...10000).contains(count),
              let xp = Int(reward),
              (0...500).contains(xp) else {
            errorText =
                "Target must be 1–10000 and Reward XP must be 0–500."
            return
        }

        var isoDeadline = ""

        if !deadline.trimmingCharacters(
            in: .whitespacesAndNewlines
        ).isEmpty {
            let local = DateFormatter()
            local.locale = Locale(identifier: "en_US_POSIX")
            local.dateFormat = "yyyy-MM-dd'T'HH:mm"
            local.isLenient = false

            guard let date = local.date(
                from: deadline
            ) else {
                errorText =
                    "Use a valid deadline in YYYY-MM-DDTHH:mm format."
                return
            }

            isoDeadline =
                ISO8601DateFormatter()
                    .string(from: date)
        }

        saving = true
        errorText = ""

        defer {
            saving = false
        }

        do {
            let endpoint = mission.id.isEmpty
                ? "/api/academy/squad/missions"
                : "/api/academy/squad/missions/"
                    + YHUSquadValue.encoded(mission.id)

            _ = try await YHUAPI.requestObject(
                endpoint,
                method: mission.id.isEmpty
                    ? "POST"
                    : "PATCH",
                json: [
                    "title": cleanTitle,
                    "description": String(
                        description.prefix(500)
                    ),
                    "missionType": type,
                    "target": count,
                    "rewardXp": xp,
                    "deadline": isoDeadline
                ]
            )

            onSaved()
            dismiss()
        } catch {
            errorText = error.localizedDescription
        }
    }
}

struct YHUDashboardSquadView: View {
    @Environment(\.dismiss)
    private var dismiss

    let approved: Bool
    var initialMissionID = "" // YHU_DASH_CONSOLIDATED_20261121_V1
    var showsNavigationShell = true
    let onChanged: () -> Void

    @State private var squadPayload:
        [String: Any] = [:]

    @State private var missionsPayload:
        [String: Any] = [:]

    @State private var rankings:
        [String: [String: Any]] = [:]

    @State private var missionHistory:
        [String: Any] = [:]

    @State private var loading = false
    @State private var loaded = false
    @State private var lastRefreshSucceeded = false
    @State private var working = false

    @State private var errorText = ""
    @State private var mode = ""

    @State private var formName = ""
    @State private var formEmblem = "⚡"
    @State private var formDescription = ""

    @State private var inviteCode = ""
    @State private var preview:
        [String: Any] = [:]

    @State private var activeTab:
        YHUSquadTab = .overview

    @State private var missionFilter = "all"
    @State private var missionEdit:
        YHUSquadMissionEdit?

    @State private var pendingAction:
        YHUSquadAction?

    @State private var confirmAction = false

    private var joined: Bool {
        approved
        && squadPayload["joined"] as? Bool == true
        && !YHUSquadValue.dict(
            squadPayload["squad"]
        ).isEmpty
    }

    private var squad: [String: Any] {
        joined
            ? YHUSquadValue.dict(
                squadPayload["squad"]
              )
            : [:]
    }

    private var owner: Bool {
        let membership = YHUSquadValue.dict(
            squadPayload["membership"]
        )

        let role = YHUSquadValue.text(
            membership, "role"
        )

        let effectiveRole = role.isEmpty
            ? YHUSquadValue.text(squad, "role")
            : role

        return joined
            && effectiveRole.lowercased() == "owner"
    }

    private var canManageMissions: Bool {
        missionsPayload["canManage"] as? Bool == true
    }

    private var missions: [[String: Any]] {
        YHUSquadValue.list(
            missionsPayload["missions"]
        )
    }

    private var screen: some View {
        ScrollView {
            VStack(
                alignment: .leading,
                spacing: 16
            ) {
                HStack {
                    Text("ACADEMY SQUAD SYSTEM")
                        .font(.caption.bold())
                        .tracking(1.5)
                        .foregroundColor(
                            YHUTheme.cyan
                        )

                    Spacer()

                    Button {
                        Task {
                            await refresh()
                        }
                    } label: {
                        Image(
                            systemName: "arrow.clockwise"
                        )
                    }
                    .disabled(loading || working)
                }

                if loading {
                    ProgressView(
                        "Syncing Squad..."
                    )
                    .tint(YHUTheme.cyan)
                }

                if working {
                    ProgressView("Working...")
                        .tint(YHUTheme.cyan)
                }

                if !errorText.isEmpty {
                    Text(errorText)
                        .font(.footnote)
                        .foregroundColor(.orange)
                }

                if !approved {
                    Text(
                        "Academy membership must be approved to use Squad features."
                    )
                    .foregroundColor(
                        YHUTheme.muted
                    )
                } else if !loaded {
                    Text(
                        "Squad access is not yet verified. Use Refresh to retry."
                    )
                    .foregroundColor(
                        YHUTheme.muted
                    )
                } else if joined {
                    joinedWorkspace
                } else {
                    discovery
                }
            }
            .padding(16)
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle("Academy Squad")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if showsNavigationShell {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }
        }
    }

    var body: some View {
        Group {
            if showsNavigationShell {
                NavigationView { screen }
                    .navigationViewStyle(.stack)
            } else {
                screen
            }
        }
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .task {
            await refresh()

            if !initialMissionID.isEmpty {
                activeTab = .missions

                await fetchHistory([
                    "id": initialMissionID
                ])
            }
        }
        .sheet(item: $missionEdit) { draft in
            YHUSquadMissionEditor(
                mission: draft
            ) {
                Task {
                    await refreshMissions()
                    await refresh()
                }
            }
        }
        .confirmationDialog(
            pendingAction?.title
                ?? "Confirm Squad Action",
            isPresented: $confirmAction,
            titleVisibility: .visible
        ) {
            Button(
                pendingAction?.button
                    ?? "Confirm"
            ) {
                Task {
                    await runAction()
                }
            }

            Button(
                "Cancel",
                role: .cancel
            ) {
                pendingAction = nil
            }
        } message: {
            Text(
                pendingAction?.detail ?? ""
            )
        }
    }

    private var discovery: some View {
        VStack(
            alignment: .leading,
            spacing: 13
        ) {
            Text(
                "Create or join a small Academy team for shared missions, operations and rankings."
            )
            .foregroundColor(YHUTheme.muted)

            HStack {
                Button("Create Squad") {
                    mode = "create"
                    errorText = ""
                }
                .buttonStyle(.borderedProminent)

                Button("Search for Squad") {
                    mode = "search"
                    errorText = ""
                }
                .buttonStyle(.bordered)
            }

            if mode == "create" {
                squadCard {
                    VStack(
                        alignment: .leading,
                        spacing: 12
                    ) {
                        Text("CREATE YOUR SQUAD")
                            .font(.headline)

                        TextField(
                            "Squad Name",
                            text: $formName
                        )
                        .textInputAutocapitalization(
                            .words
                        )

                        Picker(
                            "Emblem",
                            selection: $formEmblem
                        ) {
                            ForEach(
                                [
                                    "⚡",
                                    "🚀",
                                    "🛡️",
                                    "🔥",
                                    "🌐",
                                    "⭐"
                                ],
                                id: \.self
                            ) { emblem in
                                Text(emblem)
                                    .tag(emblem)
                            }
                        }

                        Text(
                            "Squad Description"
                        )
                        .font(.caption)

                        TextEditor(
                            text: $formDescription
                        )
                        .frame(minHeight: 90)

                        Button("Create Squad") {
                            Task {
                                await create()
                            }
                        }
                        .buttonStyle(
                            .borderedProminent
                        )
                        .disabled(working)
                    }
                }
            } else if mode == "search"
                || mode == "preview" {

                squadCard {
                    VStack(
                        alignment: .leading,
                        spacing: 12
                    ) {
                        Text("SQUAD DISCOVERY")
                            .font(.headline)

                        TextField(
                            "Invitation Code",
                            text: $inviteCode
                        )
                        .textInputAutocapitalization(
                            .characters
                        )
                        .autocorrectionDisabled()

                        Button("Search Squad") {
                            Task {
                                await search()
                            }
                        }
                        .buttonStyle(.bordered)
                        .disabled(working)

                        if mode == "preview" {
                            Text(
                                YHUSquadValue.text(
                                    preview, "emblem"
                                )
                                + " "
                                + YHUSquadValue.text(
                                    preview, "name"
                                )
                            )
                            .font(.title3.bold())

                            Text(
                                YHUSquadValue.text(
                                    preview, "description"
                                )
                            )

                            HStack {
                                value(
                                    "Members",
                                    "\(YHUSquadValue.number(preview, "memberCount"))/\(max(1, YHUSquadValue.number(preview, "maxMembers")))"
                                )

                                Spacer()

                                value(
                                    "Available Slots",
                                    "\(YHUSquadValue.number(preview, "availableSlots"))"
                                )
                            }

                            value(
                                "Rank",
                                YHUSquadValue.text(
                                    preview, "rank"
                                )
                            )

                            Button("Join This Squad") {
                                Task {
                                    await join()
                                }
                            }
                            .buttonStyle(
                                .borderedProminent
                            )
                            .disabled(
                                working
                                || preview["canJoin"]
                                    as? Bool == false
                            )
                        }
                    }
                }
            }
        }
    }

    private var joinedWorkspace: some View {
        VStack(
            alignment: .leading,
            spacing: 14
        ) {
            HStack(
                alignment: .top,
                spacing: 12
            ) {
                Text(
                    YHUSquadValue.text(
                        squad, "emblem"
                    ).isEmpty
                        ? "⚡"
                        : YHUSquadValue.text(
                            squad, "emblem"
                          )
                )
                .font(.largeTitle)

                VStack(
                    alignment: .leading,
                    spacing: 5
                ) {
                    Text(
                        YHUSquadValue.text(
                            squad, "name"
                        )
                    )
                    .font(.title2.bold())

                    Text(
                        YHUSquadValue.text(
                            squad, "description"
                        )
                    )
                    .font(.footnote)
                    .foregroundColor(
                        YHUTheme.muted
                    )
                }
            }

            Picker(
                "Squad Section",
                selection: $activeTab
            ) {
                ForEach(
                    YHUSquadTab.allCases
                ) { tab in
                    Text(tab.title)
                        .tag(tab)
                }
            }
            .pickerStyle(.menu)
            .onChange(of: activeTab) { tab in
                Task {
                    await loadTab(tab)
                }
            }

            switch activeTab {
            case .overview:
                overview
            case .missions:
                missionsView
            case .rankings:
                rankingsView
            case .members:
                membersView
            case .activity:
                activityView
            }

            Button(
                owner
                    ? "Disband Squad"
                    : "Leave Squad",
                role: .destructive
            ) {
                requestAction(
                    YHUSquadAction(
                        title: owner
                            ? "Disband This Squad?"
                            : "Leave This Squad?",
                        detail: owner
                            ? "All members will be removed. This cannot be reversed."
                            : "You will need a new invitation code to join again.",
                        button: owner
                            ? "Disband Squad"
                            : "Leave Squad",
                        endpoint: owner
                            ? "/api/academy/squad"
                            : "/api/academy/squad/leave",
                        method: owner
                            ? "DELETE"
                            : "POST",
                        payload: nil,
                        ownerOnly: owner,
                        clearsSquad: true
                    )
                )
            }
            .disabled(working)
        }
    }

    private var overview: some View {
        squadCard {
            VStack(
                alignment: .leading,
                spacing: 13
            ) {
                Text("SQUAD OVERVIEW")
                    .font(.caption.bold())
                    .foregroundColor(
                        YHUTheme.cyan
                    )

                let membership =
                    YHUSquadValue.dict(
                        squadPayload["membership"]
                    )

                HStack {
                    value(
                        "Your Role",
                        YHUSquadValue.text(
                            membership, "role"
                        )
                    )

                    Spacer()

                    value(
                        "Members",
                        "\(YHUSquadValue.number(squad, "memberCount"))/\(max(1, YHUSquadValue.number(squad, "maxMembers")))"
                    )

                    Spacer()

                    value(
                        "Level",
                        "\(max(1, YHUSquadValue.number(squad, "level")))"
                    )
                }

                let level = max(
                    1,
                    YHUSquadValue.number(
                        squad, "level"
                    )
                )

                let totalXp =
                    YHUSquadValue.number(
                        squad, "totalXp"
                    )

                let current =
                    max(
                        0,
                        totalXp - (level - 1) * 500
                    )

                let nextXp = max(
                    level * 500,
                    YHUSquadValue.number(
                        squad, "nextLevelXp"
                    )
                )

                let required = max(
                    1,
                    nextXp - (level - 1) * 500
                )

                ProgressView(
                    value: Double(
                        min(required, current)
                    ),
                    total: Double(required)
                )
                .tint(YHUTheme.cyan)

                Text(
                    "\(totalXp) Total XP · \(YHUSquadValue.number(squad, "weeklyXp")) Weekly XP"
                )
                .font(.footnote)

                let weekly =
                    YHUSquadValue.dict(
                        YHUSquadValue.dict(
                            squadPayload["weeklyLeaderboard"]
                        )["currentSquadPosition"]
                    )

                let allTime =
                    YHUSquadValue.dict(
                        YHUSquadValue.dict(
                            squadPayload["allTimeLeaderboard"]
                        )["currentSquadPosition"]
                    )

                HStack {
                    value(
                        "Weekly Rank",
                        YHUSquadValue.number(
                            weekly, "position"
                        ) > 0
                            ? "#\(YHUSquadValue.number(weekly, "position"))"
                            : "Unranked"
                    )

                    Spacer()

                    value(
                        "All-Time Rank",
                        YHUSquadValue.number(
                            allTime, "position"
                        ) > 0
                            ? "#\(YHUSquadValue.number(allTime, "position"))"
                            : "Unranked"
                    )
                }

                let code =
                    YHUSquadValue.text(
                        squad, "inviteCode"
                    )

                Text(
                    "Invite Code: "
                    + (
                        code.isEmpty
                            ? "Unavailable"
                            : code
                    )
                )
                .font(.headline)
                .textSelection(.enabled)

                HStack {
                    Button("Copy Code") {
                        UIPasteboard.general.string =
                            code
                    }
                    .disabled(code.isEmpty)

                    if owner {
                        Button("Regenerate") {
                            requestAction(
                                YHUSquadAction(
                                    title: "Regenerate Invitation Code?",
                                    detail: "The old code will stop working.",
                                    button: "Regenerate",
                                    endpoint:
                                        "/api/academy/squad/invite/regenerate",
                                    method: "POST",
                                    payload: nil,
                                    ownerOnly: true,
                                    clearsSquad: false
                                )
                            )
                        }
                        .disabled(working)
                    }
                }
            }
        }
    }

    private var missionsView: some View {
        squadCard {
            VStack(
                alignment: .leading,
                spacing: 13
            ) {
                HStack {
                    Text("SHARED SQUAD MISSIONS")
                        .font(.caption.bold())
                        .foregroundColor(
                            YHUTheme.cyan
                        )

                    Spacer()

                    Button {
                        Task {
                            await refreshMissions()
                        }
                    } label: {
                        Image(
                            systemName: "arrow.clockwise"
                        )
                    }
                }

                if canManageMissions {
                    Button("Create Mission") {
                        missionEdit =
                            YHUSquadMissionEdit()
                    }
                    .buttonStyle(.borderedProminent)
                }

                Picker(
                    "Mission Status",
                    selection: $missionFilter
                ) {
                    ForEach(
                        [
                            "all",
                            "active",
                            "completed",
                            "cancelled"
                        ],
                        id: \.self
                    ) { status in
                        Text(status.capitalized)
                            .tag(status)
                    }
                }
                .pickerStyle(.segmented)

                let filtered = missions.filter {
                    missionFilter == "all"
                    || (
                        YHUSquadValue.text(
                            $0, "status"
                        ).isEmpty
                            ? "active"
                            : YHUSquadValue.text(
                                $0, "status"
                              )
                    ) == missionFilter
                }

                if filtered.isEmpty {
                    Text("No Squad missions in this category.")
                        .foregroundColor(YHUTheme.muted)
                }

                ForEach(
                    filtered.indices,
                    id: \.self
                ) { index in
                    let mission = filtered[index]

                    VStack(
                        alignment: .leading,
                        spacing: 9
                    ) {
                        Text(
                            YHUSquadValue.text(
                                mission, "title"
                            )
                        )
                        .font(.headline)

                        Text(
                            YHUSquadValue.text(
                                mission, "missionType"
                            )
                            .replacingOccurrences(
                                of: "_",
                                with: " "
                            )
                            .capitalized
                        )
                        .font(.caption)
                        .foregroundColor(
                            YHUTheme.cyan
                        )

                        Text(
                            YHUSquadValue.text(
                                mission, "description"
                            )
                        )
                        .font(.footnote)
                        .foregroundColor(
                            YHUTheme.muted
                        )

                        let progress =
                            YHUSquadValue.number(
                                mission, "progress"
                            )

                        let target = max(
                            1,
                            YHUSquadValue.number(
                                mission, "target"
                            )
                        )

                        Text(
                            "\(progress) / \(target)"
                        )
                        .font(.caption.bold())

                        ProgressView(
                            value: Double(
                                min(progress, target)
                            ),
                            total: Double(target)
                        )
                        .tint(YHUTheme.cyan)

                        Button("View History") {
                            Task {
                                await fetchHistory(
                                    mission
                                )
                            }
                        }
                        .buttonStyle(.bordered)

                        if canManageMissions &&
                           YHUSquadValue.text(
                                mission, "status"
                           ) == "active" {

                            HStack {
                                Button("Edit") {
                                    missionEdit =
                                        YHUSquadMissionEdit(
                                            mission
                                        )
                                }
                                .buttonStyle(.bordered)

                                Button(
                                    "Cancel Mission",
                                    role: .destructive
                                ) {
                                    let id =
                                        YHUSquadValue.text(
                                            mission, "id"
                                        )

                                    guard !id.isEmpty else {
                                        return
                                    }

                                    requestAction(
                                        YHUSquadAction(
                                            title:
                                                "Cancel Squad Mission?",
                                            detail:
                                                "This mission will move to cancelled history.",
                                            button:
                                                "Cancel Mission",
                                            endpoint:
                                                "/api/academy/squad/missions/"
                                                + YHUSquadValue.encoded(
                                                    id
                                                ),
                                            method: "DELETE",
                                            payload: nil,
                                            ownerOnly: false,
                                            clearsSquad: false
                                        )
                                    )
                                }
                                .buttonStyle(.bordered)
                            }
                        }
                    }

                    Divider()
                }

                if !missionHistory.isEmpty {
                    historyPanel
                }
            }
        }
    }

    private var historyPanel: some View {
        VStack(
            alignment: .leading,
            spacing: 12
        ) {
            Divider()

            Text("MISSION CONTRIBUTION HISTORY")
                .font(.caption.bold())
                .foregroundColor(YHUTheme.cyan)

            let mission = YHUSquadValue.dict(
                missionHistory["mission"]
            )

            let entries = YHUSquadValue.list(
                missionHistory["contributions"]
            )

            let contributors = YHUSquadValue.list(
                missionHistory["contributors"]
            )

            Text(
                YHUSquadValue.text(
                    mission, "title"
                )
            )
            .font(.headline)

            HStack {
                value(
                    "Verified Progress",
                    "\(YHUSquadValue.number(mission, "progress"))/\(max(1, YHUSquadValue.number(mission, "target")))"
                )

                Spacer()

                value(
                    "Contributors",
                    "\(contributors.count)"
                )

                Spacer()

                value(
                    "Events",
                    "\(entries.count)"
                )
            }

            Text("MEMBER BREAKDOWN")
                .font(.caption.bold())
                .foregroundColor(YHUTheme.cyan)

            if contributors.isEmpty {
                Text("No member contributions yet.")
                    .foregroundColor(
                        YHUTheme.muted
                    )
            }

            ForEach(
                contributors.indices,
                id: \.self
            ) { index in
                let person = contributors[index]

                HStack {
                    Text("#\(index + 1)")
                        .foregroundColor(
                            YHUTheme.cyan
                        )

                    VStack(
                        alignment: .leading
                    ) {
                        Text(
                            YHUSquadValue.text(
                                person, "displayName"
                            )
                        )

                        Text(
                            YHUSquadValue.text(
                                person, "role"
                            )
                            + " · "
                            + "\(YHUSquadValue.number(person, "events")) events"
                        )
                        .font(.caption)
                        .foregroundColor(
                            YHUTheme.muted
                        )
                    }

                    Spacer()

                    Text(
                        "+\(YHUSquadValue.number(person, "amount"))"
                    )
                }
                .font(.footnote)
            }

            Text("VERIFIED ACTIVITY")
                .font(.caption.bold())
                .foregroundColor(
                    YHUTheme.cyan
                )

            ForEach(
                entries.indices,
                id: \.self
            ) { index in
                let item = entries[index]

                VStack(
                    alignment: .leading,
                    spacing: 5
                ) {
                    Text(
                        YHUSquadValue.text(
                            item,
                            "contributorName"
                        )
                    )
                    .font(.subheadline.bold())

                    Text(
                        YHUSquadValue.text(
                            item, "label"
                        )
                    )
                    .font(.footnote)

                    Text(
                        "+\(YHUSquadValue.number(item, "amount")) · "
                        + YHUSquadValue.time(
                            YHUSquadValue.text(
                                item,
                                "eventAt",
                                "createdAt"
                            )
                          )
                    )
                    .font(.caption)
                    .foregroundColor(
                        YHUTheme.muted
                    )
                }

                Divider()
            }

            Button("Close History") {
                missionHistory = [:]
            }
        }
    }

    private var rankingsView: some View {
        squadCard {
            VStack(
                alignment: .leading,
                spacing: 13
            ) {
                Text("SQUAD RANKINGS")
                    .font(.caption.bold())
                    .foregroundColor(
                        YHUTheme.cyan
                    )

                ForEach(
                    [
                        "weekly",
                        "allTime"
                    ],
                    id: \.self
                ) { period in
                    Text(
                        period == "weekly"
                            ? "Weekly Rank"
                            : "All-Time Rank"
                    )
                    .font(.headline)

                    let response =
                        YHUSquadValue.dict(
                            rankings[period]
                        )

                    let entries =
                        YHUSquadValue.list(
                            response["leaderboard"]
                        )

                    if entries.isEmpty {
                        Text(
                            "No rankings returned."
                        )
                        .foregroundColor(
                            YHUTheme.muted
                        )
                    }

                    ForEach(
                        entries.indices,
                        id: \.self
                    ) { index in
                        let item = entries[index]

                        HStack {
                            Text(
                                "#\(YHUSquadValue.number(item, "position") == 0 ? index + 1 : YHUSquadValue.number(item, "position"))"
                            )
                            .foregroundColor(
                                YHUTheme.cyan
                            )

                            Text(
                                YHUSquadValue.text(
                                    item,
                                    "name",
                                    "squadName"
                                )
                            )

                            Spacer()

                            Text(
                                "\(YHUSquadValue.number(item, "xp")) XP"
                            )
                        }
                        .font(.footnote)
                    }

                    Divider()
                }

                Text("TOP CONTRIBUTORS")
                    .font(.headline)

                ForEach(
                    [
                        "weeklyContributors",
                        "allTimeContributors"
                    ],
                    id: \.self
                ) { period in
                    Text(
                        period == "weeklyContributors"
                            ? "Weekly"
                            : "All-Time"
                    )
                    .font(.subheadline)

                    let response =
                        YHUSquadValue.dict(
                            rankings[period]
                        )

                    let members =
                        YHUSquadValue.list(
                            response["contributors"]
                        )

                    ForEach(
                        members.indices,
                        id: \.self
                    ) { index in
                        let person = members[index]

                        HStack {
                            Text("#\(index + 1)")

                            Text(
                                YHUSquadValue.text(
                                    person,
                                    "displayName",
                                    "username"
                                )
                            )

                            Spacer()

                            Text(
                                "\(YHUSquadValue.number(person, "xp")) XP"
                            )
                        }
                        .font(.caption)
                    }
                }
            }
        }
    }

    private var membersView: some View {
        squadCard {
            VStack(
                alignment: .leading,
                spacing: 12
            ) {
                Text("SQUAD MEMBERS")
                    .font(.caption.bold())
                    .foregroundColor(
                        YHUTheme.cyan
                    )

                let roster =
                    YHUSquadValue.list(
                        squad["members"]
                    )

                if roster.isEmpty {
                    Text(
                        "Member roster will appear here."
                    )
                    .foregroundColor(
                        YHUTheme.muted
                    )
                }

                ForEach(
                    roster.indices,
                    id: \.self
                ) { index in
                    let member = roster[index]

                    let name =
                        YHUSquadValue.text(
                            member,
                            "displayName",
                            "username"
                        )

                    let role =
                        YHUSquadValue.text(
                            member, "role"
                        )

                    let id =
                        YHUSquadValue.text(
                            member, "userId"
                        )

                    HStack {
                        VStack(
                            alignment: .leading
                        ) {
                            Text(
                                name.isEmpty
                                    ? "YH Member"
                                    : name
                            )

                            Text(
                                role.isEmpty
                                    ? "member"
                                    : role
                            )
                            .font(.caption)
                            .foregroundColor(
                                YHUTheme.muted
                            )
                        }

                        Spacer()

                        if owner &&
                           role != "owner" &&
                           !id.isEmpty {

                            Menu {
                                Button(
                                    role == "captain"
                                        ? "Demote"
                                        : "Make Captain"
                                ) {
                                    requestAction(
                                        YHUSquadAction(
                                            title:
                                                "Update Squad Member Role?",
                                            detail:
                                                "Member role will be updated.",
                                            button:
                                                role == "captain"
                                                    ? "Demote"
                                                    : "Make Captain",
                                            endpoint:
                                                "/api/academy/squad/members/"
                                                + YHUSquadValue.encoded(id),
                                            method: "PATCH",
                                            payload: [
                                                "action":
                                                    role == "captain"
                                                        ? "demote"
                                                        : "promote"
                                            ],
                                            ownerOnly: true,
                                            clearsSquad: false
                                        )
                                    )
                                }

                                Button(
                                    "Remove Member",
                                    role: .destructive
                                ) {
                                    requestAction(
                                        YHUSquadAction(
                                            title:
                                                "Remove Squad Member?",
                                            detail:
                                                "This member will lose access to the Squad.",
                                            button:
                                                "Remove Member",
                                            endpoint:
                                                "/api/academy/squad/members/"
                                                + YHUSquadValue.encoded(id),
                                            method: "PATCH",
                                            payload: [
                                                "action": "remove"
                                            ],
                                            ownerOnly: true,
                                            clearsSquad: false
                                        )
                                    )
                                }
                            } label: {
                                Image(
                                    systemName: "ellipsis.circle"
                                )
                            }
                            .disabled(working)
                        }
                    }

                    Divider()
                }
            }
        }
    }

    private var activityView: some View {
        squadCard {
            VStack(
                alignment: .leading,
                spacing: 11
            ) {
                Text("SQUAD ACTIVITY")
                    .font(.caption.bold())
                    .foregroundColor(
                        YHUTheme.cyan
                    )

                let events =
                    YHUSquadValue.list(
                        squad["recentContributions"]
                    )

                if events.isEmpty {
                    Text(
                        "Complete Academy missions and check-ins to build Squad XP."
                    )
                    .foregroundColor(
                        YHUTheme.muted
                    )
                }

                ForEach(
                    events.indices,
                    id: \.self
                ) { index in
                    let item = events[index]

                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(
                            YHUSquadValue.text(
                                item, "contributorName"
                            )
                        )
                        .font(.subheadline.bold())

                        Text(
                            YHUSquadValue.text(
                                item,
                                "label",
                                "description"
                            )
                        )
                        .font(.footnote)

                        Text(
                            "\(YHUSquadValue.number(item, "xp")) XP"
                        )
                        .font(.caption.bold())
                        .foregroundColor(
                            YHUTheme.cyan
                        )
                    }

                    Divider()
                }
            }
        }
    }

    private func value(
        _ title: String,
        _ content: String
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 4
        ) {
            Text(title)
                .font(.caption2)
                .foregroundColor(
                    YHUTheme.muted
                )

            Text(
                content.isEmpty
                    ? "—"
                    : content
            )
            .font(.headline)
        }
    }

    private func squadCard<Content: View>(
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        content()
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(16)
            .background(
                Color(
                    red: 0.043,
                    green: 0.113,
                    blue: 0.20
                )
            )
            .clipShape(
                RoundedRectangle(
                    cornerRadius: 15
                )
            )
            .overlay(
                RoundedRectangle(
                    cornerRadius: 15
                )
                .stroke(
                    YHUTheme.cyan.opacity(0.20)
                )
            )
    }

    @MainActor
    private func refresh() async {
        guard approved && !loading else {
            return
        }

        loading = true
        lastRefreshSucceeded = false

        defer {
            loading = false
        }

        do {
            let current =
                try await YHUAPI.requestObject(
                    "/api/academy/squad"
                )

            squadPayload = current
            loaded = true
            lastRefreshSucceeded = true
            errorText = ""

            await loadTab(activeTab)
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func create() async {
        let cleanName =
            formName.trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        guard (3...60).contains(
            cleanName.count
        ) else {
            errorText =
                "Squad name must contain 3–60 characters."
            return
        }

        guard approved && loaded && !working else {
            return
        }

        working = true
        errorText = ""

        defer {
            working = false
        }

        do {
            _ = try await YHUAPI.requestObject(
                "/api/academy/squad",
                method: "POST",
                json: [
                    "name": cleanName,
                    "emblem": formEmblem,
                    "description": String(
                        formDescription.prefix(240)
                    )
                ]
            )

            await refresh()

            if lastRefreshSucceeded && joined {
                mode = ""
                onChanged()
            } else {
                errorText =
                    "Squad creation was sent, but the updated membership could not be verified. Refresh before trying again."
            }
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func search() async {
        let code =
            YHUSquadValue.invite(
                inviteCode
            )

        guard approved && loaded && !working else {
            return
        }

        guard !code.isEmpty else {
            errorText =
                "Squad invitation code is required."
            return
        }

        working = true
        errorText = ""

        defer {
            working = false
        }

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/academy/squad/search?inviteCode="
                    + YHUSquadValue.encoded(code)
                )

            preview = YHUSquadValue.dict(
                response["squad"]
            )

            guard !preview.isEmpty else {
                errorText =
                    "No Squad was found."
                return
            }

            inviteCode = code
            mode = "preview"
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func join() async {
        guard approved && loaded && !working,
              preview["canJoin"] as? Bool != false
        else {
            return
        }

        working = true
        errorText = ""

        defer {
            working = false
        }

        do {
            _ = try await YHUAPI.requestObject(
                "/api/academy/squad/join",
                method: "POST",
                json: [
                    "inviteCode":
                        YHUSquadValue.invite(
                            inviteCode
                        )
                ]
            )

            await refresh()

            if lastRefreshSucceeded && joined {
                mode = ""
                onChanged()
            } else {
                errorText =
                    "Join request was sent, but membership could not be verified. Refresh before retrying."
            }
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func loadTab(
        _ tab: YHUSquadTab
    ) async {
        guard joined else {
            return
        }

        switch tab {
        case .missions:
            await refreshMissions()

        case .rankings:
            await refreshRankings()

        default:
            break
        }
    }

    @MainActor
    private func refreshMissions() async {
        guard joined else {
            return
        }

        do {
            missionsPayload =
                try await YHUAPI.requestObject(
                    "/api/academy/squad/missions?limit=100"
                )

            errorText = ""
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func refreshRankings() async {
        guard joined else {
            return
        }

        async let weekly =
            try? YHUAPI.requestObject(
                "/api/academy/squad/leaderboard?period=weekly&limit=10"
            )

        async let allTime =
            try? YHUAPI.requestObject(
                "/api/academy/squad/leaderboard?period=all_time&limit=10"
            )

        async let weeklyContributors =
            try? YHUAPI.requestObject(
                "/api/academy/squad/contributors?period=weekly&limit=10"
            )

        async let allTimeContributors =
            try? YHUAPI.requestObject(
                "/api/academy/squad/contributors?period=all_time&limit=10"
            )

        let (w, a, wc, ac) = await (
            weekly,
            allTime,
            weeklyContributors,
            allTimeContributors
        )

        if w == nil && a == nil &&
           wc == nil && ac == nil {
            errorText =
                "Squad rankings could not be loaded."
            return
        }

        rankings = [
            "weekly": w ?? [:],
            "allTime": a ?? [:],
            "weeklyContributors": wc ?? [:],
            "allTimeContributors": ac ?? [:]
        ]
    }

    @MainActor
    private func fetchHistory(
        _ mission: [String: Any]
    ) async {
        let id =
            YHUSquadValue.text(
                mission, "id"
            )

        guard joined && !id.isEmpty else {
            return
        }

        missionHistory = [:]

        do {
            missionHistory =
                try await YHUAPI.requestObject(
                    "/api/academy/squad/missions/"
                    + YHUSquadValue.encoded(id)
                    + "/contributions?limit=100"
                )

            errorText = ""
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    private func requestAction(
        _ action: YHUSquadAction
    ) {
        guard approved && joined && !working else {
            return
        }

        guard !action.ownerOnly || owner else {
            return
        }

        if action.endpoint.contains("/missions/") &&
           !canManageMissions {
            errorText =
                "Squad mission management is not permitted for this account."
            return
        }

        pendingAction = action
        confirmAction = true
    }

    @MainActor
    private func runAction() async {
        guard let action = pendingAction,
              approved,
              joined,
              !working else {
            return
        }

        guard !action.ownerOnly || owner else {
            errorText =
                "Owner permission required."
            return
        }

        working = true
        errorText = ""

        defer {
            working = false
            pendingAction = nil
        }

        do {
            _ = try await YHUAPI.requestObject(
                action.endpoint,
                method: action.method,
                json: action.payload
            )

            await refresh()

            guard lastRefreshSucceeded else {
                errorText =
                    "Action was acknowledged but the updated Squad state could not be verified. Refresh before another action."
                return
            }

            if action.clearsSquad {
                guard !joined else {
                    errorText =
                        "Squad membership has not yet changed on the server."
                    return
                }

                activeTab = .overview
            }

            if action.endpoint.contains(
                "/missions/"
            ) && joined {
                await refreshMissions()
            }

            onChanged()
        } catch {
            errorText =
                error.localizedDescription
        }
    }
}
