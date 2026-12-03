import SwiftUI
import Foundation

// YHU_UI_SINGLE_PASS_20261121_V2
struct YHUNotice: Identifiable {
    let id: String
    let rawID: String
    let title: String
    let text: String
    let target: String
    let targetId: String
    let createdAt: String
    let authority: String
    var isRead: Bool

    init?(_ item: [String: Any], authority: String) {
        func value(_ keys: String...) -> String {
            for key in keys {
                if let str = item[key] as? String,
                   !str.isEmpty {
                    return str
                }
            }
            return ""
        }

        let rawId = value(
            "id",
            "notificationId",
            "notification_id"
        )

        guard !rawId.isEmpty else {
            return nil
        }

        rawID = rawId

        // YHU_DASH_CONSOLIDATED_20261121_V1: namespace notification identities.
        id = authority + ":" + rawId

        title = value("title").isEmpty
            ? "Notification"
            : value("title")

        text = value(
            "text",
            "message",
            "body"
        )

        target = value(
            "target",
            "targetType",
            "target_type",
            "type"
        )

        targetId = value(
            "targetId",
            "target_id"
        )

        createdAt = value(
            "createdAt",
            "created_at",
            "time"
        )

        self.authority = authority

        isRead = [
            "isRead",
            "is_read",
            "read"
        ].contains {
            if let flag = item[$0] as? Bool {
                return flag
            }

            return (
                item[$0] as? String
            )?.lowercased() == "true"
        } || !value(
            "readAt",
            "read_at"
        ).isEmpty
    }

    var isProfileTarget: Bool {
        [
            "profile",
            "user-profile",
            "user_profile",
            "follow",
            "follower"
        ].contains(
            target.trimmingCharacters(
                in: .whitespacesAndNewlines
            ).lowercased()
        )
    }

    var nativeTarget: String? {
        let key = target
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        switch key {
        case "wallet", "economy", "payout":
            return "wallet"

        case "business-chats", "business_chat", "business-chat", "plaza-business-chat":
            return "business-chats"

        case "squad", "academy-squad", "squad-mission":
            return "squad"

        case "referrals", "universe-referrals":
            return "referrals"

        case "resources":
            return "resources"

        case "contacts":
            return "contacts"

        case "support":
            return "support"

        case "account", "settings":
            return "account"

        case "dm", "messages", "message",
             "direct-message", "direct_message",
             "room", "chat-room", "chat_room":
            return "messages"

        case "business-chats", "business_chats",
             "business-chat", "business_chat",
             "plaza-business-chat", "plaza_business_chat":
            return "business-chats"

        case "squad-mission-history",
             "squad_mission_history",
             "squad-mission", "squad_mission",
             "squad-mission-completed",
             "squad_mission_completed":
            return "squad"

        case "referrals", "referral":
            return "referrals"

        case "resources", "resource":
            return "resources"

        case "contacts", "contact":
            return "contacts"

        case "support", "support-ticket", "support_ticket":
            return "support"

        case "academy", "announcement", "announcements",
             "main-chat", "main_chat", "chat",
             "community", "community-feed",
             "community_feed", "feed", "post",
             "comment", "like":
            return "academy"

        case "plaza", "plazas", "plaza-status",
             "plaza_status", "plaza-application",
             "plaza_application":
            return "plazas"

        case "federation", "federation-status",
             "federation_status", "federation-application",
             "federation_application",
             "federation-requests", "federation_requests",
             "federation-request", "federation_request":
            return "federation"

        default:
            return nil
        }
    }

    var relativeDate: String {
        guard !createdAt.isEmpty else {
            return "Just now"
        }

        let iso = ISO8601DateFormatter()
        iso.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        let standard = ISO8601DateFormatter()

        guard let date =
            iso.date(from: createdAt)
            ?? standard.date(from: createdAt) else {
            return "Just now"
        }

        let minutes = max(
            0,
            Int(Date().timeIntervalSince(date) / 60)
        )

        if minutes < 1 {
            return "Just now"
        }

        if minutes < 60 {
            return "\(minutes)m ago"
        }

        if minutes < 1440 {
            return "\(minutes / 60)h ago"
        }

        if minutes < 10080 {
            return "\(minutes / 1440)d ago"
        }

        return date.formatted(
            date: .abbreviated,
            time: .omitted
        )
    }
}

