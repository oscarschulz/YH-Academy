import SwiftUI

enum YHUAcademyWorkspace: Hashable, CaseIterable {
    case roadmap, missions, playbooks, community

    var configuration: YHUDivisionWorkspaceConfiguration {
        switch self {
        case .roadmap:
            return ("Roadmap", "map", "/api/academy/home", ["roadmapSteps", "missions"],
                    ["title", "name"], ["description", "summary", "instructions"],
                    [["status"], ["category"]])
        case .missions:
            return ("Missions", "target", "/api/academy/missions?scope=all", ["missions"],
                    ["title", "name"], ["description", "summary", "instructions"],
                    [["status", "missionStatus"], ["category", "type"]])
        case .playbooks:
            return ("Mission Playbooks", "book.closed", "/api/academy/mission-playbooks",
                    ["playbooks", "missionPlaybooks", "items", "data"], ["title", "name"],
                    ["description", "summary", "shortDescription"], [["objective", "goal"]])
        case .community:
            return ("Community", "person.3", "/api/academy/feed?limit=20&scope=global", ["posts"],
                    ["title"], ["body", "text", "content"], [["authorName", "author_name"]])
        }
    }
}

struct YHUAcademyJournal: Identifiable {
    let id: String
    let title: String
    let work: String
    let proof: String
    let reflection: String
    let status: String
    let feedback: String
    let instructions: String
    let objective: String
    let doneLooksLike: String
    let microActions: [String]
    let proofRequirement: String
    let reflectionPrompt: String

    init?(record: [String: Any]) {
        func text(_ key: String) -> String {
            (record[key] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        }
        guard !text("id").isEmpty else { return nil }
        id = text("id")
        title = text("title").isEmpty ? "Mission Journal" : text("title")
        work = text("workingNote")
        proof = text("proofNote").isEmpty ? text("completionNote") : text("proofNote")
        reflection = text("reflectionNote")
        status = text("status").lowercased()
        feedback = text("verificationFeedback")
        instructions = text("description")
        objective = text("missionObjective")
        doneLooksLike = text("doneLooksLike")
        microActions = record["microActions"] as? [String] ?? []
        proofRequirement = text("proofOfCompletion")
        reflectionPrompt = text("reflectionPrompt")
    }
}

struct YHUAcademyJournalView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss
    @State private var work: String
    @State private var proof: String
    @State private var reflection: String
    @State private var saved: [String: String]
    @State private var feedback: String
    @State private var completed: Bool
    @State private var missionStatus: String
    @State private var newStatus = ""
    @State private var statusReason = ""
    @State private var statusUncertain = false
    @State private var busy = false
    @State private var discard = false
    @State private var requestReview = false
    @State private var errorText = ""
    let entry: YHUAcademyJournal

    init(entry: YHUAcademyJournal) {
        self.entry = entry
        _work = State(initialValue: entry.work)
        _proof = State(initialValue: entry.proof)
        _reflection = State(initialValue: entry.reflection)
        _saved = State(initialValue: ["workingNote": entry.work, "proofNote": entry.proof,
                                      "reflectionNote": entry.reflection])
        _feedback = State(initialValue: entry.feedback)
        _completed = State(initialValue: entry.status == "completed")
        _missionStatus = State(initialValue: entry.status)
    }

    private var notes: [String: String] {
        ["workingNote": work.trimmingCharacters(in: .whitespacesAndNewlines),
         "proofNote": proof.trimmingCharacters(in: .whitespacesAndNewlines),
         "reflectionNote": reflection.trimmingCharacters(in: .whitespacesAndNewlines)]
    }

