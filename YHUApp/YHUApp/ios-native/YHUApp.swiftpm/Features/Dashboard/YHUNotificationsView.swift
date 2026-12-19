import SwiftUI
import Foundation

enum YHUPlazaAlertKind: String {
    case conversation = "plaza-conversations"
    case request = "plaza-requests"
    case meetup = "plaza-meetups"
    case patronDesk = "plaza-patron-desk"

    static func resolve(_ key: String) -> Self? {
        let target = key.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let normalized = target.hasPrefix("plazas-") ? "plaza-" + String(target.dropFirst(7)) : target
        switch normalized {
        case "plaza-directory-chat": return .conversation
        case "plaza-directory-request": return .request
        default: return Self(rawValue: normalized)
        }
    }
}

struct YHUPlazaAlertDestination: Identifiable {
    let id = UUID()
    let kind: YHUPlazaAlertKind
    let recordID: String
}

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

    var exactPayoutID: String? {
        guard let id = YHUWalletData.validPayoutID(targetId) else { return nil }
        let kind = target.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if kind == "payout" { return id }
        guard ["wallet", "economy"].contains(kind) else { return nil }
        return ["approved", "processing", "paid", "rejected", "failed"].contains {
            rawID == "payout_\($0)_\(id)"
        } ? id : nil
    }

    var nativeTarget: String? {
        let key = target
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        if let plaza = YHUPlazaAlertKind.resolve(key) { return plaza.rawValue }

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

        case "universal-inbox", "universal-message":
            return "universal-inbox"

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
    private var sessionToken: String?
    private var sessionRevision = 0

    private func isCurrent(_ token: String, _ revision: Int) -> Bool {
        running && sessionRevision == revision && sessionToken == token && (try? YHUKeychain.read()) == token
    }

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
    private var acknowledgedIDs: [String] = []

    var unreadCount: Int {
        notices.filter {
            !$0.isRead
        }.count
    }

    func start(user: String) {
        guard !user.isEmpty, let token = try? YHUKeychain.read(), !token.isEmpty else {
            stop()
            notices = []
            socketNotices.removeAll()
            userID = ""
            sessionToken = nil
            acknowledgedIDs.removeAll()
            businessAllowed = false
            return
        }

        if userID != user || sessionToken != token {
            stop()
            userID = user
            sessionToken = token
            notices = []
            socketNotices.removeAll()
            acknowledgedIDs.removeAll()
            businessAllowed = false
        }

        guard !running else { return }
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
        sessionRevision += 1
        loading = false
        busy = false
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
        let revision = sessionRevision
        guard !loading, let token = sessionToken, isCurrent(token, revision) else { return }
        loading = true
        let includeBusiness = businessAllowed

        defer {
            if sessionRevision == revision {
                loading = false
                if businessAllowed && !includeBusiness, isCurrent(token, revision) {
                    Task { await refresh() }
                }
            }
        }

        async let live = Self.snapshot("/api/realtime/notifications", key: "notifications", token: token)
        async let system = Self.snapshot("/api/member/system-notifications", key: "notifications", token: token)
        async let businessSnapshot: [String: Any]? = includeBusiness
            ? Self.snapshot("/api/plaza/messages?limit=160", key: "conversations", token: token)
            : nil

        let (liveResponse, systemResponse, fetchedBusiness) = await (live, system, businessSnapshot)
        guard !Task.isCancelled, isCurrent(token, revision) else { return }
        let businessResponse = businessAllowed ? fetchedBusiness : nil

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

        for thread in business {
            let latest = thread.messages.compactMap { message -> (date: Date, id: String, text: String)? in
                let date = YHUBiz.date(YHUBiz.text(message, "createdAt", "created_at"))
                guard date != .distantPast else { return nil }
                return (date, YHUBiz.text(message, "id"), YHUBiz.text(message, "text"))
            }.max { lhs, rhs in lhs.date == rhs.date ? lhs.id < rhs.id : lhs.date < rhs.date }
            let eventDate = latest?.date ?? YHUBiz.date(YHUBiz.text(thread.raw, "createdAt", "created_at"))
            guard eventDate != .distantPast else { continue }
            let latestText = latest?.text ?? ""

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
                "createdAt": stamp.string(from: eventDate),
                "isRead":
                    eventDate.timeIntervalSince1970 * 1000 <= seen
            ], authority: "business-chat") {
                byId[notice.id] = notice
            }
        }

        for (id, notification) in socketNotices
            where byId[id] == nil {
            byId[id] = notification
        }

        let acknowledged = Set(acknowledgedIDs)
        notices = Self.sorted(byId.values.map { notice in
            var item = notice
            if acknowledged.contains(item.id) { item.isRead = true }
            return item
        })

        errorText = ""
    }

    func setBusinessAllowed(_ enabled: Bool) {
        guard businessAllowed != enabled else { return }

        businessAllowed = enabled
        if !enabled { notices.removeAll { $0.authority == "business-chat" } }

        Task {
            await refresh()
        }
    }

    func markOne(
        _ notice: YHUNotice
    ) async -> Bool {
        let revision = sessionRevision
        guard let token = sessionToken, isCurrent(token, revision),
              notices.contains(where: { $0.id == notice.id }),
              !notice.isRead, !busy else {
            return notice.isRead
        }

        if notice.authority == "business-chat" {
            markBusinessChatsSeen()
            return true
        }

        busy = true

        defer { if sessionRevision == revision { busy = false } }

        let safeId = Self.encoded(
            notice.rawID
        )

        let path =
            notice.authority == "member-system"
            ? "/api/member/system-notifications/\(safeId)/read"
            : "/api/realtime/notifications/\(safeId)/read"

        do {
            let reply = try await YHUAPI.requestObject(path, method: "POST", expectedToken: token)
            guard isCurrent(token, revision) else { return false }
            guard reply["success"] as? Bool == true, reply["notificationId"] as? String == notice.rawID else {
                errorText = "YHU did not confirm this notification was marked as read."
                return false
            }

            applyAcknowledgements([notice.id])

            errorText = ""
            return true
        } catch {
            guard isCurrent(token, revision) else { return false }
            errorText = error.localizedDescription
            await refresh()
            return false
        }
    }

    func markAll() async {
        let revision = sessionRevision
        guard unreadCount > 0, !busy, let token = sessionToken, isCurrent(token, revision) else { return }

        busy = true
        defer { if sessionRevision == revision { busy = false } }
        let unread = notices.filter { !$0.isRead }
        if unread.contains(where: { $0.authority == "business-chat" }) && businessAllowed {
            markBusinessChatsSeen()
        }
        var failed = false
        for (authority, path) in [
            ("realtime", "/api/realtime/notifications/read-all"),
            ("member-system", "/api/member/system-notifications/read-all")
        ] {
            let selected = unread.filter { $0.authority == authority }
            for offset in stride(from: 0, to: selected.count, by: 200) {
                guard isCurrent(token, revision) else { return }
                let batch = selected[offset..<min(offset + 200, selected.count)]
                do {
                    let reply = try await YHUAPI.requestObject(path, method: "POST",
                        json: ["notificationIds": batch.map { $0.rawID }], expectedToken: token)
                    guard isCurrent(token, revision) else { return }
                    let read = Set(reply["success"] as? Bool == true ? (reply["readNotificationIds"] as? [String] ?? []) : [])
                    let confirmed = Set(batch.filter { read.contains($0.rawID) }.map { $0.id })
                    failed = failed || confirmed.count != batch.count
                    applyAcknowledgements(confirmed)
                } catch {
                    guard isCurrent(token, revision) else { return }
                    failed = true
                }
            }
        }
        errorText = failed ? "Some notifications could not be marked as read. Please retry." : ""
    }

    private func applyAcknowledgements(_ ids: Set<String>) {
        acknowledgedIDs.removeAll { ids.contains($0) }
        acknowledgedIDs.append(contentsOf: ids)
        if acknowledgedIDs.count > 600 { acknowledgedIDs.removeFirst(acknowledgedIDs.count - 600) }
        for index in notices.indices where ids.contains(notices[index].id) {
            notices[index].isRead = true
        }
        for id in ids { socketNotices[id]?.isRead = true }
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

    private nonisolated static func snapshot(_ path: String, key: String, token: String) async -> [String: Any]? {
        guard let response = try? await YHUAPI.requestObject(path, expectedToken: token),
              response["success"] as? Bool == true, response[key] is [Any] else { return nil }
        return response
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

        guard let token = sessionToken, isCurrent(token, sessionRevision) else {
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
        guard let token = sessionToken, isCurrent(token, sessionRevision),
              activeGeneration == generation else {
            return
        }

        // Engine.IO connection-open packet.
        if text.hasPrefix("0") {
            guard let json = try? JSONSerialization.data(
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

                if var notice = YHUNotice(
                    raw,
                    authority: "realtime"
                ) {
                    if acknowledgedIDs.contains(notice.id) { notice.isRead = true }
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
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var buttonLanguage = "en"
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
                            YHUStaticText("NOTIFICATIONS", key: "notifications")
                                .font(YHUFont.text(.caption).bold())
                                .tracking(1.5)
                                .foregroundColor(
                                    YHUTheme.accent
                                )

                            Spacer()

                            Text(
                                center.connected
                                    ? "Live"
                                    : "Sync"
                            )
                            .font(YHUFont.text(.caption2).bold())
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
                            .tint(YHUTheme.accent)
                        }

                        if !center.errorText.isEmpty {
                            Text(center.errorText)
                                .font(YHUFont.text(.footnote))
                                .foregroundColor(YHUTheme.warning)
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

                            YHUStaticText("No notifications yet.", key: "no notifications yet.")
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
                                        YHUTheme.accent
                                    )

                                    VStack(
                                        alignment: .leading,
                                        spacing: 5
                                    ) {
                                        Text(item.title)
                                            .font(YHUFont.text(.headline))
                                            .foregroundColor(YHUTheme.text)

                                        Text(item.relativeDate)
                                            .font(YHUFont.text(.caption2))
                                            .foregroundColor(
                                                YHUTheme.muted
                                            )
                                    }

                                    Spacer(minLength: 0)

                                    if !item.isRead {
                                        Button(YHUNativeCopy.text("ui.static.mark read", language: yhuAccountScreenLanguage, fallback: "Mark Read")) {
                                            Task {
                                                _ = await center.markOne(
                                                    item
                                                )
                                            }
                                        }
                                        .font(YHUFont.text(.caption))
                                        .disabled(center.busy)
                                    }
                                }

                                if !item.text.isEmpty {
                                    Text(item.text)
                                        .font(YHUFont.text(.subheadline))
                                        .foregroundColor(
                                            YHUTheme.muted
                                        )
                                }

                                if let target = item.nativeTarget,
                                   !item.isProfileTarget {
                                    Button(YHUNativeCopy.text("ui.static.open", language: yhuAccountScreenLanguage, fallback: "Open")) {
                                        Task {
                                            let persisted =
                                                await center.markOne(item)

                                            if persisted {
                                                onTargetOpen(
                                                    item.exactPayoutID == nil ? target : "payout",
                                                    item.exactPayoutID ?? item.targetId
                                                )
                                            }
                                        }
                                    }
                                    .font(YHUFont.text(.caption).bold())
                                    .disabled(center.busy)
                                }

                                if item.isProfileTarget {
                                    Button(YHUNativeCopy.text("ui.static.view profile", language: yhuAccountScreenLanguage, fallback: "View Profile")) {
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
                                    .font(YHUFont.text(.caption).bold())
                                    .disabled(center.busy)
                                }
                            }
                            .frame(
                                maxWidth: .infinity,
                                alignment: .leading
                            )
                            .padding(16)
                            .background(
                                YHUTheme.surface
                            )
                            .overlay {
                                RoundedRectangle(
                                    cornerRadius: 14
                                )
                                .stroke(
                                    YHUTheme.accent.opacity(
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
            .navigationTitle(YHUNativeCopy.text("ui.static.notifications", language: buttonLanguage, fallback: "Notifications"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.text("ui.static.done", language: buttonLanguage, fallback: "Done")) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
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
                        Button(YHUNativeCopy.text("ui.static.done", language: buttonLanguage, fallback: "Done")) {
                            targetProfile = nil
                        }
                    }
                }
            }
            .navigationViewStyle(.stack)
        }
    }
}