@MainActor
final class YHUNotificationCenter: ObservableObject {
    @Published private(set) var notices: [YHUNotice] = []
    @Published private(set) var loading = false
    @Published private(set) var busy = false
    @Published private(set) var connected = false
    @Published private(set) var errorText = ""

    private var running = false

    // YHU_DASH_CONSOLIDATED_20261121_V1
    private var userID = ""
    private var businessAllowed = false
    private var generation = 0
    private var attempts = 0

    private var socket: URLSessionWebSocketTask?
    private var socketSession: URLSession?

    private var receiveTask: Task<Void, Never>?
    private var retryTask: Task<Void, Never>?
    private var refreshTask: Task<Void, Never>?

    private var socketNotices: [String: YHUNotice] = [:]

    var unreadCount: Int {
        notices.filter {
            !$0.isRead
        }.count
    }

    func start(user: String) {
        guard !running else { return }

        if userID != user {
            userID = user
            notices = []
            socketNotices.removeAll()
        }

        running = true
        attempts = 0

        Task {
            await refresh()
        }

        openSocket()

        refreshTask = Task { [weak self] in
            while !Task.isCancelled {
                do {
                    try await Task.sleep(
                        nanoseconds: 30_000_000_000
                    )
                } catch {
                    break
                }

                await self?.refresh()
            }
        }
    }

    func stop() {
        running = false
        generation += 1
        connected = false

        refreshTask?.cancel()
        receiveTask?.cancel()
        retryTask?.cancel()

        socket?.cancel(
            with: .goingAway,
            reason: nil
        )

        socketSession?.invalidateAndCancel()

        refreshTask = nil
        receiveTask = nil
        retryTask = nil
        socket = nil
        socketSession = nil
    }

    func refresh() async {
        guard !loading else {
            return
        }

        loading = true

        defer {
            loading = false
        }

        async let live: [String: Any]? =
            try? YHUAPI.requestObject(
                "/api/realtime/notifications"
            )

        async let system: [String: Any]? =
            try? YHUAPI.requestObject(
                "/api/member/system-notifications"
            )

        let (liveResponse, systemResponse) =
            await (live, system)

        // Mirror existing web Business Chat bell source.
        let businessResponse: [String: Any]? =
            !businessAllowed || userID.isEmpty
            ? nil
            : (
                try? await YHUAPI.requestObject(
                    "/api/plaza/messages?limit=160"
                )
            )

        guard liveResponse != nil
                || systemResponse != nil
                || businessResponse != nil else {
            errorText =
                "Unable to load notifications from the YHU backend."
            return
        }

        var byId: [String: YHUNotice] = [:]

        // Preserve the last verified snapshot for failed sources.
        // A partial backend outage must not erase visible records.
        for item in notices {
            if (item.authority == "realtime" && liveResponse == nil)
                || (item.authority == "member-system" && systemResponse == nil)
                || (item.authority == "business-chat" && businessAllowed && businessResponse == nil) {
                byId[item.id] = item
            }
        }

        for notification in Self.decode(
            liveResponse?["notifications"],
            authority: "realtime"
        ) {
            byId[notification.id] = notification
        }

        for notification in Self.decode(
            systemResponse?["notifications"],
            authority: "member-system"
        ) {
            byId[notification.id] = notification
        }

        let seen = UserDefaults.standard.double(
            forKey: "yh_business_chats_page_seen_at_v1:" + userID
        )

        let stamp = ISO8601DateFormatter()
        stamp.formatOptions = [
            .withInternetDateTime,
            .withFractionalSeconds
        ]

        let business = YHUBizThread.deduped(
            YHUBiz.rows(businessResponse?["conversations"])
                .compactMap(YHUBizThread.init)
        )

        for thread in business
            where thread.updated != .distantPast {

            let latestText = YHUBiz.text(
                thread.messages.last ?? [:],
                "text"
            )

            let preview = latestText.isEmpty
                ? thread.purpose
                : latestText

            if let notice = YHUNotice([
                "id": "business-chat-" + thread.id,
                "title": "Business Chat Update",
                "text": thread.title +
                    (
                        preview.isEmpty
                        ? ""
                        : ": " + String(preview.prefix(120))
                    ),
                "target": "business-chats",
                "targetId": thread.id,
                "createdAt": stamp.string(from: thread.updated),
                "isRead":
                    thread.updated.timeIntervalSince1970 * 1000 <= seen
            ], authority: "business-chat") {
                byId[notice.id] = notice
            }
        }

        for (id, notification) in socketNotices
            where byId[id] == nil {
            byId[id] = notification
        }

        notices = Self.sorted(
            Array(byId.values)
        )

        errorText = ""
    }

