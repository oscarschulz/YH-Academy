import Foundation
import Combine

// YHU_P3_BUSINESS_CHATS_MODEL_20261120

enum YHUBiz {
    static let purposes = [
        "Business collaboration", "Partnership",
        "Service request", "Investment or deal flow",
        "Introduction request", "Hiring or project work",
        "Looking for jobs"
    ]

    static func text(
        _ value: [String: Any], _ keys: String...
    ) -> String {
        keys.compactMap { value[$0] as? String }
            .first { !$0.isEmpty } ?? ""
    }

    static func rows(_ value: Any?) -> [[String: Any]] {
        (value as? [Any] ?? [])
            .compactMap { $0 as? [String: Any] }
    }

    static func query(_ value: String) -> String {
        value.addingPercentEncoding(
            withAllowedCharacters: .alphanumerics.union(
                CharacterSet(charactersIn: "-._~")
            )
        ) ?? ""
    }

    static func date(_ raw: String) -> Date {
        let f = ISO8601DateFormatter()
        f.formatOptions = [
            .withInternetDateTime, .withFractionalSeconds
        ]
        if let d = f.date(from: raw) { return d }
        f.formatOptions = [.withInternetDateTime]
        return f.date(from: raw) ?? .distantPast
    }
}

struct YHUBizThread: Identifiable {
    let id: String
    var title: String
    var purpose: String
    var source: String
    var target: String
    var context: String
    var status: String
    var updated: Date
    var members: [String]
    var aliases: [String]
    var messages: [[String: Any]]
    var blocked: Bool
    var closed: Bool
    var raw: [String: Any]

    init?(_ value: [String: Any]) {
        id = YHUBiz.text(value, "id")
        guard !id.isEmpty else { return nil }

        title = YHUBiz.text(value, "title", "targetLabel")
        if title.isEmpty { title = "Business conversation" }

        purpose = YHUBiz.text(
            value, "businessPurpose", "businessIntent"
        )
        source = YHUBiz.text(value, "sourceDivision")
        target = YHUBiz.text(value, "targetDivision")
        context = YHUBiz.text(value, "contextRoute")
        status = YHUBiz.text(value, "status").lowercased()

        members = value["participantIds"] as? [String] ?? []
        aliases = [id] +
            (value["sourceConversationIds"] as? [String] ?? [])

        messages = YHUBiz.rows(value["messages"])

        let moderation =
            value["moderation"] as? [String: Any] ?? [:]
        let businessBlock =
            value["businessBlock"] as? [String: Any] ?? [:]
        let by = value["blockedBy"] as? [String: Any] ?? [:]

        blocked = status == "blocked"
            || moderation["blocked"] as? Bool == true
            || businessBlock["active"] as? Bool == true
            || by.values.contains { $0 as? Bool == true }

        closed = status == "closed"
            || status == "archived"
            || moderation["closed"] as? Bool == true

        raw = value

        updated = (
            [YHUBiz.text(value, "updatedAt", "createdAt")]
            + messages.map {
                YHUBiz.text($0, "createdAt", "created_at")
            }
        ).map(YHUBiz.date).max() ?? .distantPast
    }

    var locked: Bool { blocked || closed }

    var key: String {
        let ids = Array(
            Set(members.filter { !$0.isEmpty })
        ).sorted()

        if ids.count > 1 {
            return "pair:" + ids.joined(separator: ":")
        }

        let thread = YHUBiz.text(raw, "businessThreadKey")
        return thread.isEmpty ? "id:" + id : "thread:" + thread
    }

    var subtitle: String {
        [
            purpose == "looking_for_jobs"
                ? "Looking for jobs" : purpose,
            source.isEmpty || target.isEmpty
                ? "" : "\(source) → \(target)",
            context
        ]
        .filter { !$0.isEmpty }
        .joined(separator: " · ")
    }

