import SwiftUI
import Combine

// YHU_P2_MESSAGES_PLAIN_20261120
// Native messages using the existing YHU backend.

private enum YHUMsg {
    static func text(
        _ object: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let value = object[key] as? String,
               !value.isEmpty {
                return value
            }
        }
        return ""
    }

    static func count(
        _ object: [String: Any],
        _ keys: String...
    ) -> Int {
        for key in keys {
            if let value = object[key] as? NSNumber {
                return max(0, value.intValue)
            }
        }
        return 0
    }

    static func rows(_ value: Any?) -> [[String: Any]] {
        (value as? [Any] ?? []).compactMap {
            $0 as? [String: Any]
        }
    }

    static func encoded(_ value: String) -> String {
        let allowed = CharacterSet(
            charactersIn:
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
        )

        return value.addingPercentEncoding(
            withAllowedCharacters: allowed
        ) ?? ""
    }

    static func date(_ raw: String) -> Date {
        let parser = ISO8601DateFormatter()

        parser.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        if let value = parser.date(from: raw) {
            return value
        }

        parser.formatOptions = [.withInternetDateTime]
        return parser.date(from: raw) ?? .distantPast
    }

    static func image(_ raw: String) -> URL? {
        guard !raw.isEmpty,
              let url = URL(
                string: raw,
                relativeTo: YHUAPI.baseURL
              )?.absoluteURL,
              url.scheme == "https" else {
            return nil
        }

        return url
    }
}

private struct YHUChatRoom: Identifiable {
    let id: String
    let type: String
    var name: String
    var handle: String
    var avatar: String

    let memberID: String
    let lastMessage: String
    let lastAt: String
    let unread: Int
    let blocked: Bool
    let restricted: Bool

    init?(_ raw: [String: Any], owner: String) {
        id = YHUMsg.text(
            raw, "id", "roomId", "room_id"
        )
        guard !id.isEmpty else { return nil }

        type = YHUMsg.text(
            raw, "room_type", "roomType", "type"
        ) == "group" ? "group" : "dm"

        let members = (
            raw["member_names"] as? [String]
        ) ?? (
            raw["memberNames"] as? [String]
        ) ?? []

        let label = type == "group"
            ? YHUMsg.text(raw, "name", "title")
            : YHUMsg.text(
                raw,
                "recipient_name",
                "recipientName",
                "name"
            )

        name = label.isEmpty
            ? (
                type == "group"
                    ? (
                        members.isEmpty
                            ? "Group Conversation"
                            : members.joined(separator: ", ")
                    )
                    : "YH Member"
              )
            : label

        handle = YHUMsg.text(
            raw,
            "recipient_username",
            "recipientUsername",
            "username"
        )

        avatar = YHUMsg.text(
            raw, "avatar", "avatar_url", "avatarUrl"
        )

        memberID = YHUMsg.text(
            raw, "recipient_id", "recipientId"
        )

        lastMessage = YHUMsg.text(
            raw, "last_message_text", "lastMessage"
        )

        lastAt = YHUMsg.text(
            raw,
            "last_message_at",
            "lastMessageAt",
            "updated_at",
            "updatedAt"
        )

        unread = YHUMsg.count(
            raw, "unread_count", "unreadCount"
        )

        let blockers = raw["blockedBy"]
            as? [String: Any]
            ?? raw["blocked_by"] as? [String: Any]
            ?? [:]

        blocked = [
            "blocked",
            "isBlocked",
            "is_blocked",
            "blockedByMe",
            "blocked_by_me"
        ].contains {
            raw[$0] as? Bool == true
        }
        || blockers.values.contains {
            $0 as? Bool == true
        }
        || !YHUMsg.text(
            raw, "blockedBy", "blocked_by"
        ).isEmpty
        || (
            raw["moderation"] as? [String: Any]
        )?["blocked"] as? Bool == true

        let restrictedIDs = (
            raw["restricted_by_user_ids"] as? [String]
        ) ?? (
            raw["restrictedByUserIds"] as? [String]
        ) ?? []

        restricted = [
            "restricted",
            "isRestricted",
            "restrictedByMe",
            "is_restricted",
            "muted"
        ].contains {
            raw[$0] as? Bool == true
        }
        || restrictedIDs.contains(owner)
    }
}