    func setBusinessAllowed(_ enabled: Bool) {
        guard businessAllowed != enabled else { return }

        businessAllowed = enabled

        Task {
            await refresh()
        }
    }

    func markOne(
        _ notice: YHUNotice
    ) async -> Bool {
        guard !notice.isRead && !busy else {
            return notice.isRead
        }

        if notice.authority == "business-chat" {
            markBusinessChatsSeen()
            return true
        }

        busy = true

        defer {
            busy = false
        }

        let safeId = Self.encoded(
            notice.rawID
        )

        let path =
            notice.authority == "member-system"
            ? "/api/member/system-notifications/\(safeId)/read"
            : "/api/realtime/notifications/\(safeId)/read"

        do {
            _ = try await YHUAPI.requestObject(
                path,
                method: "POST"
            )

            notices = notices.map {
                var copy = $0

                if copy.id == notice.id {
                    copy.isRead = true
                }

                return copy
            }

            if var entry = socketNotices[notice.id] {
                entry.isRead = true
                socketNotices[notice.id] = entry
            }

            errorText = ""
            return true
        } catch {
            errorText = error.localizedDescription
            await refresh()
            return false
        }
    }

    func markAll() async {
        guard unreadCount > 0 && !busy else {
            return
        }

        busy = true

        defer {
            busy = false
        }

        do {
            if notices.contains(where: {
                !$0.isRead && $0.authority == "realtime"
            }) {
                _ = try await YHUAPI.requestObject(
                    "/api/realtime/notifications/read-all",
                    method: "POST"
                )
            }

            if notices.contains(where: {
                !$0.isRead && $0.authority == "member-system"
            }) {
                _ = try await YHUAPI.requestObject(
                    "/api/member/system-notifications/read-all",
                    method: "POST"
                )
            }

            if notices.contains(where: {
                !$0.isRead && $0.authority == "business-chat"
            }) {
                markBusinessChatsSeen()
            }

            notices = notices.map {
                var copy = $0
                copy.isRead = true
                return copy
            }

            for id in Array(socketNotices.keys) {
                socketNotices[id]?.isRead = true
            }

            errorText = ""
        } catch {
            errorText = error.localizedDescription
            await refresh()
        }
    }

    private func markBusinessChatsSeen() {
        guard !userID.isEmpty else { return }

        UserDefaults.standard.set(
            Date().timeIntervalSince1970 * 1000,
            forKey:
                "yh_business_chats_page_seen_at_v1:" + userID
        )

        notices = notices.map {
            var item = $0

            if item.authority == "business-chat" {
                item.isRead = true
            }

            return item
        }
    }

    private static func decode(
        _ input: Any?,
        authority: String
    ) -> [YHUNotice] {
        (input as? [Any] ?? []).compactMap {
            guard let object =
                $0 as? [String: Any] else {
                return nil
            }

            return YHUNotice(
                object,
                authority: authority
            )
        }
    }

    private static func sorted(
        _ input: [YHUNotice]
    ) -> [YHUNotice] {
        input.sorted {
            $0.createdAt > $1.createdAt
        }
    }

    private static func encoded(
        _ value: String
    ) -> String {
        value.addingPercentEncoding(
            withAllowedCharacters: CharacterSet(
                charactersIn:
                    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
            )
        ) ?? ""
    }

    private func openSocket() {
        guard running else {
            return
        }

        guard let token = try? YHUKeychain.read(),
              !token.isEmpty else {
            errorText =
                "Please log in again to receive notifications."
            return
        }

        guard var address = URLComponents(
            url: YHUAPI.baseURL,
            resolvingAgainstBaseURL: false
        ) else {
            return
        }

        address.scheme = "wss"
        address.path = "/socket.io/"

        address.queryItems = [
            URLQueryItem(
                name: "EIO",
                value: "4"
            ),
            URLQueryItem(
                name: "transport",
                value: "websocket"
            )
        ]

        guard let url = address.url else {
            return
        }

        generation += 1
        let activeGeneration = generation

        let config =
            URLSessionConfiguration.ephemeral

        config.httpShouldSetCookies = false
        config.httpCookieAcceptPolicy = .never

        let session = URLSession(
            configuration: config
        )

        var request = URLRequest(url: url)

        request.setValue(
            "Bearer \(token)",
            forHTTPHeaderField: "Authorization"
        )

        let task = session.webSocketTask(
            with: request
        )

        socketSession = session
        socket = task

        task.resume()

        receiveTask = Task { [weak self] in
            await self?.receive(
                task,
                generation: activeGeneration
            )
        }
    }