    static func deduped(
        _ values: [YHUBizThread], preserving focusedID: String = ""
    ) -> [YHUBizThread] {
        var map: [String: YHUBizThread] = [:]

        for item in values {
            let key = item.id == focusedID ? "focus:" + item.id : item.key
            guard let old = map[key] else {
                map[key] = item
                continue
            }

            var merged =
                item.updated > old.updated
                || (
                    item.updated == old.updated
                    && item.id < old.id
                )
                ? item : old

            var seen = Set<String>()

            merged.messages = (
                old.messages + item.messages
            )
            .filter {
                let key = [
                    YHUBiz.text($0, "id"),
                    YHUBiz.text($0, "sender"),
                    YHUBiz.text($0, "text"),
                    YHUBiz.text($0, "createdAt")
                ].joined(separator: "|")

                return seen.insert(key).inserted
            }
            .sorted {
                YHUBiz.date(
                    YHUBiz.text($0, "createdAt", "created_at")
                ) < YHUBiz.date(
                    YHUBiz.text($1, "createdAt", "created_at")
                )
            }

            merged.aliases = Array(
                Set(old.aliases + item.aliases)
            )
            merged.blocked = old.blocked || item.blocked
            merged.closed = old.closed || item.closed

            map[key] = merged
        }

        return map.values.sorted {
            $0.updated > $1.updated
        }
    }
}

struct YHUBizMember: Identifiable {
    let id: String
    let destination: String
    let name: String
    let summary: String
    let searchable: String

    init?(_ raw: [String: Any]) {
        id = YHUBiz.text(
            raw, "id", "userId", "uid", "ownerUid"
        )
        guard !id.isEmpty else { return nil }

        let direct = YHUBiz.text(
            raw, "directoryProfileId"
        )
        destination = direct.isEmpty ? id : direct

        name = YHUBiz.text(
            raw, "name", "fullName", "displayName", "username"
        )

        summary = [
            YHUBiz.text(raw, "divisionLabel", "division"),
            YHUBiz.text(raw, "role", "roleLabel"),
            YHUBiz.text(raw, "location", "city")
        ]
        .filter { !$0.isEmpty }
        .joined(separator: " · ")

        searchable = [
            id, name, summary,
            YHUBiz.text(
                raw, "username", "headline",
                "bio", "skills", "country", "membershipType"
            )
        ]
        .joined(separator: " ")
        .lowercased()
    }
}

struct YHUBizBlock: Identifiable {
    let id: String
    let name: String

    init?(_ raw: [String: Any]) {
        id = YHUBiz.text(
            raw, "blockedUserId", "otherUserId",
            "targetUserId", "userId", "id"
        )
        guard !id.isEmpty else { return nil }

        name = YHUBiz.text(
            raw, "blockedUserName", "otherUserName",
            "targetUserName", "name", "displayName"
        )
    }
}

@MainActor
final class YHUBusinessChatsModel: ObservableObject {
    @Published var allowed = false
    @Published var checked = false
    @Published var busy = false
    @Published var loading = false
    @Published var connected = false
    @Published var error = ""

    @Published var tab = "overview"
    @Published var threads: [YHUBizThread] = []
    @Published var blocks: [YHUBizBlock] = []
    @Published var members: [YHUBizMember] = []

    @Published var selectedID = ""
    @Published var search = ""
    @Published var division = "all"
    @Published var purpose = YHUBiz.purposes[0]
    @Published var opening = ""
    @Published var reply = ""
    @Published var lastSeen: Double = 0
    @Published var searched = false

    private var owner = ""
    private var focusedConversationID = ""
    private var pendingConversationFocus = false
    private var started = false
    private var generation = 0
    private var mutation = 0
    private var joined = Set<String>()
    private let socket = YHUMessageSocket()

    var selected: YHUBizThread? {
        if !focusedConversationID.isEmpty && selectedID == focusedConversationID {
            return threads.first { $0.id == selectedID }
        }
        return threads.first { $0.id == selectedID }
            ?? threads.first { $0.aliases.contains(selectedID) }
    }

    var unread: Int {
        threads.filter {
            $0.updated.timeIntervalSince1970 * 1000 > lastSeen
        }.count
    }

    var blockedCount: Int {
        max(blocks.count, threads.filter(\.blocked).count)
    }