private struct YHUChatMessage: Identifiable {
    let id: String
    let roomID: String
    let authorID: String
    let author: String
    let text: String
    let created: String

    init(_ raw: [String: Any]) {
        id = YHUMsg.text(
            raw, "id", "messageId"
        )

        roomID = YHUMsg.text(
            raw, "room", "roomId", "room_id"
        )

        authorID = YHUMsg.text(
            raw,
            "authorId",
            "author_id",
            "createdByUserId",
            "created_by_user_id"
        )

        author = YHUMsg.text(raw, "author")
        text = YHUMsg.text(raw, "text")

        created = YHUMsg.text(
            raw,
            "time",
            "created_at",
            "createdAt",
            "sent_at",
            "sentAt",
            "timestamp"
        )
    }
}

private struct YHUChatMember: Identifiable {
    let id: String
    let name: String
    let handle: String

    init?(_ raw: [String: Any]) {
        id = YHUMsg.text(
            raw,
            "id",
            "uid",
            "userId",
            "user_id",
            "firebaseUid"
        )
        guard !id.isEmpty else { return nil }

        let title = YHUMsg.text(
            raw,
            "displayName",
            "display_name",
            "fullName",
            "name"
        )

        handle = YHUMsg.text(
            raw, "username", "userName"
        )

        name = title.isEmpty
            ? (
                handle.isEmpty
                    ? "YH Member"
                    : handle
              )
            : title
    }
}

@MainActor
private final class YHUMessagesStore: ObservableObject {
    @Published var rooms: [YHUChatRoom] = []
    @Published var selectedID = ""
    @Published var category = "dm"
    @Published var search = ""
    @Published var composer = ""
    @Published var messages: [YHUChatMessage] = []
    @Published var members: [YHUChatMember] = []

    @Published var loading = false
    @Published var loadingHistory = false
    @Published var searching = false
    @Published var busy = false
    @Published var connected = false
    @Published var notice = ""

    private let socket = YHUMessageSocket()

    // YHU_PHASE8_SAFE_RETRY_20261121_V2: preserve ID during uncertain delivery.
    private var retryMessageID = ""
    private var retryRoomID = ""
    private var retryMessageText = ""

    private var active = false
    private var owner = ""
    private var version = 0
    private var roomRequest = 0
    private var historyRequest = 0

    var selected: YHUChatRoom? {
        rooms.first { $0.id == selectedID }
    }

    var unread: Int {
        rooms.reduce(0) { $0 + $1.unread }
    }

    var visible: [YHUChatRoom] {
        let term = search
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        return rooms.filter { room in
            room.type == category &&
            (
                term.isEmpty ||
                [
                    room.name,
                    room.handle,
                    room.lastMessage
                ].contains {
                    $0.lowercased().contains(term)
                }
            )
        }
    }

    func start(
        userID: String,
        initialRoomID: String
    ) async {
        guard !active else { return }

        active = true
        owner = userID
        version += 1

        socket.onReady = { [weak self] connected in
            guard let self, self.active else { return }

            self.connected = connected

            if connected {
                if !self.selectedID.isEmpty {
                    self.socket.emit(
                        "joinRoom",
                        ["roomId": self.selectedID]
                    )
                }

                Task {
                    await self.refresh(silent: true)
                }

                if !self.selectedID.isEmpty {
                    Task {
                        await self.history(
                            self.selectedID
                        )
                    }
                }
            }
        }

        socket.onEvent = { [weak self] event, payload in
            self?.received(event, payload)
        }

        if let token = try? YHUKeychain.read(),
           !token.isEmpty {
            socket.start(token)
        } else {
            notice = "Please log in again to use Messages."
        }

        await refresh()

        if !initialRoomID.isEmpty {
            await select(initialRoomID)
        }
    }

    func stop() {
        retryMessageID = ""
        retryRoomID = ""
        retryMessageText = ""
        active = false
        version += 1
        roomRequest += 1
        historyRequest += 1

        socket.stop()
        socket.onEvent = nil
        socket.onReady = nil

        rooms = []
        messages = []
        selectedID = ""
        members = []
        connected = false
    }

    func refresh(silent: Bool = false) async {
        guard active else { return }

        roomRequest += 1

        let request = roomRequest
        let generation = version

        if !silent {
            loading = true
        }

        defer {
            if request == roomRequest {
                loading = false
            }
        }

        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms"
            )