    private func receive(
        _ task: URLSessionWebSocketTask,
        generation activeGeneration: Int
    ) async {
        do {
            while running
                && activeGeneration == generation
                && !Task.isCancelled {

                let packet = try await task.receive()

                switch packet {
                case .string(let text):
                    await handle(
                        text,
                        task: task,
                        generation: activeGeneration
                    )

                case .data(let payload):
                    if let text = String(
                        data: payload,
                        encoding: .utf8
                    ) {
                        await handle(
                            text,
                            task: task,
                            generation: activeGeneration
                        )
                    }

                @unknown default:
                    break
                }
            }
        } catch {
            // Reconnect while Dashboard remains active.
        }

        guard running
                && activeGeneration == generation else {
            return
        }

        connected = false
        socket = nil

        socketSession?.invalidateAndCancel()
        socketSession = nil

        attempts += 1

        guard attempts <= 5 else {
            errorText =
                "Live connection unavailable. Pull down to refresh."
            return
        }

        retryTask = Task { [weak self] in
            do {
                try await Task.sleep(
                    nanoseconds: 1_200_000_000
                )
            } catch {
                return
            }

            self?.openSocket()
        }
    }

    private func handle(
        _ text: String,
        task: URLSessionWebSocketTask,
        generation activeGeneration: Int
    ) async {
        guard running
                && activeGeneration == generation else {
            return
        }

        // Engine.IO connection-open packet.
        if text.hasPrefix("0") {
            guard let token = try? YHUKeychain.read(),
                  !token.isEmpty,
                  let json = try? JSONSerialization.data(
                    withJSONObject: [
                        "token": token
                    ]
                  ),
                  let payload = String(
                    data: json,
                    encoding: .utf8
                  ) else {
                return
            }

            // Socket.IO namespace authorization.
            try? await task.send(
                .string("40" + payload)
            )

            return
        }

        // Engine.IO heartbeat.
        if text == "2" {
            try? await task.send(
                .string("3")
            )
            return
        }

        if text.hasPrefix("40") {
            connected = true
            attempts = 0

            Task {
                await refresh()
            }

            return
        }

        if text.hasPrefix("42"),
           let packet = text.dropFirst(2)
                .data(using: .utf8),
           let array = (
                try? JSONSerialization.jsonObject(
                    with: packet
                )
           ) as? [Any],
           let event = array.first as? String {

            if event == "realtimeNotification",
               array.count >= 2,
               let incoming = array[1]
                    as? [String: Any] {

                let raw =
                    incoming["notification"]
                        as? [String: Any]
                    ?? incoming

                if let notice = YHUNotice(
                    raw,
                    authority: "realtime"
                ) {
                    socketNotices[notice.id] = notice

                    var map =
                        Dictionary(
                            uniqueKeysWithValues:
                                notices.map {
                                    ($0.id, $0)
                                }
                        )

                    map[notice.id] = notice

                    notices = Self.sorted(
                        Array(map.values)
                    )
                }
            } else if event == "socketAuthError" {
                connected = false
                errorText =
                    "Live notification session unauthorized."
                stop()
            }
        }
    }
}

private struct YHUNotificationProfileTarget: Identifiable {
    let id: String
}

struct YHUNotificationsView: View {
    @Environment(\.dismiss)
    private var dismiss

    @ObservedObject var center: YHUNotificationCenter
    let currentUserId: String
    let onTargetOpen: (String, String) -> Void

    @State private var targetProfile:
        YHUNotificationProfileTarget?

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background
                    .ignoresSafeArea()

