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
                        .tint(YHUTheme.cyan)

                } else if !model.allowed {
                    VStack(spacing: 14) {
                        Image(systemName: "lock.shield.fill")
                            .font(.largeTitle)
                            .foregroundColor(YHUTheme.cyan)

                        Text("Plazas Approval Required")
                            .font(.headline)

                        Text(model.error)
                            .font(.footnote)
                            .multilineTextAlignment(.center)
                            .foregroundColor(YHUTheme.muted)

                        Button("Check Again") {
                            Task { await model.verify() }
                        }
                        .buttonStyle(.borderedProminent)
                    }
                    .frame(maxWidth: 440)
                    .padding(22)

                } else {
                    VStack(spacing: 10) {
                        HStack {
                            Text("YH UNIVERSE / BUSINESS CHATS")
                                .font(.caption2.bold())
                                .foregroundColor(YHUTheme.cyan)

                            Spacer()

                            Text(
                                model.connected
                                    ? "Live"
                                    : "Refresh fallback"
                            )
                            .font(.caption2)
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
                            Text("Overview").tag("overview")
                            Text("Conversations").tag("conversations")
                            Text("Blocked Members").tag("blocked")
                        }
                        .pickerStyle(.segmented)

                        if !model.error.isEmpty {
                            Text(model.error)
                                .font(.caption)
                                .foregroundColor(.orange)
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
            .navigationTitle("Business Chats")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .navigationBarLeading) {
                    Button("Done") { dismiss() }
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
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .task {
            await model.start(user: currentUserId)

            if model.allowed && !initialConversationID.isEmpty {
                model.select(initialConversationID)
            }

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
                .font(.headline.bold())
        }
        .frame(maxWidth: .infinity, minHeight: 54)
        .background(Color.white.opacity(0.06))
        .clipShape(RoundedRectangle(cornerRadius: 10))
    }

    private var overview: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                Text("START A BUSINESS CHAT")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                Text(
                    "Find approved members by name, role, city, skill, or business area."
                )
                .font(.footnote)
                .foregroundColor(YHUTheme.muted)

                TextField(
                    "Search approved members",
                    text: $model.search
                )
                .textFieldStyle(.roundedBorder)
                .onChange(of: model.search) { value in
                    if value.count > 120 {
                        model.search = String(value.prefix(120))
                    }
                }

                Picker("Division", selection: $model.division) {
                    Text("All approved").tag("all")
                    Text("Academy").tag("academy")
                    Text("Plazas").tag("plaza")
                    Text("Federation").tag("federation")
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

                Text("Opening Message")
                    .font(.caption.bold())

                TextEditor(text: $model.opening)
                    .frame(height: 85)
                    .padding(5)
                    .background(Color.white.opacity(0.07))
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
                .buttonStyle(.borderedProminent)
                .disabled(model.busy)

                Text("SEARCH RESULTS (\(model.members.count))")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                if model.members.isEmpty {
                    Text(
                        model.searched
                            ? "No matching approved members found."
                            : "Search to start a business conversation."
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)
                }

                ForEach(model.members) { member in
                    HStack(alignment: .top, spacing: 9) {
                        Image(systemName: "person.crop.circle.fill")
                            .font(.title2)
                            .foregroundColor(YHUTheme.cyan)

                        VStack(alignment: .leading, spacing: 5) {
                            Text(
                                member.name.isEmpty
                                    ? "YH Member"
                                    : member.name
                            )
                            .font(.subheadline.bold())

                            Text(member.summary)
                                .font(.caption)
                                .foregroundColor(YHUTheme.muted)

                            Button("Open Business Chat") {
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
                        .fill(YHUTheme.cyan.opacity(0.15))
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
                        "No business conversations yet. Start from Overview."
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)
                }

                ForEach(model.threads) { thread in
                    Button {
                        model.select(thread.id)
                    } label: {
                        VStack(alignment: .leading, spacing: 5) {
                            HStack {
                                Text(thread.title)
                                    .font(.subheadline.bold())

                                Spacer()

                                if thread.updated.timeIntervalSince1970
                                    * 1000 > model.lastSeen {
                                    Text("New")
                                        .font(.caption2.bold())
                                        .foregroundColor(YHUTheme.cyan)
                                }
                            }

                            Text(thread.subtitle)
                                .font(.caption2)
                                .foregroundColor(YHUTheme.muted)
                                .lineLimit(2)

                            Text(
                                YHUBiz.text(
                                    thread.messages.last ?? [:],
                                    "text"
                                )
                            )
                            .font(.caption)
                            .foregroundColor(.white.opacity(0.75))
                            .lineLimit(1)
                        }
                        .padding(10)
                        .frame(
                            maxWidth: .infinity,
                            alignment: .leading
                        )
                        .background(
                            Color.white.opacity(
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
                    .accessibilityLabel("Back to conversations")

                    Text(thread.title)
                        .font(.headline)
                        .lineLimit(1)

                    Spacer()

                    Menu {
                        Button("Report") {
                            openSafety(
                                "report",
                                thread.id,
                                thread.title
                            )
                        }

                        Button(
                            "Close Chat",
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
                            "Block Member",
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
                    .font(.caption2)
                    .foregroundColor(YHUTheme.muted)
                    .frame(
                        maxWidth: .infinity,
                        alignment: .leading
                    )

                if model.locked(thread) {
                    Text(
                        "This chat is blocked or closed. Replies are disabled."
                    )
                    .font(.caption)
                    .foregroundColor(.orange)
                }

                ScrollView {
                    LazyVStack(
                        alignment: .leading,
                        spacing: 9
                    ) {
                        if thread.messages.isEmpty {
                            Text("No messages yet.")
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
                                .font(.caption.bold())
                                .foregroundColor(YHUTheme.cyan)

                                Text(
                                    YHUBiz.text(message, "text")
                                )
                                .font(.subheadline)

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
                                    .font(.caption2)
                                    .foregroundColor(YHUTheme.muted)
                                }
                            }
                            .padding(11)
                            .frame(
                                maxWidth: .infinity,
                                alignment: .leading
                            )
                            .background(
                                Color.white.opacity(0.06)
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
                            Color.white.opacity(0.07)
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
                    .buttonStyle(.borderedProminent)
                    .disabled(
                        model.busy ||
                        model.locked(thread) ||
                        model.reply
                            .trimmingCharacters(
                                in: .whitespacesAndNewlines
                            ).isEmpty
                    )
                    .accessibilityLabel("Send business reply")
                }

            } else {
                Text("Select a conversation to read and reply.")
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
                Text("BLOCKED MEMBERS")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                if model.blocks.isEmpty {
                    Text("No blocked Business Chat members.")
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

                        Button("Unblock") {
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
                        .font(.headline)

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
                    Section("Reason and details") {
                        TextField(
                            "Reason",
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
                            .foregroundColor(.orange)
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
            .navigationTitle("Business Chat Safety")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        safety = nil
                    }
                    .disabled(model.busy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
    }
}