            guard active,
                  generation == version,
                  request == roomRequest else {
                return
            }

            guard let records = result["rooms"] as? [Any] else {
                throw YHUMessageSocket.SocketError.rejected(
                    "Conversation list response incomplete."
                )
            }

            rooms = records.compactMap {
                ($0 as? [String: Any]).flatMap {
                    YHUChatRoom($0, owner: owner)
                }
            }
            .sorted {
                $0.lastAt > $1.lastAt
            }

            if !selectedID.isEmpty &&
               !rooms.contains(where: {
                   $0.id == selectedID
               }) {
                close()
            }

            notice = ""

        } catch {
            if !silent && generation == version {
                notice = error.localizedDescription
            }
        }
    }

    func select(_ id: String) async {
        guard active, !id.isEmpty else { return }

        selectedID = id

        if let room = selected {
            category = room.type
        }

        messages = []

        socket.emit(
            "joinRoom",
            ["roomId": id]
        )

        async let requestedHistory: Void = history(id)
        async let requestedRead: Void = markRead(id)

        _ = await (
            requestedHistory,
            requestedRead
        )
    }

    func close() {
        selectedID = ""
        messages = []
        historyRequest += 1
    }

    func history(_ id: String) async {
        guard active,
              selectedID == id else {
            return
        }

        historyRequest += 1

        let request = historyRequest
        let generation = version

        loadingHistory = true

        defer {
            if request == historyRequest {
                loadingHistory = false
            }
        }

        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms/\(YHUMsg.encoded(id))/messages?limit=100"
            )

            guard active,
                  version == generation,
                  request == historyRequest,
                  selectedID == id else {
                return
            }

            guard let history = result["messages"] as? [Any] else {
                throw YHUMessageSocket.SocketError.rejected(
                    "Message history incomplete."
                )
            }

            merge(
                YHUMsg.rows(history),
                id
            )

        } catch {
            if selectedID == id &&
               request == historyRequest {
                notice = error.localizedDescription
            }
        }
    }

    private func merge(
        _ data: [[String: Any]],
        _ id: String
    ) {
        guard selectedID == id else { return }

        var byID: [String: YHUChatMessage] = [:]

        for entry in messages + data.map(
            YHUChatMessage.init
        ) {
            if !entry.id.isEmpty {
                byID[entry.id] = entry
            }
        }

        messages = byID.values.sorted {
            YHUMsg.date($0.created) <
            YHUMsg.date($1.created)
        }
    }

    private func markRead(_ id: String) async {
        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms/\(YHUMsg.encoded(id))/read",
                method: "POST",
                json: [:]
            )

            if result["success"] as? Bool != false {
                await refresh(silent: true)
            }
        } catch {
            // Never clear unread without backend confirmation.
        }
    }

    private func received(
        _ event: String,
        _ payload: [String: Any]
    ) {
        guard active else { return }

        switch event {
        case "receiveMessage":
            let message = YHUChatMessage(payload)

            if message.roomID == selectedID &&
               !message.roomID.isEmpty {
                merge([payload], message.roomID)

                Task {
                    await markRead(message.roomID)
                }
            }

            Task {
                await refresh(silent: true)
            }

        case "chatHistory":
            let id = YHUMsg.text(
                payload, "roomId"
            )

            merge(
                YHUMsg.rows(payload["messages"]),
                id
            )

        case "socketAuthError", "socketRoomError":
            notice = YHUMsg.text(
                payload, "message"
            )

        default:
            break
        }
    }

    func send() async {
        let text = composer.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard !busy,
              !text.isEmpty,
              text.count <= 1600,
              let room = selected,
              !room.blocked else {
            return
        }

        guard connected else {
            notice = "Messaging connection unavailable."
            return
        }

        busy = true
        defer { busy = false }

        do {
            if retryRoomID != room.id ||
               retryMessageText != text ||
               retryMessageID.isEmpty {
                retryMessageID = "yhu_native_" + UUID().uuidString
                retryRoomID = room.id
                retryMessageText = text
            }

            let result = try await socket.sendWithAck(
                "sendMessage",
                [
                    "room": room.id,
                    "roomId": room.id,
                    "text": text,
                    "clientMessageId": retryMessageID
                ]
            )

            if let message = result["message"]
                as? [String: Any] {
                merge(
                    [message],
                    room.id
                )
            }

            if composer.trimmingCharacters(
                in: .whitespacesAndNewlines
            ) == text {
                composer = ""
            }

            retryMessageID = ""
            retryRoomID = ""
            retryMessageText = ""

            await refresh(silent: true)

        } catch {
            notice = error.localizedDescription
        }
    }

    func findMembers(_ query: String) async {
        let term = query.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard term.count >= 2 else {
            members = []
            notice = "Enter at least two letters."
            return
        }

        searching = true
        defer { searching = false }

        do {
            let result = try await YHUAPI.requestObject(
                "/api/academy/community/members?limit=24&query=\(YHUMsg.encoded(term))"
            )

            var ids = Set<String>()

            members = YHUMsg.rows(
                result["members"]
            )
            .compactMap(YHUChatMember.init)
            .filter {
                ids.insert($0.id).inserted
            }

            notice = ""

        } catch {
            members = []
            notice = error.localizedDescription
        }
    }

    func createDM(
        _ member: YHUChatMember
    ) async -> Bool {
        await create([
            "roomType": "dm",
            "targetUserId": member.id
        ])
    }

    func createGroup(
        _ name: String,
        _ members: [YHUChatMember]
    ) async -> Bool {
        let name = name.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard !name.isEmpty,
              !members.isEmpty else {
            notice = "Enter group name and members."
            return false
        }

        return await create([
            "roomType": "group",
            "name": name,
            "memberUserIds":
                Array(Set(members.map(\.id)))
        ])
    }

    private func create(
        _ json: [String: Any]
    ) async -> Bool {
        guard active && !busy else { return false }

        busy = true
        defer { busy = false }

        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms",
                method: "POST",
                json: json
            )

            guard let data = result["room"]
                as? [String: Any],
                  let room = YHUChatRoom(
                    data,
                    owner: owner
                  ) else {
                throw YHUMessageSocket.SocketError.rejected(
                    "Server did not confirm the conversation."
                )
            }

            rooms.removeAll {
                $0.id == room.id
            }

            rooms.insert(room, at: 0)
            category = room.type

            await select(room.id)
            await refresh(silent: true)

            return true

        } catch {
            notice = error.localizedDescription
            return false
        }
    }

    enum Action: String, Identifiable {
        case delete, block, restrict

        var id: String { rawValue }

        var label: String {
            switch self {
            case .delete: return "Delete conversation"
            case .block: return "Block user"
            case .restrict: return "Restrict user"
            }
        }

        var explanation: String {
            switch self {
            case .delete:
                return "Delete this conversation for yourself only? The other member keeps their copy."
            case .block:
                return "Stop direct messaging with this member?"
            case .restrict:
                return "Prevent this member from sending you direct messages?"
            }
        }
    }

    func perform(_ action: Action) async {
        guard active,
              !busy,
              let room = selected else {
            return
        }

        busy = true
        defer { busy = false }

        let endpoint = action == .delete
            ? "hide"
            : action.rawValue

        let data: [String: Any] =
            action == .delete
                ? ["hidden": true]
                : action == .block
                    ? ["blocked": true]
                    : ["restricted": true]

        do {
            _ = try await YHUAPI.requestObject(
                "/api/realtime/rooms/\(YHUMsg.encoded(room.id))/\(endpoint)",
                method: "PATCH",
                json: data
            )

            if action == .delete {
                rooms.removeAll {
                    $0.id == room.id
                }

                close()
            } else {
                await refresh(silent: true)
            }

            notice = action.label + " completed."

        } catch {
            notice = error.localizedDescription
        }
    }
}