                ScrollView {
                    LazyVStack(
                        alignment: .leading,
                        spacing: 12
                    ) {
                        HStack {
                            Text("NOTIFICATIONS")
                                .font(.caption.bold())
                                .tracking(1.5)
                                .foregroundColor(
                                    YHUTheme.cyan
                                )

                            Spacer()

                            Text(
                                center.connected
                                    ? "Live"
                                    : "Sync"
                            )
                            .font(.caption2.bold())
                            .foregroundColor(
                                center.connected
                                    ? .green
                                    : YHUTheme.muted
                            )
                        }

                        if center.loading {
                            ProgressView(
                                "Syncing notifications..."
                            )
                            .tint(YHUTheme.cyan)
                        }

                        if !center.errorText.isEmpty {
                            Text(center.errorText)
                                .font(.footnote)
                                .foregroundColor(.orange)
                        }

                        if center.unreadCount > 0 {
                            Button(
                                "Mark All Read (\(center.unreadCount))"
                            ) {
                                Task {
                                    await center.markAll()
                                }
                            }
                            .buttonStyle(.bordered)
                            .disabled(center.busy)
                        }

                        if center.notices.isEmpty
                            && !center.loading {

                            Text("No notifications yet.")
                                .foregroundColor(
                                    YHUTheme.muted
                                )
                                .padding(.top, 24)
                        }

                        ForEach(center.notices) { item in
                            VStack(
                                alignment: .leading,
                                spacing: 9
                            ) {
                                HStack(
                                    alignment: .top
                                ) {
                                    Image(
                                        systemName:
                                            item.isRead
                                            ? "bell"
                                            : "bell.badge.fill"
                                    )
                                    .foregroundColor(
                                        YHUTheme.cyan
                                    )

                                    VStack(
                                        alignment: .leading,
                                        spacing: 5
                                    ) {
                                        Text(item.title)
                                            .font(.headline)
                                            .foregroundColor(.white)

                                        Text(item.relativeDate)
                                            .font(.caption2)
                                            .foregroundColor(
                                                YHUTheme.muted
                                            )
                                    }

                                    Spacer(minLength: 0)

                                    if !item.isRead {
                                        Button("Mark Read") {
                                            Task {
                                                _ = await center.markOne(
                                                    item
                                                )
                                            }
                                        }
                                        .font(.caption)
                                        .disabled(center.busy)
                                    }
                                }

                                if !item.text.isEmpty {
                                    Text(item.text)
                                        .font(.subheadline)
                                        .foregroundColor(
                                            YHUTheme.muted
                                        )
                                }

                                if let target = item.nativeTarget,
                                   !item.isProfileTarget {
                                    Button("Open") {
                                        Task {
                                            let persisted =
                                                await center.markOne(item)

                                            if persisted {
                                                onTargetOpen(
                                                    target,
                                                    item.targetId
                                                )
                                            }
                                        }
                                    }
                                    .font(.caption.bold())
                                    .disabled(center.busy)
                                }

                                if item.isProfileTarget {
                                    Button("View Profile") {
                                        Task {
                                            let persisted =
                                                await center.markOne(item)

                                            if persisted {
                                                let targetID = item.targetId
                                                let receiptTarget =
                                                    targetID.hasPrefix("verified_badge_") ||
                                                    targetID.hasPrefix("pay_") ||
                                                    targetID.hasPrefix("badge_payment_")
                                                targetProfile =
                                                    YHUNotificationProfileTarget(
                                                        id: receiptTarget ? currentUserId : targetID
                                                    )
                                            }
                                        }
                                    }
                                    .font(.caption.bold())
                                    .disabled(center.busy)
                                }
                            }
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
                            .overlay {
                                RoundedRectangle(
                                    cornerRadius: 14
                                )
                                .stroke(
                                    YHUTheme.cyan.opacity(
                                        item.isRead
                                            ? 0.12
                                            : 0.32
                                    )
                                )
                            }
                            .clipShape(
                                RoundedRectangle(
                                    cornerRadius: 14
                                )
                            )
                        }
                    }
                    .padding(16)
                }
                .refreshable {
                    await center.refresh()
                }
            }
            .navigationTitle("Notifications")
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
        .tint(YHUTheme.cyan)
        .preferredColorScheme(.dark)
        .fullScreenCover(item: $targetProfile) { profile in
            NavigationView {
                Group {
                    if profile.id.isEmpty
                        || profile.id == currentUserId {
                        YHUProfileView()
                    } else {
                        YHUVisitedMemberView(
                            memberId: profile.id
                        )
                    }
                }
                .toolbar {
                    ToolbarItem(placement: .navigationBarTrailing) {
                        Button("Done") {
                            targetProfile = nil
                        }
                    }
                }
            }
            .navigationViewStyle(.stack)
            .preferredColorScheme(.dark)
        }
    }
}