    private var dirty: Bool { !completed && (saved != notes || !newStatus.isEmpty || !statusReason.isEmpty) }
    private var cleanStatusReason: String { statusReason.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canChangeStatus: Bool {
        !completed && !busy && !statusUncertain && ["pending", "skipped", "stuck"].contains(newStatus)
            && newStatus != missionStatus && (newStatus == "pending" || !cleanStatusReason.isEmpty)
            && cleanStatusReason.utf16.count <= 1200
    }
    private var valid: Bool {
        notes.values.contains { !$0.isEmpty } && notes.values.allSatisfy { $0.utf16.count <= 3200 }
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text(entry.title)) {
                    if !entry.instructions.isEmpty { Text(entry.instructions) }
                    if !entry.objective.isEmpty { Text(entry.objective).font(YHUFont.text(.subheadline)) }
                    if !entry.doneLooksLike.isEmpty { Text("Completion: " + entry.doneLooksLike).font(YHUFont.text(.footnote)) }
                    ForEach(entry.microActions.indices, id: \.self) { index in Text("\(index + 1). \(entry.microActions[index])").font(YHUFont.text(.footnote)) }
                    if !entry.proofRequirement.isEmpty { Text("Evidence: " + entry.proofRequirement).font(YHUFont.text(.footnote)) }
                    if !entry.reflectionPrompt.isEmpty { Text(entry.reflectionPrompt).font(YHUFont.text(.footnote)) }
                    editor("Working note", $work)
                    editor("Proof of work", $proof)
                    editor("Reflection", $reflection)
                }
                if !feedback.isEmpty {
                    Section(header: Text("Academy review")) { Text(feedback) }
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
                if !completed {
                    Button("Save Journal") { Task { await submit(review: false) } }
                        .disabled(!valid || !dirty || busy)
                    Button("Request AI Review") { requestReview = true }
                        .disabled(!valid || busy)
                    Section(header: Text("Mission status")) {
                        Text(missionStatus.isEmpty ? "Pending" : missionStatus.capitalized)
                        Picker("Change to", selection: $newStatus) {
                            Text("Choose a status").tag("")
                            Text("Pending").tag("pending")
                            Text("Skipped").tag("skipped")
                            Text("Stuck").tag("stuck")
                        }.disabled(busy || statusUncertain)
                        if newStatus == "skipped" || newStatus == "stuck" {
                            TextField("Reason (required)", text: $statusReason).disabled(busy || statusUncertain)
                        }
                        Button("Update Status") { Task { await updateMissionStatus() } }.disabled(!canChangeStatus)
                    }
                }
            }
            .navigationTitle(completed ? "Completed Mission" : "Mission Journal")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        if dirty { discard = true } else { dismiss() }
                    }.disabled(busy)
                }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(dirty || busy)
        .confirmationDialog("Discard unsaved journal edits?", isPresented: $discard, titleVisibility: .visible) {
            Button("Discard Edits", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
        .alert("Submit this journal for AI review?", isPresented: $requestReview) {
            Button("Submit") { Task { await submit(review: true) } }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        } message: {
            YHUStaticText("Completed missions are locked once the Academy verifies them.", key: "completed missions are locked once the academy verifies them.")
        }
    }

    private func editor(_ title: String, _ value: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(title).font(YHUFont.text(.caption).bold())
            TextEditor(text: value).frame(minHeight: 70).disabled(completed || busy)
                .accessibilityLabel(title)
        }
    }

    @MainActor
    private func updateMissionStatus() async {
        guard canChangeStatus,
              let id = entry.id.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              id != ".", id != ".." else { return }
        let wanted = newStatus
        let reason = wanted == "pending" ? "" : cleanStatusReason
        busy = true
        defer { busy = false }
        errorText = ""
        do {
            let reply = try await YHUAPI.requestObject("/api/academy/missions/\(id)/status", method: "POST",
                                                       json: ["status": wanted, "note": reason])
            let mission = reply["mission"] as? [String: Any] ?? [:]
            let confirmed = (mission["status"] as? String ?? reply["status"] as? String ?? "").lowercased()
            guard reply["success"] as? Bool == true, confirmed == wanted else {
                statusUncertain = true
                errorText = "Could not confirm the status. Close and reopen this mission before retrying."
                return
            }
            missionStatus = confirmed
            newStatus = ""
            statusReason = ""
        } catch {
            let problem = error as NSError
            statusUncertain = problem.domain != "YHU" || !(400..<500).contains(problem.code)
            errorText = statusUncertain ? "Could not confirm the status. Close and reopen this mission before retrying." : error.localizedDescription
        }
    }

    @MainActor
    private func submit(review: Bool) async {
        guard valid, !busy, !completed,
              let id = entry.id.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              id != ".", id != ".." else { return }
        busy = true
        defer { busy = false }
        errorText = ""
        let payload = notes
        do {
            let suffix = review ? "complete" : "journal"
            let reply = try await YHUAPI.requestObject("/api/academy/missions/\(id)/\(suffix)",
                                                       method: review ? "POST" : "PATCH", json: payload, timeout: review ? 120 : 30)
            guard reply["success"] as? Bool == true else {
                errorText = "Could not confirm what was saved. Check the Roadmap before retrying."
                return
            }
            saved = payload
            let verification = reply["verification"] as? [String: Any] ?? [:]
            completed = review && reply["approved"] as? Bool == true
            let status = verification["status"] as? String ?? ""
            feedback = (verification["feedback"] as? String).flatMap { $0.isEmpty ? nil : $0 }
                ?? (completed ? "Verified and completed." : review
                    ? (status == "review_delayed" ? "Review delayed. Try again later." : "Not marked complete. Check the Roadmap for review status.")
                    : "Journal saved.")
        } catch {
            errorText = error.localizedDescription
        }
    }
}