struct YHUMessagesView: View {
    let currentUserId: String
    var initialRoomId = ""

    @Environment(\.dismiss) private var dismiss

    @Environment(\.horizontalSizeClass)
    private var sizeClass

    @StateObject private var store =
        YHUMessagesStore()

    @State private var newConversation: NewKind?
    @State private var confirm: YHUMessagesStore.Action?

    private enum NewKind: String, Identifiable {
        case dm, group
        var id: String { rawValue }
    }

    var showsNavigationShell = true

    private var screen: some View {
        GeometryReader { geometry in
            Group {
                if sizeClass == .regular &&
                   geometry.size.width > 670 {
                    HStack(spacing: 0) {
                        inbox.frame(
                            width: min(
                                340,
                                geometry.size.width * 0.38
                            )
                        )

                        Rectangle()
                            .fill(
                                YHUTheme.cyan.opacity(0.2)
                            )
                            .frame(width: 1)

                        thread(back: false)
                    }

                } else if store.selectedID.isEmpty {
                    inbox

                } else {
                    thread(back: true)
                }
            }
            .background(YHUTheme.background)
        }
        .navigationTitle("Messages")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            if showsNavigationShell {
                ToolbarItem(
                    placement: .navigationBarLeading
                ) {
                    Button("Done") {
                        dismiss()
                    }
                }
            }

            ToolbarItem(
                placement: .navigationBarTrailing
            ) {
                Button {
                    Task {
                        await store.refresh()
                    }
                } label: {
                    Image(
                        systemName: "arrow.clockwise"
                    )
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
            await store.start(
                userID: currentUserId,
                initialRoomID: initialRoomId
            )
        }
        .onDisappear {
            store.stop()
        }
        .sheet(item: $newConversation) { target in
            YHUNewChatView(
                store: store,
                group: target == .group
            ) {
                newConversation = nil
            }
        }
        .alert(item: $confirm) { action in
            Alert(
                title: Text(action.label + "?"),
                message: Text(action.explanation),
                primaryButton: .destructive(
                    Text(action.label)
                ) {
                    Task {
                        await store.perform(action)
                    }
                },
                secondaryButton: .cancel()
            )
        }
    }

    private var inbox: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack {
                Text("YH DIRECT MESSAGES")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                Spacer()

                Text("\(store.unread) unread")
                    .font(.caption)
                    .foregroundColor(YHUTheme.cyan)
            }
            .padding(12)
            .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 12))
            .yhuCardLining(cornerRadius: 12)

            HStack(spacing: 8) {
                Button {
                    newConversation = .dm
                } label: {
                    Label(
                        "Start DM",
                        systemImage: "envelope"
                    )
                }

                Button {
                    newConversation = .group
                } label: {
                    Label(
                        "Create Group",
                        systemImage: "person.3"
                    )
                }
            }
            .buttonStyle(.bordered)
            .font(.caption)

            Picker(
                "Conversation type",
                selection: $store.category
            ) {
                Text("DMs").tag("dm")
                Text("Groups").tag("group")
            }
            .pickerStyle(.segmented)

            TextField(
                "Search conversations...",
                text: $store.search
            )
            .textFieldStyle(.roundedBorder)
            .autocapitalization(.none)

            if !store.notice.isEmpty {
                errorView(store.notice)
            }

            if store.loading {
                ProgressView("Loading inbox...")
                    .tint(YHUTheme.cyan)
            }

            ScrollView {
                LazyVStack(spacing: 8) {
                    if store.visible.isEmpty &&
                       !store.loading {
                        Text(
                            store.search.isEmpty
                                ? "No conversations yet."
                                : "No matching conversations."
                        )
                        .foregroundColor(YHUTheme.muted)
                        .padding(.top, 28)
                    }

                    ForEach(store.visible) { room in
                        Button {
                            Task {
                                await store.select(room.id)
                            }
                        } label: {
                            HStack(spacing: 10) {
                                avatar(
                                    room.avatar,
                                    room.name
                                )

                                VStack(
                                    alignment: .leading,
                                    spacing: 3
                                ) {
                                    Text(room.name)
                                        .font(.subheadline.bold())
                                        .foregroundColor(.white)

                                    Text(
                                        room.lastMessage.isEmpty
                                            ? "Start the conversation."
                                            : room.lastMessage
                                    )
                                    .font(.caption)
                                    .foregroundColor(YHUTheme.muted)
                                    .lineLimit(1)
                                }

                                Spacer(minLength: 4)

                                if room.unread > 0 {
                                    Text(
                                        room.unread > 99
                                            ? "99+"
                                            : "\(room.unread)"
                                    )
                                    .font(.caption2.bold())
                                    .padding(6)
                                    .background(YHUTheme.blue)
                                    .clipShape(Capsule())
                                }

                                Image(
                                    systemName: "chevron.right"
                                )
                            }
                            .padding(11)
                            .background(
                                Color.white.opacity(
                                    store.selectedID == room.id
                                        ? 0.14
                                        : 0.05
                                )
                            )
                            .clipShape(
                                RoundedRectangle(
                                    cornerRadius: 12
                                )
                            )
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.vertical, 4)
            }
            .refreshable {
                await store.refresh()
            }
        }
        .padding(13)
    }

    private func thread(back: Bool) -> some View {
        VStack(spacing: 0) {
            if let room = store.selected {
                HStack(spacing: 10) {
                    if back {
                        Button {
                            store.close()
                        } label: {
                            Image(
                                systemName: "chevron.left"
                            )
                        }
                        .accessibilityLabel(
                            "Back to inbox"
                        )
                    }

                    avatar(
                        room.avatar,
                        room.name
                    )

                    VStack(alignment: .leading) {
                        Text(room.name)
                            .font(.subheadline.bold())
                            .foregroundColor(.white)

                        Text(
                            room.type == "group"
                                ? "Group conversation"
                                : "@" + room.handle
                        )
                        .font(.caption)
                        .foregroundColor(YHUTheme.muted)
                    }

                    Spacer()

                    if room.type == "dm" &&
                       !room.memberID.isEmpty {
                        NavigationLink(
                            destination:
                                YHUVisitedMemberView(
                                    memberId: room.memberID
                                )
                        ) {
                            Image(
                                systemName: "person.crop.circle"
                            )
                        }
                        .accessibilityLabel(
                            "View Profile"
                        )
                    }

                    if room.type == "dm" {
                        Menu {
                            Button(
                                "Delete conversation",
                                role: .destructive
                            ) {
                                confirm = .delete
                            }

                            Button(
                                "Block user",
                                role: .destructive
                            ) {
                                confirm = .block
                            }
                            .disabled(room.blocked)

                            Button("Restrict user") {
                                confirm = .restrict
                            }
                            .disabled(
                                room.blocked ||
                                room.restricted
                            )
                        } label: {
                            Image(
                                systemName: "ellipsis.circle"
                            )
                        }
                    }
                }
                .padding(12)
                .background(Color.white.opacity(0.05))

                if room.blocked {
                    errorView(
                        "This user is blocked. Replies disabled."
                    )
                }

                if room.restricted {
                    errorView(
                        "This user is restricted."
                    )
                }

                if !store.notice.isEmpty {
                    errorView(store.notice)
                }

                ScrollViewReader { proxy in
                    ScrollView {
                        LazyVStack(
                            alignment: .leading,
                            spacing: 8
                        ) {
                            if store.loadingHistory {
                                ProgressView(
                                    "Loading messages..."
                                )
                            }

                            if store.messages.isEmpty &&
                               !store.loadingHistory {
                                Text(
                                    "This is the beginning of your conversation."
                                )
                                .foregroundColor(
                                    YHUTheme.muted
                                )
                                .padding(24)
                            }

                            ForEach(store.messages) { message in
                                let mine =
                                    message.authorID ==
                                    currentUserId &&
                                    !currentUserId.isEmpty

                                HStack {
                                    if mine {
                                        Spacer(minLength: 28)
                                    }

                                    VStack(
                                        alignment: .leading,
                                        spacing: 4
                                    ) {
                                        Text(message.text)
                                            .foregroundColor(.white)

                                        Text(
                                            (
                                                mine
                                                    ? "You"
                                                    : message.author
                                            ) +
                                            " · " +
                                            YHUMsg.date(
                                                message.created
                                            )
                                            .formatted(
                                                date: .abbreviated,
                                                time: .shortened
                                            )
                                        )
                                        .font(.caption2)
                                        .foregroundColor(
                                            YHUTheme.muted
                                        )
                                    }
                                    .padding(11)
                                    .background(
                                        mine
                                            ? YHUTheme.blue.opacity(0.35)
                                            : Color.white.opacity(0.08)
                                    )
                                    .clipShape(
                                        RoundedRectangle(
                                            cornerRadius: 13
                                        )
                                    )

                                    if !mine {
                                        Spacer(minLength: 28)
                                    }
                                }
                                .id(message.id)
                            }
                        }
                        .padding(12)
                    }
                    .onChange(
                        of: store.messages.count
                    ) { _ in
                        if let last = store.messages.last {
                            proxy.scrollTo(
                                last.id,
                                anchor: .bottom
                            )
                        }
                    }
                }

                HStack(spacing: 8) {
                    TextEditor(
                        text: $store.composer
                    )
                    .frame(
                        minHeight: 44,
                        maxHeight: 88
                    )
                    .padding(5)
                    .background(
                        Color.white.opacity(0.08)
                    )
                    .clipShape(
                        RoundedRectangle(
                            cornerRadius: 10
                        )
                    )
                    .disabled(
                        room.blocked ||
                        store.busy
                    )

                    Button {
                        Task {
                            await store.send()
                        }
                    } label: {
                        Image(
                            systemName: "arrow.up"
                        )
                        .frame(
                            width: 42,
                            height: 42
                        )
                        .background(YHUTheme.blue)
                        .clipShape(Circle())
                    }
                    .disabled(
                        room.blocked ||
                        store.busy ||
                        store.composer
                            .trimmingCharacters(
                                in: .whitespacesAndNewlines
                            ).isEmpty ||
                        store.composer.count > 1600
                    )
                    .accessibilityLabel(
                        "Send message"
                    )
                }
                .padding(10)

            } else {
                Text(
                    "Select a conversation from the inbox."
                )
                .foregroundColor(YHUTheme.muted)
                .frame(
                    maxWidth: .infinity,
                    maxHeight: .infinity
                )
            }
        }
    }

    private func errorView(
        _ value: String
    ) -> some View {
        Text(value)
            .font(.caption)
            .foregroundColor(.orange)
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(9)
    }

    private func avatar(
        _ url: String,
        _ name: String
    ) -> some View {
        ZStack {
            Circle()
                .fill(YHUTheme.blue.opacity(0.3))

            Text(
                String(name.prefix(1)).uppercased()
            )
            .foregroundColor(.white)

            if let address = YHUMsg.image(url) {
                AsyncImage(url: address) { image in
                    image
                        .resizable()
                        .scaledToFill()
                } placeholder: {
                    Color.clear
                }
            }
        }
        .frame(width: 42, height: 42)
        .clipShape(Circle())
    }
}