    func locked(_ thread: YHUBizThread) -> Bool {
        thread.locked ||
        blocks.contains {
            thread.members.contains($0.id)
        }
    }

    private var seenKey: String {
        "yh_business_chats_page_seen_at_v1:" + owner
    }

    private var purposeKey: String {
        "yh_business_chats_selected_purpose_v1:" + owner
    }

    func start(user: String, conversationID: String = "") async {
        guard !started else { return }

        started = true
        owner = user
        focusedConversationID = conversationID.trimmingCharacters(in: .whitespacesAndNewlines)
        pendingConversationFocus = !focusedConversationID.isEmpty
        if pendingConversationFocus { tab = "conversations" }
        generation += 1

        if !owner.isEmpty {
            lastSeen = UserDefaults.standard.double(
                forKey: seenKey
            )

            let saved = UserDefaults.standard.string(
                forKey: purposeKey
            ) ?? ""

            if YHUBiz.purposes.contains(saved) {
                purpose = saved
            }
        }

        socket.onReady = { [weak self] connected in
            guard let self, self.started else { return }

            self.connected = connected

            if connected {
                self.joined.removeAll()
                self.joinRooms()

                Task {
                    await self.refresh()
                }
            }
        }

        socket.onEvent = { [weak self] event, info in
            guard let self,
                  self.started,
                  self.allowed else { return }

            if [
                "businessChatSnapshot",
                "businessChatUpdated"
            ].contains(event),
               let raw = info["conversation"]
                   as? [String: Any] {

                self.mutation += 1

                self.threads = YHUBizThread.deduped(
                    self.threads +
                    [YHUBizThread(raw)].compactMap { $0 },
                    preserving: self.focusedConversationID
                )

                self.joinRooms()

            } else if event == "businessChatError" {
                self.error = YHUBiz.text(info, "message")
            }
        }

        await verify()
    }

    func stop() {
        started = false
        generation += 1

        for id in joined {
            socket.emit(
                "leaveBusinessChat",
                ["conversationId": id]
            )
        }

        socket.stop()
        socket.onEvent = nil
        socket.onReady = nil

        joined.removeAll()
        connected = false

        threads = []
        blocks = []
        members = []
        allowed = false
        checked = false
        selectedID = ""
        focusedConversationID = ""
        pendingConversationFocus = false
    }

    func verify() async {
        guard started else { return }

        let ticket = generation
        loading = true

        defer {
            if ticket == generation {
                loading = false
            }
        }

        do {
            let status = try await YHUAPI.requestObject(
                "/api/plaza/application-status"
            )

            guard started, ticket == generation else {
                return
            }

            allowed = status["canEnterPlaza"] as? Bool == true
            checked = true

            guard allowed else {
                socket.stop()
                connected = false
                threads = []
                blocks = []
                members = []

                error =
                    "Business Chats require approved Plazas membership."
                return
            }

            error = ""

            if let token = try? YHUKeychain.read(),
               !token.isEmpty {
                socket.start(token)
            }

            await refresh()

        } catch {
            guard ticket == generation else { return }

            allowed = false
            checked = true
            socket.stop()
            connected = false

            threads = []
            blocks = []
            members = []

            self.error =
                "Unable to verify membership: "
                + error.localizedDescription
        }
    }

