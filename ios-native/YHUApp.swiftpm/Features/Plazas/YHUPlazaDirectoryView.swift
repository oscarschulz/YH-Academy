import SwiftUI

struct YHUPlazaDirectoryView: View {
    private struct Member: Identifiable {
        let id: String
        let userID: String
        let name: String
        let label: String
        let record: [String: Any]

        init?(record: [String: Any]) {
            let key = YHUDash.text(record, "userId", "id")
            guard !key.isEmpty else { return nil }
            userID = key
            id = key
            name = YHUDash.text(record, "name", "username")
            label = YHUDash.text(record, "headline", "role")
            self.record = record
        }
    }

    private struct Chat: Identifiable { let id: String }
    @State private var members: [Member] = []
    @State private var cursor = ""
    @State private var loaded = false
    @State private var fullyLoaded = false
    @State private var busy = false
    @State private var editing = false
    @State private var recipient: Member?
    @State private var chat: Chat?
    @State private var pendingChat: Chat?
    @State private var notice = ""
    @State private var errorText = ""
    @State private var token: String?
    let currentUserId: String
    private var own: Member? { members.first { $0.userID == currentUserId } }

    var body: some View {
        List {
            Label("Plaza Members", systemImage: "person.2")
                .font(.subheadline.bold())
                .foregroundColor(YHUTheme.gold)
                .accessibilityAddTraits(.isHeader)
                .padding(12)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 12))
                .yhuCardLining(cornerRadius: 12)
                .listRowBackground(Color.clear)
            if busy { YHULoadingLogo(message: "Loading directory...") }
            if !notice.isEmpty { Text(notice).foregroundColor(YHUTheme.cyan) }
            if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            if !loaded && !busy { Text("Pull down to refresh the directory.").font(.footnote).foregroundColor(.secondary) }
            if loaded && !busy && members.isEmpty { Text("No members to show.") }
            ForEach(members) { member in
                VStack(alignment: .leading, spacing: 6) {
                    Text(member.name.isEmpty ? "Plaza member" : member.name).font(.headline)
                    if !member.label.isEmpty { Text(member.label).font(.subheadline) }
                    let region = YHUDash.text(member.record, "region")
                    if !region.isEmpty { Text(region).font(.caption).foregroundColor(.secondary) }
                    if member.userID != currentUserId && !currentUserId.isEmpty {
                        Button("Start Chat") { recipient = member }.buttonStyle(.borderless)
                    }
                }
            }
            if !cursor.isEmpty {
                Button("Load More") { Task { await load(more: true) } }.disabled(busy)
            }
        }
        .navigationTitle("Plaza Directory")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                if token != nil, !currentUserId.isEmpty, own != nil || fullyLoaded {
                    Button(own == nil ? "Add Profile" : "Edit Profile") { editing = true }.disabled(busy)
                }
            }
        }
        .task { await load() }
        .refreshable { await load() }
        .sheet(isPresented: $editing, onDismiss: { Task { await load() } }) {
            if let token {
                ProfileEditor(record: own?.record, token: token) { notice = $0 }
            }
        }
        .sheet(item: $recipient, onDismiss: { chat = pendingChat; pendingChat = nil }) { member in
            if let token {
                ChatComposer(member: member, token: token) { pendingChat = Chat(id: $0) }
            }
        }
        .sheet(item: $chat) { item in
            YHUBusinessChatsView(currentUserId: currentUserId, initialConversationID: item.id)
        }
    }

    @MainActor private func load(more: Bool = false) async {
        guard !busy, !more || !cursor.isEmpty else { return }
        busy = true
        errorText = ""
        defer { busy = false }
        do {
            if token == nil { token = try YHUKeychain.read() }
            guard let token else { errorText = "Sign in again to open the directory."; return }
            var parts = URLComponents()
            parts.path = "/api/plaza/directory"
            parts.queryItems = [URLQueryItem(name: "limit", value: "160")]
            if more { parts.queryItems?.append(URLQueryItem(name: "cursor", value: cursor)) }
            guard let route = parts.string else { return }
            let reply = try await YHUAPI.requestObject(route, expectedToken: token)
            guard reply["success"] as? Bool == true, let records = reply["directory"] as? [[String: Any]] else {
                errorText = "Could not read the directory."; return
            }
            var seen = Set<String>()
            let fresh = records.compactMap(Member.init(record:))
            members = ((more ? members : []) + fresh).filter { seen.insert($0.id).inserted }
            let next = YHUDash.text(reply, "nextCursor")
            let hasMore = reply["hasMore"] as? Bool == true
            fullyLoaded = !hasMore
            cursor = hasMore && (!more || next != cursor) ? next : ""
            loaded = true
        } catch {
            errorText = error.localizedDescription
        }
    }

    private struct ProfileEditor: View {
        @Environment(\.dismiss) private var dismiss
        @State private var role: String
        @State private var focus: String
        @State private var region: String
        @State private var availability: String
        @State private var mode: String
        @State private var marketplace: String
        @State private var lookingFor: String
        @State private var offers: String
        @State private var tags: String
        @State private var saving = false
        @State private var discard = false
        @State private var needsReload = false
        @State private var message = ""
        let record: [String: Any]?
        let token: String
        let onSaved: (String) -> Void

        init(record: [String: Any]?, token: String, onSaved: @escaping (String) -> Void) {
            self.record = record
            self.token = token
            self.onSaved = onSaved
            let row = record ?? [:]
            _role = State(initialValue: YHUDash.text(row, "role"))
            _focus = State(initialValue: YHUDash.text(row, "focus", "bio"))
            _region = State(initialValue: YHUDash.text(row, "region"))
            _availability = State(initialValue: YHUDash.text(row, "availability"))
            _mode = State(initialValue: YHUDash.text(row, "workMode"))
            _marketplace = State(initialValue: YHUDash.text(row, "marketplaceMode"))
            _lookingFor = State(initialValue: (row["lookingFor"] as? [String] ?? []).joined(separator: ", "))
            _offers = State(initialValue: (row["canOffer"] as? [String] ?? []).joined(separator: ", "))
            _tags = State(initialValue: (row["tags"] as? [String] ?? []).joined(separator: ", "))
        }

        private func clean(_ input: String) -> String { input.trimmingCharacters(in: .whitespacesAndNewlines) }
        private func items(_ input: String) -> [String] { input.components(separatedBy: ",").map(clean).filter { !$0.isEmpty } }
        private var valid: Bool {
            !clean(role).isEmpty && role.utf16.count <= 80 &&
            !clean(focus).isEmpty && focus.utf16.count <= 1500 &&
            region.utf16.count <= 120 && mode.utf16.count <= 80 &&
            availability.utf16.count <= 80 && marketplace.utf16.count <= 20
        }

        var body: some View {
            NavigationView {
                Form {
                    Section {
                        TextField("Role", text: $role)
                        TextField("Region", text: $region)
                        TextField("Availability", text: $availability)
                        TextField("Work mode", text: $mode)
                        TextField("Marketplace mode", text: $marketplace)
                        TextField("Looking for (comma separated)", text: $lookingFor)
                        TextField("Can offer (comma separated)", text: $offers)
                        TextField("Tags (comma separated)", text: $tags)
                        TextEditor(text: $focus).frame(minHeight: 100).accessibilityLabel("Focus")
                    }
                    .disabled(saving || needsReload)
                    if !message.isEmpty { Text(message).foregroundColor(YHUTheme.warning) }
                }
                .navigationTitle("Directory Profile")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { discard = true }.disabled(saving)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") { Task { await save() } }.disabled(!valid || saving || needsReload)
                    }
                }
            }
            .navigationViewStyle(.stack)
            .interactiveDismissDisabled()
            .confirmationDialog("Close without saving changes?", isPresented: $discard, titleVisibility: .visible) {
                Button("Close", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
        }

        @MainActor private func save() async {
            guard valid, !saving, !needsReload else { return }
            let existing = record ?? [:]
            let version = YHUDash.text(existing, "updatedAt")
            if record != nil && version.isEmpty {
                message = "Close and refresh the directory before editing."
                needsReload = true
                return
            }
            saving = true
            message = ""
            defer { saving = false }
            let payload: [String: Any] = [
                "expectedUpdatedAt": version, "role": clean(role), "focus": clean(focus),
                "region": clean(region), "availability": clean(availability), "workMode": clean(mode),
                "marketplaceMode": clean(marketplace), "lookingFor": items(lookingFor), "canOffer": items(offers),
                "tags": items(tags), "avatarUrl": YHUDash.text(existing, "avatarUrl", "avatar"),
                "name": YHUDash.text(existing, "name"), "headline": YHUDash.text(existing, "headline"),
                "bio": YHUDash.text(existing, "bio"),
                "skills": existing["skills"] as? [String] ?? [], "services": existing["services"] as? [String] ?? []
            ]
            do {
                let reply = try await YHUAPI.requestObject("/api/plaza/directory/profile", method: "POST",
                                                           json: payload, expectedToken: token)
                guard reply["success"] as? Bool == true, reply["profile"] is [String: Any] else {
                    needsReload = true
                    message = "Could not confirm the save. Close and refresh the directory."
                    return
                }
                onSaved("Directory profile saved.")
                dismiss()
            } catch {
                let failure = error as NSError
                needsReload = failure.domain != "YHU" || !(400..<500).contains(failure.code) || [409, 428].contains(failure.code)
                message = needsReload ? "Close and refresh the directory before retrying." : error.localizedDescription
            }
        }
    }

    private struct ChatComposer: View {
        @Environment(\.dismiss) private var dismiss
        @State private var draft = ""
        @State private var errorText = ""
        @State private var sending = false
        @State private var discard = false
        @State private var uncertain = false
        let member: Member
        let token: String
        let onOpened: (String) -> Void
        private var clean: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

        var body: some View {
            NavigationView {
                Form {
                    Section(header: Text(member.name)) {
                        TextEditor(text: $draft).frame(minHeight: 110).accessibilityLabel("First message")
                            .disabled(sending || uncertain)
                        if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
                    }
                }
                .navigationTitle("Start Business Chat")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Close") { if clean.isEmpty { dismiss() } else { discard = true } }.disabled(sending)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Send") { Task { await send() } }
                            .disabled(sending || uncertain || clean.isEmpty || clean.utf16.count > 1200)
                    }
                }
            }
            .navigationViewStyle(.stack)
            .interactiveDismissDisabled(!clean.isEmpty || sending)
            .confirmationDialog("Discard your message?", isPresented: $discard, titleVisibility: .visible) {
                Button("Discard", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
        }

        @MainActor private func send() async {
            let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
            guard !sending, !uncertain, !clean.isEmpty, clean.utf16.count <= 1200,
                  let target = member.userID.addingPercentEncoding(withAllowedCharacters: allowed),
                  !target.isEmpty, target != ".", target != ".." else { return }
            sending = true
            errorText = ""
            defer { sending = false }
            do {
                let reply = try await YHUAPI.requestObject("/api/plaza/messages/from-member/" + target, method: "POST",
                    json: ["message": clean], expectedToken: token)
                let chatID = YHUDash.text(YHUDash.object(reply["conversation"]), "id")
                guard reply["success"] as? Bool == true, !chatID.isEmpty else {
                    uncertain = true
                    errorText = "Could not confirm sending. Check Business Chats first."
                    return
                }
                onOpened(chatID)
                dismiss()
            } catch {
                let failure = error as NSError
                uncertain = failure.domain != "YHU" || !(400..<500).contains(failure.code)
                errorText = uncertain ? "Check Business Chats before sending again." : error.localizedDescription
            }
        }
    }
}