struct YHUAcademyCommunityPost: Identifiable {
    let id: String
    let author: String
    let body: String
    let canTranslate: Bool
    let liked: Bool
    let canEdit: Bool
    let canDelete: Bool

    init?(record: [String: Any]) {
        let rawID = YHUDash.text(record, "id", "postId", "_id")
        guard !rawID.isEmpty,
              let id = rawID.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              id != ".", id != ".." else { return nil }
        self.id = id
        canTranslate = YHUDash.text(record, "feedScope", "feed_scope") == "global" &&
            YHUDash.text(record, "audience") == "global" &&
            ["academy", "global", "public"].contains(YHUDash.text(record, "visibility")) &&
            (record["share"] == nil || record["share"] is NSNull)
        canEdit = record["can_edit"] as? Bool == true
        canDelete = record["can_delete"] as? Bool == true
        author = YHUDash.text(record, "display_name", "displayName", "fullName", "full_name", "username", "authorName")
        body = YHUDash.text(record, "body", "text", "content")
        liked = ["liked", "isLiked", "likedByMe", "liked_by_me"].contains { record[$0] as? Bool == true }
    }

    var route: String { "/api/academy/feed/posts/\(id)" }
}

struct YHUAcademyCommunityPostView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss
    @State private var liked: Bool
    @State private var postBody: String
    @State private var actionTarget: YHUAcademyCommunityPost?
    @State private var editDraft = ""
    @State private var showingEditor = false
    @State private var targetIsPost = false
    @State private var confirmingDelete = false
    @State private var mutating = false
    @State private var boundToken: String?
    @State private var comments: [YHUAcademyCommunityPost] = []
    @State private var draft = ""
    @State private var loading = true
    @State private var commentsInFlight = false
    @State private var sending = false
    @State private var liking = false
    @State private var discard = false
    @State private var ambiguous = false
    @State private var errorText = ""
    let post: YHUAcademyCommunityPost

    init(post: YHUAcademyCommunityPost) {
        self.post = post
        _liked = State(initialValue: post.liked)
        _postBody = State(initialValue: post.body)
    }

    private var trimmedDraft: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        NavigationView {
            List {
                Section(header: Text(post.author.isEmpty ? "Academy Member" : post.author)) {
                    if !postBody.isEmpty {
                        if post.canTranslate {
                            YHUPublishedPostTranslation(postID: post.id, title: "", detail: postBody, academy: true)
                                .id([post.id, postBody])
                        } else { Text(postBody) }
                    }
                    managementActions(for: post, body: postBody, isPost: true)
                    Button {
                        Task { await changeLike() }
                    } label: {
                        Label(liked ? "Unlike" : "Like", systemImage: liked ? "heart.fill" : "heart")
                    }
                    .disabled(liking || mutating || boundToken == nil)
                }
                Section(header: Text("Comments")) {
                    if loading {
                        ProgressView()
                    } else if comments.isEmpty && errorText.isEmpty {
                        YHUStaticText("No comments yet.", key: "no comments yet.")
                    }
                    ForEach(comments) { comment in
                        VStack(alignment: .leading, spacing: 6) {
                            Text(comment.author.isEmpty ? "Academy Member" : comment.author).font(YHUFont.text(.caption).bold())
                            Text(comment.body)
                            managementActions(for: comment, body: comment.body, isPost: false)
                        }
                    }
                    TextEditor(text: $draft)
                        .frame(minHeight: 80)
                        .accessibilityLabel("Write a comment")
                        .disabled(sending || ambiguous)
                    Button(sending ? "Posting…" : "Post Comment") { Task { await submitComment() } }
                        .disabled(sending || commentsInFlight || mutating || boundToken == nil || ambiguous || trimmedDraft.isEmpty || trimmedDraft.utf16.count > 1200)
                }
                if showingEditor {
                    Section(header: Text("Edit text")) {
                        TextEditor(text: $editDraft)
                            .frame(minHeight: 100)
                            .accessibilityLabel("Edit text")
                            .disabled(mutating)
                        Button("Save Changes") { Task { await mutate(delete: false) } }
                            .disabled(mutating || editDraft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                        Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) { showingEditor = false }.disabled(mutating)
                    }
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            }
            .refreshable { await loadComments() }
            .navigationTitle("Community Post")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        if trimmedDraft.isEmpty { dismiss() } else { discard = true }
                    }.disabled(sending || liking || mutating || showingEditor)
                }
            }
        }
        .navigationViewStyle(.stack)
        .task {
            boundToken = try? YHUKeychain.read()
            await loadComments()
        }
        .interactiveDismissDisabled(!trimmedDraft.isEmpty || sending || liking || mutating || showingEditor)
        .confirmationDialog("Delete this permanently?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await mutate(delete: true) } }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        }
        .confirmationDialog("Discard your comment draft?", isPresented: $discard, titleVisibility: .visible) {
            Button("Discard Draft", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func managementActions(for item: YHUAcademyCommunityPost, body: String, isPost: Bool) -> some View {
        if item.canEdit || item.canDelete {
            Menu {
                if item.canEdit {
                    Button("Edit") { actionTarget = item; targetIsPost = isPost; editDraft = body; showingEditor = true }
                }
                if item.canDelete {
                    Button("Delete", role: .destructive) { actionTarget = item; targetIsPost = isPost; confirmingDelete = true }
                }
            } label: {
                Label("Manage", systemImage: "ellipsis.circle")
            }
            .buttonStyle(.borderless)
            .disabled(mutating || sending || liking || commentsInFlight || boundToken == nil)
        }
    }

    @MainActor
    private func mutate(delete: Bool) async {
        guard !mutating, !sending, !liking, !commentsInFlight,
              let item = actionTarget, let token = boundToken,
              delete ? item.canDelete : item.canEdit else { return }
        let isPost = targetIsPost
        let value = editDraft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard delete || (!value.isEmpty && value.utf16.count <= (isPost ? 5000 : 1200)) else {
            errorText = "Enter text within the allowed length."
            return
        }
        mutating = true
        errorText = ""
        defer { mutating = false }
        do {
            let route = isPost ? post.route : post.route + "/comments/" + item.id
            let result = try await YHUAPI.requestObject(route, method: delete ? "DELETE" : "PATCH",
                                                       json: delete ? nil : ["body": value], expectedToken: token)
            guard result["success"] as? Bool == true else {
                errorText = "Could not confirm the change. Reopen the post to check."
                return
            }
            showingEditor = false
            if delete && isPost {
                dismiss()
            } else if isPost {
                guard let record = result["post"] as? [String: Any],
                      let updated = YHUAcademyCommunityPost(record: record), updated.id == item.id else {
                    errorText = "The post changed. Reopen it to see the saved text."
                    return
                }
                postBody = updated.body
            } else if delete {
                comments.removeAll { $0.id == item.id }
            } else if let record = result["comment"] as? [String: Any],
                      let updated = YHUAcademyCommunityPost(record: record), updated.id == item.id,
                      let index = comments.firstIndex(where: { $0.id == item.id }) {
                comments[index] = updated
            } else {
                errorText = "Refresh comments to see the saved text."
            }
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func loadComments() async {
        guard !commentsInFlight, !sending, !mutating, let token = boundToken else { loading = false; return }
        commentsInFlight = true
        defer { commentsInFlight = false; loading = false }
        do {
            let result = try await YHUAPI.requestObject(post.route + "/comments", expectedToken: token)
            guard let records = result["comments"] as? [[String: Any]] else {
                errorText = "Could not read comments from the server."
                return
            }
            var seen = Set<String>()
            comments = records.compactMap(YHUAcademyCommunityPost.init(record:))
                .filter { seen.insert($0.id).inserted }
            if !ambiguous { errorText = "" }
        } catch {
            if !Task.isCancelled { errorText = error.localizedDescription }
        }
    }

    @MainActor
    private func changeLike() async {
        guard !liking, !mutating, let token = boundToken else { return }
        liking = true
        defer { liking = false }
        do {
            let result = try await YHUAPI.requestObject(post.route + "/like", method: "POST", json: ["liked": !liked], expectedToken: token)
            if let verified = result["liked"] as? Bool ?? result["isLiked"] as? Bool {
                liked = verified
            } else {
                errorText = "Could not confirm the like. Reopen the post to check."
            }
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func submitComment() async {
        let body = trimmedDraft
        guard !sending, !commentsInFlight, !mutating, !ambiguous, let token = boundToken, !body.isEmpty, body.utf16.count <= 1200 else { return }
        sending = true
        errorText = ""
        do {
            let result = try await YHUAPI.requestObject(post.route + "/comments", method: "POST",
                                                        json: ["body": body, "parentCommentId": ""], expectedToken: token)
            if result["success"] as? Bool == true, (result["comment"] as? [String: Any]) != nil {
                draft = ""
            } else {
                ambiguous = true
            }
        } catch {
            let detail = error as NSError
            ambiguous = detail.domain != "YHU" || !(400..<500).contains(detail.code)
            errorText = error.localizedDescription
        }
        sending = false
        if ambiguous {
            errorText = "Could not confirm the comment. Refresh to check before reposting."
        } else if draft.isEmpty {
            await loadComments()
        }
    }
}


struct YHUAcademyCheckInView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss
    @State private var energy = 7
    @State private var mood = 7
    @State private var discipline = 7
    @State private var completedToday = true
    @State private var completed = ""
    @State private var focus = ""
    @State private var blocker = ""
    @State private var avoidance = ""
    @State private var reflection = ""
    @State private var correction = ""
    @State private var busy = false
    @State private var uncertain = false
    @State private var discard = false
    @State private var errorText = ""
    let missionSignals: [String: Int]
    let onSaved: (String) -> Void

    init(missionSignals: [String: Int], onSaved: @escaping (String) -> Void) {
        self.missionSignals = missionSignals
        self.onSaved = onSaved
    }

    private func clean(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var dirty: Bool {
        energy != 7 || mood != 7 || discipline != 7 || !completedToday
            || [completed, focus, blocker, avoidance, reflection, correction].contains { !$0.isEmpty }
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("Today")) {
                    Stepper("Energy: \(energy)/10", value: $energy, in: 0...10)
                    Stepper("Mood: \(mood)/10", value: $mood, in: 0...10)
                    Stepper("Discipline: \(discipline)/10", value: $discipline, in: 0...10)
                    Toggle("Completed today's focus", isOn: $completedToday)
                    field("What did you complete? (required)", $completed)
                    field("Tomorrow's focus (required)", $focus)
                }
                Section(header: Text("Reflection")) {
                    field("Blocker", $blocker)
                    field("Habit you avoided", $avoidance)
                    field("What did you learn?", $reflection)
                    field("What will you change tomorrow?", $correction)
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            }
            .disabled(busy || uncertain)
            .navigationTitle("Daily Check-In")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage)) { if dirty { discard = true } else { dismiss() } }.disabled(busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(busy ? "Saving…" : "Save") { Task { await save() } }
                        .disabled(busy || uncertain || clean(completed).isEmpty || clean(focus).isEmpty)
                }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(dirty || busy)
        .confirmationDialog("Discard today's check-in draft?", isPresented: $discard, titleVisibility: .visible) {
            Button("Discard Draft", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
    }

    private func field(_ label: String, _ binding: Binding<String>) -> some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(label).font(YHUFont.text(.caption).bold())
            TextEditor(text: binding).frame(minHeight: 65).accessibilityLabel(label)
        }
    }

    @MainActor
    private func save() async {
        guard !busy, !uncertain, !clean(completed).isEmpty, !clean(focus).isEmpty else { return }
        busy = true
        defer { busy = false }
        errorText = ""
        do {
            let reply = try await YHUAPI.requestObject("/api/academy/checkin", method: "POST", json: [
                "energyScore": energy, "moodScore": mood, "disciplineScore": discipline,
                "completedToday": completedToday, "completedSummary": clean(completed),
                "tomorrowFocus": clean(focus), "blockerText": clean(blocker),
                "badHabitAvoided": !clean(avoidance).isEmpty, "avoidanceNote": clean(avoidance),
                "reflectionText": clean(reflection), "correctionForTomorrow": clean(correction),
                "missionSignals": missionSignals
            ])
            guard reply["success"] as? Bool == true else {
                uncertain = true
                errorText = "Could not confirm the check-in. Refresh the Roadmap before retrying."
                return
            }
            let xp = YHUDash.number(YHUDash.object(reply["xp"]), "awarded") ?? 0
            onSaved(xp > 0 ? "Check-in saved. +\(xp) XP" : "Check-in saved.")
            dismiss()
        } catch {
            let detail = error as NSError
            uncertain = detail.domain != "YHU" || !(400..<500).contains(detail.code)
            errorText = uncertain ? "Could not confirm the check-in. Refresh the Roadmap before retrying." : error.localizedDescription
        }
    }
}


struct YHUAcademyQuestsView: View {
    private struct Quest: Identifiable {
        let id: String
        let title: String
        let status: String
        let progress: Int
        let target: Int

        init?(row: [String: Any]) {
            let id = YHUDash.text(row, "id", "questId")
            guard !id.isEmpty else { return nil }
            self.id = id
            title = YHUDash.text(row, "title", "name")
            status = YHUDash.text(row, "status").lowercased()
            progress = max(0, YHUDash.number(row, "progress") ?? 0)
            target = max(1, YHUDash.number(row, "target") ?? 1)
        }
    }

    @State private var daily: [Quest] = []
    @State private var weekly: [Quest] = []
    @State private var loading = false
    @State private var loaded = false
    @State private var claiming: String?
    @State private var reloadRequired = false
    @State private var errorText = ""
    @State private var message = ""

    var body: some View {
        List {
            if loading { ProgressView() }
            if !errorText.isEmpty {
                Text(errorText).foregroundColor(YHUTheme.warning)
                Button("Reload quests") { Task { await load() } }.disabled(loading || claiming != nil)
            }
            if !message.isEmpty { Text(message) }
            if loaded {
                questSection("Daily", daily)
                questSection("Weekly", weekly)
            }
        }
        .navigationTitle("Academy Quests")
        .task { await load() }
        .refreshable { await load() }
    }

    private func questSection(_ title: String, _ quests: [Quest]) -> some View {
        Section(header: Text(title)) {
            if quests.isEmpty { Text("No quests right now.").foregroundColor(.secondary) }
            ForEach(quests) { quest in
                VStack(alignment: .leading, spacing: 6) {
                    Text(quest.title.isEmpty ? "Quest" : quest.title).font(YHUFont.text(.headline))
                    Text("\(quest.progress) / \(quest.target)").foregroundColor(.secondary)
                    if quest.status == "completed_unclaimed" {
                        Button(claiming == quest.id ? "Claiming…" : "Claim reward") {
                            Task { await claim(quest) }
                        }
                        .disabled(loading || claiming != nil || reloadRequired)
                    } else if quest.status == "claimed" {
                        Label("Claimed", systemImage: "checkmark")
                    }
                }
            }
        }
    }

    @MainActor
    private func load() async {
        guard !loading, claiming == nil else { return }
        loading = true
        errorText = ""
        defer { loading = false }
        do {
            let reply = try await YHUAPI.requestObject("/api/academy/champions")
            let quests = reply["quests"] as? [String: Any] ?? [:]
            guard reply["success"] as? Bool == true,
                  let dailyRows = quests["daily"] as? [[String: Any]],
                  let weeklyRows = quests["weekly"] as? [[String: Any]] else {
                errorText = "Could not confirm the quest list."
                return
            }
            daily = uniqueQuests(dailyRows)
            weekly = uniqueQuests(weeklyRows)
            loaded = true
            reloadRequired = false
        } catch {
            if !Task.isCancelled { errorText = error.localizedDescription }
        }
    }

    private func uniqueQuests(_ rows: [[String: Any]]) -> [Quest] {
        var seen = Set<String>()
        return rows.compactMap(Quest.init(row:)).filter { seen.insert($0.id).inserted }
    }

    @MainActor
    private func claim(_ quest: Quest) async {
        guard !loading, claiming == nil, !reloadRequired, quest.status == "completed_unclaimed",
              let id = quest.id.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              id != ".", id != ".." else { return }
        claiming = quest.id
        message = ""
        errorText = ""
        do {
            let reply = try await YHUAPI.requestObject("/api/academy/quests/\(id)/claim", method: "POST")
            if reply["success"] as? Bool == true {
                message = "Reward claimed. Updating quests…"
                reloadRequired = true
                claiming = nil
                await load()
                if !reloadRequired { message = "Reward claimed." }
                return
            }
            errorText = "Claim not confirmed. Reload before retrying."
        } catch {
            errorText = error.localizedDescription + " Reload before retrying."
        }
        reloadRequired = true
        claiming = nil
    }
}