    func refresh() async {
        guard started, allowed else { return }

        let ticket = generation
        let previousMutation = mutation

        do {
            var url = URLComponents()
            url.path = "/api/plaza/messages"
            url.queryItems = [URLQueryItem(name: "limit", value: "160")]
            if !focusedConversationID.isEmpty {
                url.queryItems?.append(URLQueryItem(name: "conversationId", value: focusedConversationID))
            }
            url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
            let route = url.string ?? "/api/plaza/messages?limit=160"
            async let list = YHUAPI.requestObject(route)

            async let blocked = YHUAPI.requestObject(
                "/api/plaza/business-blocks"
            )

            let (a, b) = try await (list, blocked)

            guard ticket == generation,
                  started,
                  allowed else { return }

            guard a["conversations"] is [Any],
                  (b["blocks"] ?? b["businessBlocks"])
                    is [Any] else {
                throw NSError(
                    domain: "YHU",
                    code: 502,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Business Chats response incomplete."
                    ]
                )
            }

            blocks = YHUBiz.rows(
                b["blocks"] ?? b["businessBlocks"]
            )
            .compactMap(YHUBizBlock.init)

            if previousMutation == mutation {
                threads = YHUBizThread.deduped(
                    YHUBiz.rows(a["conversations"])
                        .compactMap(YHUBizThread.init),
                    preserving: focusedConversationID
                )

                if pendingConversationFocus && threads.contains(where: { $0.id == focusedConversationID }) {
                    pendingConversationFocus = false
                    select(focusedConversationID)
                }

                if !selectedID.isEmpty && selected == nil {
                    selectedID = ""
                }

                joinRooms()
            }

            error = pendingConversationFocus
                ? "This conversation is no longer available or you do not have access." : ""

        } catch {
            if ticket == generation {
                self.error = error.localizedDescription
            }
        }
    }

    private func joinRooms() {
        guard connected, allowed else { return }

        let ids = Set(threads.map(\.id))

        for id in joined.subtracting(ids) {
            socket.emit(
                "leaveBusinessChat",
                ["conversationId": id]
            )
        }

        for id in ids.subtracting(joined) {
            socket.emit(
                "joinBusinessChat",
                ["conversationId": id]
            )
        }

        joined = ids
    }

    func markSeen() {
        lastSeen = Date().timeIntervalSince1970 * 1000

        if !owner.isEmpty {
            UserDefaults.standard.set(
                lastSeen,
                forKey: seenKey
            )
        }
    }

    func select(_ id: String) {
        pendingConversationFocus = false
        selectedID = id
        tab = "conversations"
        markSeen()
    }

    func setPurpose(_ value: String) {
        purpose = value

        if !owner.isEmpty {
            UserDefaults.standard.set(
                value,
                forKey: purposeKey
            )
        }
    }

    func findMembers() async {
        guard started, allowed, !busy else { return }

        searched = true
        busy = true
        defer { busy = false }

        let term = search.trimmingCharacters(
            in: .whitespacesAndNewlines
        )
        let job = purpose == "Looking for jobs"

        func route(_ query: String) -> String {
            "/api/plaza/business-members?q=\(YHUBiz.query(query))"
            + "&division=\(YHUBiz.query(division))"
            + "&businessPurpose=\(YHUBiz.query(purpose))"
            + "&intentCategory=\(job ? "looking_for_jobs" : "business_chat")"
            + "&jobSearchIntent=\(job ? 1 : 0)"
            + "&limit=120"
        }

        do {
            var result = try await YHUAPI.requestObject(
                route(
                    job && term.isEmpty
                        ? "jobs hiring work opportunity employment recruiter project role"
                        : term
                )
            )

            if YHUBiz.rows(result["members"]).isEmpty
                && !term.isEmpty {
                result = try await YHUAPI.requestObject(
                    route("")
                )
            }

            let words = term.lowercased()
                .split(separator: " ")
                .map(String.init)

            var seen = Set<String>()

            members = YHUBiz.rows(result["members"])
                .compactMap(YHUBizMember.init)
                .filter {
                    (
                        division == "all" ||
                        $0.searchable.contains(division)
                    )
                    && words.allSatisfy(
                        $0.searchable.contains
                    )
                    && seen.insert($0.id).inserted
                }

            error = ""

        } catch {
            members = []
            self.error = error.localizedDescription
        }
    }

    func create(_ member: YHUBizMember) async {
        guard started, allowed, !busy else { return }

        busy = true
        defer { busy = false }

        let job = purpose == "Looking for jobs"
        let message = opening.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        do {
            let result = try await YHUAPI.requestObject(
                "/api/plaza/messages/from-business-member/"
                + YHUBiz.query(member.destination),
                method: "POST",
                json: [
                    "businessPurpose": purpose,
                    "businessIntent":
                        job ? "looking_for_jobs" : "business_chat",
                    "intentCategory":
                        job ? "looking_for_jobs" : "business_chat",
                    "jobSearchIntent": job,
                    "message": message.isEmpty
                        ? (
                            job
                                ? "I am looking for job opportunities, project work, hiring leads, or a role that matches my skills. I would like to open this business conversation to discuss possible work opportunities."
                                : "I would like to open a Plaza business conversation for: " + purpose
                        )
                        : message
                ]
            )

            guard let raw = result["conversation"]
                as? [String: Any],
                  let thread = YHUBizThread(raw) else {
                throw NSError(
                    domain: "YHU",
                    code: 502,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Business Chat was not confirmed."
                    ]
                )
            }

            mutation += 1
            threads = YHUBizThread.deduped(
                threads + [thread], preserving: focusedConversationID
            )

            opening = ""
            select(thread.id)
            joinRooms()
            error = ""

        } catch {
            self.error = error.localizedDescription
        }
    }

    func send() async {
        guard started, allowed, !busy,
              let thread = selected else { return }

        guard !locked(thread) else {
            error = "This chat is closed or blocked."
            return
        }

        let text = reply.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard !text.isEmpty,
              text.count <= 1600 else {
            error = "Reply must be 1–1600 characters."
            return
        }

        busy = true
        defer { busy = false }

        do {
            let result = try await YHUAPI.requestObject(
                "/api/plaza/messages/"
                + YHUBiz.query(thread.id)
                + "/replies",
                method: "POST",
                json: ["text": text]
            )

            guard result["conversation"] is [String: Any]
                || (
                    result["reply"] as? [String: Any]
                )?["id"] != nil else {
                throw NSError(
                    domain: "YHU",
                    code: 502,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Reply was not confirmed."
                    ]
                )
            }

            if let raw = result["conversation"]
                as? [String: Any],
               let changed = YHUBizThread(raw) {
                mutation += 1
                threads = YHUBizThread.deduped(
                    threads + [changed], preserving: focusedConversationID
                )
            } else {
                await refresh()
            }

            if reply.trimmingCharacters(
                in: .whitespacesAndNewlines
            ) == text {
                reply = ""
            }

            markSeen()
            error = ""

        } catch {
            self.error = error.localizedDescription
        }
    }

    func safety(
        _ action: String,
        target: String,
        reason: String = "",
        details: String = ""
    ) async -> Bool {
        guard started, allowed, !busy else {
            return false
        }

        busy = true
        defer { busy = false }

        do {
            if action == "unblock" {
                _ = try await YHUAPI.requestObject(
                    "/api/plaza/business-blocks/"
                    + YHUBiz.query(target),
                    method: "DELETE"
                )
            } else {
                guard let thread = threads.first(
                    where: {
                        $0.id == target
                        || $0.aliases.contains(target)
                    }
                ) else {
                    return false
                }

                guard [
                    "report", "close", "block"
                ].contains(action) else {
                    return false
                }

                let data: [String: Any] =
                    action == "report"
                        ? [
                            "reason": reason,
                            "details": details
                        ]
                        : action == "block"
                            ? [
                                "note":
                                    "Blocked from Business Chats page.",
                                "scope": "user"
                            ]
                            : [
                                "note":
                                    "Closed from Business Chats page."
                            ]

                let result = try await YHUAPI.requestObject(
                    "/api/plaza/messages/"
                    + YHUBiz.query(thread.id)
                    + "/" + action,
                    method: "POST",
                    json: data
                )

                if let raw = result["conversation"]
                    as? [String: Any],
                   let changed = YHUBizThread(raw) {
                    mutation += 1
                    threads = YHUBizThread.deduped(
                        threads + [changed], preserving: focusedConversationID
                    )
                }
            }

            await refresh()

            if action == "block" {
                tab = "blocked"
            }

            error = ""
            return true

        } catch {
            self.error = error.localizedDescription
            return false
        }
    }
}

// YHU_P3_MODEL_COMPLETE_20261120