private struct YHUNewChatView: View {
    @ObservedObject var store: YHUMessagesStore
    let group: Bool
    let onDone: () -> Void

    @State private var query = ""
    @State private var groupName = ""
    @State private var chosen: [YHUChatMember] = []

    var body: some View {
        NavigationView {
            Form {
                if group {
                    Section("Group conversation") {
                        TextField(
                            "Group name",
                            text: $groupName
                        )

                        ForEach(chosen) { member in
                            HStack {
                                Text(member.name)

                                Spacer()

                                Button("Remove") {
                                    chosen.removeAll {
                                        $0.id == member.id
                                    }
                                }
                            }
                        }
                    }
                }

                Section("Find members") {
                    TextField(
                        "Name or username",
                        text: $query
                    )
                    .autocapitalization(.none)

                    Button("Search Members") {
                        Task {
                            await store.findMembers(query)
                        }
                    }
                    .disabled(
                        store.searching ||
                        query.count < 2
                    )

                    if store.searching {
                        ProgressView("Searching...")
                    }

                    ForEach(store.members) { member in
                        Button {
                            if group {
                                if !chosen.contains(where: {
                                    $0.id == member.id
                                }) {
                                    chosen.append(member)
                                }
                            } else {
                                Task {
                                    if await store.createDM(member) {
                                        onDone()
                                    }
                                }
                            }
                        } label: {
                            HStack {
                                Text(member.name)

                                Spacer()

                                Text("@" + member.handle)
                                    .foregroundColor(
                                        YHUTheme.muted
                                    )

                                if group &&
                                   chosen.contains(where: {
                                       $0.id == member.id
                                   }) {
                                    Image(
                                        systemName:
                                            "checkmark.circle.fill"
                                    )
                                }
                            }
                        }
                        .disabled(store.busy)
                    }
                }

                if !store.notice.isEmpty {
                    Section {
                        Text(store.notice)
                            .foregroundColor(.orange)
                    }
                }

                if group {
                    Section {
                        Button(
                            store.busy
                                ? "Creating..."
                                : "Create Group"
                        ) {
                            Task {
                                if await store.createGroup(
                                    groupName,
                                    chosen
                                ) {
                                    onDone()
                                }
                            }
                        }
                        .disabled(
                            store.busy ||
                            chosen.isEmpty ||
                            groupName.isEmpty
                        )
                    }
                }
            }
            .navigationTitle(
                group ? "Create Group" : "Start DM"
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(
                        "Done",
                        action: onDone
                    )
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
    }
}
