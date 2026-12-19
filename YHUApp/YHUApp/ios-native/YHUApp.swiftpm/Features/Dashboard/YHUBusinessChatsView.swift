import SwiftUI

// YHU_P3_BUSINESS_CHATS_VIEW_20261120
// Dashboard-only native Business Chats; Plazas workspace stays pending.

private struct YHUBizSafetyAction: Identifiable {
    let id = UUID()
    let kind: String
    let targetID: String
    let title: String
}

struct YHUBusinessChatsView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var buttonLanguage = "en"
    let currentUserId: String
    var initialConversationID = ""

    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase

    @StateObject private var model = YHUBusinessChatsModel()
    @State private var safety: YHUBizSafetyAction?
    @State private var reason = "Spam, abuse, unsafe request, or misuse"
    @State private var details = ""

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                if !model.checked {
                    ProgressView("Checking Plazas membership...")
                        .tint(YHUTheme.accent)

                } else if !model.allowed {
                    VStack(spacing: 14) {
                        Image(systemName: "lock.shield.fill")
                            .font(YHUFont.title(.largeTitle))
                            .foregroundColor(YHUTheme.accent)

                        Text(YHUNativeCopy.text("ui.static.plazas approval required", language: yhuAccountScreenLanguage, fallback: "Plazas Approval Required"))
                            .font(YHUFont.text(.headline))

                        Text(model.error)
                            .font(YHUFont.text(.footnote))
                            .multilineTextAlignment(.center)
                            .foregroundColor(YHUTheme.muted)

                        Button(YHUNativeCopy.text("ui.static.check again", language: yhuAccountScreenLanguage, fallback: "Check Again")) {
                            Task { await model.verify() }
                        }
                        .buttonStyle(YHUWebPrimaryButtonStyle())
                    }
                    .frame(maxWidth: 440)
                    .padding(22)

                } else {
                    VStack(spacing: 10) {
                        HStack {
                            YHUStaticText("YH UNIVERSE / BUSINESS CHATS", key: "yh universe / business chats")
                                .font(YHUFont.text(.caption2).bold())
                                .foregroundColor(YHUTheme.accent)

                            Spacer()

                            Text(
                                model.connected
                                    ? "Live"
                                    : "Refresh fallback"
                            )
                            .font(YHUFont.text(.caption2))
                            .foregroundColor(YHUTheme.muted)
                        }

                        HStack(spacing: 8) {
                            stat("Threads", model.threads.count)
                            stat(
                                "Active",
                                model.threads.filter {
                                    !model.locked($0)
                                }.count
                            )
                            stat("Unread", model.unread)
                            stat("Blocked", model.blockedCount)
                        }

                        Picker("Business Chats", selection: $model.tab) {
                            Text(YHUNativeCopy.text("ui.static.overview", language: yhuAccountScreenLanguage, fallback: "Overview")).tag("overview")
                            Text(verbatim: YHUNativeCopy.text("ui.static.conversations", language: buttonLanguage, fallback: "Conversations")).tag("conversations")
                            Text(YHUNativeCopy.text("ui.static.blocked members", language: yhuAccountScreenLanguage, fallback: "Blocked Members")).tag("blocked")
                        }
                        .pickerStyle(.segmented)

                        if !model.error.isEmpty {
                            Text(model.error)
                                .font(YHUFont.text(.caption))
                                .foregroundColor(YHUTheme.warning)
                                .frame(
                                    maxWidth: .infinity,
                                    alignment: .leading
                                )
                        }

                        Group {
                            switch model.tab {
                            case "conversations":
                                conversationArea

                            case "blocked":
                                blockedMembers

                            default:
                                overview
                            }
                        }
                        .frame(
                            maxWidth: .infinity,
                            maxHeight: .infinity
                        )
                    }
                    .padding(12)
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.business chats", language: buttonLanguage, fallback: "Business Chats"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button(YHUNativeCopy.text("ui.static.done", language: buttonLanguage, fallback: "Done")) { dismiss() }
                }

                ToolbarItem(placement: .navigationBarTrailing) {
                    Button {
                        Task { await model.verify() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                    .disabled(model.busy || model.loading)
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            await model.start(user: currentUserId, conversationID: initialConversationID)

            while !Task.isCancelled {
                do {
                    try await Task.sleep(
                        nanoseconds: 30_000_000_000
                    )
                } catch {
                    break
                }

                if scenePhase == .active {
                    await model.verify()
                }
            }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                Task { await model.verify() }
            }
        }
        .onDisappear {
            model.stop()
        }
        .sheet(item: $safety) { request in
            safetyForm(request)
        }
    }

    private func stat(_ name: String, _ value: Int) -> some View {
        VStack(spacing: 4) {
            Text(name)
                .font(.system(size: 10))
                .foregroundColor(YHUTheme.muted)

            Text("\(value)")
                .font(YHUFont.text(.headline).bold())
        }
        .frame(maxWidth: .infinity, minHeight: 54)
        .background(YHUTheme.text.opacity(0.06))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                YHUStaticText("START A BUSINESS CHAT", key: "start a business chat")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                Text(
                    YHUNativeCopy.text("ui.static.find approved members by name, role, city, skill, or business area.", language: yhuAccountScreenLanguage, fallback: "Find approved members by name, role, city, skill, or business area.")
                )
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

                TextField(
                    YHUNativeCopy.text("ui.static.search approved members", language: yhuAccountScreenLanguage, fallback: "Search approved members"),
                    text: $model.search
                )
                .textFieldStyle(.roundedBorder)
                .onChange(of: model.search) { value in
                    if value.count > 120 {
                        model.search = String(value.prefix(120))
                    }
                }

                Picker("Division", selection: $model.division) {
                    Text(YHUNativeCopy.text("ui.static.all approved", language: yhuAccountScreenLanguage, fallback: "All approved")).tag("all")
                    Text(YHUNativeCopy.text("ui.static.academy", language: yhuAccountScreenLanguage, fallback: "Academy")).tag("academy")
                    Text(YHUNativeCopy.text("ui.static.plazas", language: yhuAccountScreenLanguage, fallback: "Plazas")).tag("plaza")
                    Text(YHUNativeCopy.text("ui.static.federation", language: yhuAccountScreenLanguage, fallback: "Federation")).tag("federation")
                }
                .pickerStyle(.menu)

                Picker(
                    "Business Purpose",
                    selection: Binding(
                        get: { model.purpose },
                        set: { model.setPurpose($0) }
                    )
                ) {
                    ForEach(YHUBiz.purposes, id: \.self) { name in
                        Text(name).tag(name)
                    }
                }
                .pickerStyle(.menu)

                YHUStaticText("Opening Message", key: "opening message")
                    .font(YHUFont.text(.caption).bold())

                TextEditor(text: $model.opening)
                    .frame(height: 85)
                    .padding(5)
                    .background(YHUTheme.text.opacity(0.07))
                    .clipShape(
                        RoundedRectangle(cornerRadius: 9)
                    )
                    .onChange(of: model.opening) { value in
                        if value.count > 1200 {
                            model.opening = String(value.prefix(1200))
                        }
                    }

                Button {
                    Task { await model.findMembers() }
                } label: {
                    Label(
                        model.purpose == "Looking for jobs"
                            ? "Find Job Contacts"
                            : "Search Members",
                        systemImage: "magnifyingglass"
                    )
                    .frame(maxWidth: .infinity)
                }
                .buttonStyle(YHUWebPrimaryButtonStyle())
                .disabled(model.busy)

                Text("SEARCH RESULTS (\(model.members.count))")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                if model.members.isEmpty {
                    Text(
                        model.searched
                            ? "No matching approved members found."
                            : "Search to start a business conversation."
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                }

                ForEach(model.members) { member in
                    HStack(alignment: .top, spacing: 9) {
                        Image(systemName: "person.crop.circle.fill")
                            .font(YHUFont.title(.title2))
                            .foregroundColor(YHUTheme.accent)

                        VStack(alignment: .leading, spacing: 5) {
                            Text(
                                member.name.isEmpty
                                    ? "YH Member"
                                    : member.name
                            )
                            .font(YHUFont.text(.subheadline).bold())

                            Text(member.summary)
                                .font(YHUFont.text(.caption))
                                .foregroundColor(YHUTheme.muted)

                            Button(YHUNativeCopy.text("ui.static.open business chat", language: yhuAccountScreenLanguage, fallback: "Open Business Chat")) {
                                Task { await model.create(member) }
                            }
                            .buttonStyle(.bordered)
                            .disabled(model.busy)
                        }

                        Spacer(minLength: 0)
                    }

                    Divider()
                }
            }
            .padding(12)
            .frame(maxWidth: 800, alignment: .leading)
            .frame(maxWidth: .infinity)
        }
        .refreshable { await model.verify() }
    }

    private var conversationArea: some View {
        GeometryReader { geo in
            if geo.size.width >= 680 {
                HStack(spacing: 9) {
                    threadList.frame(
                        width: min(320, geo.size.width * 0.36)
                    )

                    Rectangle()
                        .fill(YHUTheme.accent.opacity(0.15))
                        .frame(width: 1)

                    threadDetail
                }

            } else if model.selected != nil {
                threadDetail

            } else {
                threadList
            }
        }
    }

    private var threadList: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 9) {
                if model.threads.isEmpty {
                    Text(
                        YHUNativeCopy.text("ui.static.no business conversations yet. start from overview.", language: yhuAccountScreenLanguage, fallback: "No business conversations yet. Start from Overview.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                }

                ForEach(model.threads) { thread in
                    Button {
                        model.select(thread.id)
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(thread.title)
                                    .font(YHUFont.text(.subheadline).bold())

                                Spacer()

                                if thread.updated.timeIntervalSince1970
                                    * 1000 > model.lastSeen {
                                    YHUStaticText("New", key: "new")
                                        .font(YHUFont.text(.caption2).bold())
                                        .foregroundColor(YHUTheme.accent)
                                }
                            }

                            Text(thread.subtitle)
                                .font(YHUFont.text(.caption2))
                                .foregroundColor(YHUTheme.muted)
                                .lineLimit(2)

                            Text(
                                YHUBiz.text(
                                    thread.messages.last ?? [:],
                                    "text"
                                )
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.text.opacity(0.75))
                            .lineLimit(1)
                        }
                        .padding(10)
                        .frame(
                            maxWidth: .infinity,
                            alignment: .leading
                        )
                        .background(
                            YHUTheme.text.opacity(
                                model.selectedID == thread.id
                                    ? 0.17
                                    : 0.06
                            )
                        )
                        .clipShape(
                            RoundedRectangle(cornerRadius: 11)
                        )
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(8)
        }
        .refreshable { await model.refresh() }
    }

    private var threadDetail: some View {
        VStack(spacing: 8) {
            if let thread = model.selected {
                HStack(spacing: 9) {
                    Button {
                        model.selectedID = ""
                    } label: {
                        Image(systemName: "chevron.left")
                    }
                    .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.back to conversations", language: yhuAccountScreenLanguage, fallback: "Back to conversations")))

                    Text(thread.title)
                        .font(YHUFont.text(.headline))
                        .lineLimit(1)

                    Spacer()

                    Menu {
                        Button(YHUNativeCopy.text("ui.static.report", language: yhuAccountScreenLanguage, fallback: "Report")) {
                            openSafety(
                                "report",
                                thread.id,
                                thread.title
                            )
                        }

                        Button(
                            YHUNativeCopy.text("ui.static.close chat", language: yhuAccountScreenLanguage, fallback: "Close Chat"),
                            role: .destructive
                        ) {
                            openSafety(
                                "close",
                                thread.id,
                                thread.title
                            )
                        }
                        .disabled(model.locked(thread))

                        Button(
                            YHUNativeCopy.text("ui.static.block member", language: yhuAccountScreenLanguage, fallback: "Block Member"),
                            role: .destructive
                        ) {
                            openSafety(
                                "block",
                                thread.id,
                                thread.title
                            )
                        }
                        .disabled(model.locked(thread))

                    } label: {
                        Image(systemName: "ellipsis.circle")
                    }
                }

                Text(thread.subtitle)
                    .font(YHUFont.text(.caption2))
                    .foregroundColor(YHUTheme.muted)
                    .frame(
                        maxWidth: .infinity,
                        alignment: .leading
                    )

                if model.locked(thread) {
                    Text(
                        YHUNativeCopy.text("ui.static.this chat is blocked or closed. replies are disabled.", language: yhuAccountScreenLanguage, fallback: "This chat is blocked or closed. Replies are disabled.")
                    )
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.warning)
                }

                ScrollView {
                    LazyVStack(
                        alignment: .leading,
                        spacing: 9
                    ) {
                        if thread.messages.isEmpty {
                            YHUStaticText("No messages yet.", key: "no messages yet.")
                                .foregroundColor(YHUTheme.muted)
                        }

                        ForEach(
                            Array(thread.messages.enumerated()),
                            id: \.offset
                        ) { entry in
                            let message = entry.element

                            VStack(
                                alignment: .leading,
                                spacing: 5
                            ) {
                                Text(
                                    YHUBiz.text(
                                        message,
                                        "sender",
                                        "authorName",
                                        "name"
                                    )
                                )
                                .font(YHUFont.text(.caption).bold())
                                .foregroundColor(YHUTheme.accent)

                                Text(
                                    YHUBiz.text(message, "text")
                                )
                                .font(YHUFont.text(.subheadline))

                                let stamp = YHUBiz.text(
                                    message,
                                    "createdAt",
                                    "created_at"
                                )

                                if !stamp.isEmpty {
                                    Text(
                                        YHUBiz.date(stamp)
                                            .formatted(
                                                date: .abbreviated,
                                                time: .shortened
                                            )
                                    )
                                    .font(YHUFont.text(.caption2))
                                    .foregroundColor(YHUTheme.muted)
                                }
                            }
                            .padding(11)
                            .frame(
                                maxWidth: .infinity,
                                alignment: .leading
                            )
                            .background(
                                YHUTheme.text.opacity(0.06)
                            )
                            .clipShape(
                                RoundedRectangle(cornerRadius: 10)
                            )
                        }
                    }
                    .padding(.horizontal, 8)
                }

                HStack(spacing: 8) {
                    TextEditor(text: $model.reply)
                        .frame(
                            minHeight: 44,
                            maxHeight: 80
                        )
                        .padding(4)
                        .background(
                            YHUTheme.text.opacity(0.07)
                        )
                        .clipShape(
                            RoundedRectangle(cornerRadius: 9)
                        )
                        .disabled(
                            model.busy || model.locked(thread)
                        )
                        .onChange(of: model.reply) { value in
                            if value.count > 1600 {
                                model.reply = String(
                                    value.prefix(1600)
                                )
                            }
                        }

                    Button {
                        Task { await model.send() }
                    } label: {
                        Image(systemName: "paperplane.fill")
                    }
                    .buttonStyle(YHUWebPrimaryButtonStyle())
                    .disabled(
                        model.busy ||
                        model.locked(thread) ||
                        model.reply
                            .trimmingCharacters(
                                in: .whitespacesAndNewlines
                            ).isEmpty
                    )
                    .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.send business reply", language: yhuAccountScreenLanguage, fallback: "Send business reply")))
                }

            } else {
                YHUStaticText("Select a conversation to read and reply.", key: "select a conversation to read and reply.")
                    .foregroundColor(YHUTheme.muted)
                    .frame(
                        maxWidth: .infinity,
                        maxHeight: .infinity
                    )
            }
        }
        .padding(8)
    }

    private var blockedMembers: some View {
        ScrollView {
            VStack(
                alignment: .leading,
                spacing: 12
            ) {
                YHUStaticText("BLOCKED MEMBERS", key: "blocked members")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                if model.blocks.isEmpty {
                    YHUStaticText("No blocked Business Chat members.", key: "no blocked business chat members.")
                        .foregroundColor(YHUTheme.muted)
                }

                ForEach(model.blocks) { block in
                    HStack {
                        Text(
                            block.name.isEmpty
                                ? "Blocked member"
                                : block.name
                        )

                        Spacer()

                        Button(YHUNativeCopy.text("ui.static.unblock", language: yhuAccountScreenLanguage, fallback: "Unblock")) {
                            openSafety(
                                "unblock",
                                block.id,
                                block.name
                            )
                        }
                        .buttonStyle(.bordered)
                        .disabled(model.busy)
                    }

                    Divider()
                }
            }
            .padding(12)
        }
        .refreshable { await model.refresh() }
    }

    private func openSafety(
        _ kind: String,
        _ id: String,
        _ title: String
    ) {
        reason = "Spam, abuse, unsafe request, or misuse"
        details = ""

        safety = YHUBizSafetyAction(
            kind: kind,
            targetID: id,
            title: title
        )
    }

    private func safetyForm(
        _ request: YHUBizSafetyAction
    ) -> some View {
        NavigationView {
            Form {
                Section(
                    "Confirm \(request.kind.capitalized)"
                ) {
                    Text(request.title)
                        .font(YHUFont.text(.headline))

                    Text(
                        request.kind == "report"
                            ? "Submit this conversation for admin review."
                            : request.kind == "unblock"
                                ? "Allow future Business Chats with this member."
                                : request.kind == "close"
                                    ? "Close this thread and disable replies."
                                    : "Block this member and disable Business Chat replies."
                    )
                }

                if request.kind == "report" {
                    Section(YHUNativeCopy.text("ui.static.reason and details", language: yhuAccountScreenLanguage, fallback: "Reason and details")) {
                        TextField(
                            YHUNativeCopy.text("ui.static.reason", language: yhuAccountScreenLanguage, fallback: "Reason"),
                            text: $reason
                        )
                        .onChange(of: reason) { value in
                            if value.count > 140 {
                                reason = String(value.prefix(140))
                            }
                        }

                        TextEditor(text: $details)
                            .frame(height: 105)
                            .onChange(of: details) { value in
                                if value.count > 900 {
                                    details = String(
                                        value.prefix(900)
                                    )
                                }
                            }
                    }
                }

                if !model.error.isEmpty {
                    Section {
                        Text(model.error)
                            .foregroundColor(YHUTheme.warning)
                    }
                }

                Section {
                    Button(
                        request.kind == "report"
                            ? "Submit Report"
                            : request.kind == "unblock"
                                ? "Unblock Member"
                                : request.kind == "close"
                                    ? "Close Chat"
                                    : "Block Member"
                    ) {
                        Task {
                            let ok = await model.safety(
                                request.kind,
                                target: request.targetID,
                                reason: reason,
                                details: details
                            )

                            if ok {
                                safety = nil
                            }
                        }
                    }
                    .disabled(
                        model.busy ||
                        (
                            request.kind == "report" &&
                            reason.trimmingCharacters(
                                in: .whitespacesAndNewlines
                            ).isEmpty
                        )
                    )
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.business chat safety", language: yhuAccountScreenLanguage, fallback: "Business Chat Safety"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.text("ui.static.cancel", language: buttonLanguage, fallback: "Cancel")) {
                        safety = nil
                    }
                    .disabled(model.busy)
                }
            }
        }
        .navigationViewStyle(.stack)
    }
}
