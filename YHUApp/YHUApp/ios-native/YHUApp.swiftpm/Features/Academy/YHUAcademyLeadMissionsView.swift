import SwiftUI

struct YHUAcademyLeadMissionsView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    private enum Area: String, CaseIterable, Identifiable {
        case leads = "Assigned", opportunities = "Opportunities", followUps = "Follow-ups", deals = "Deals", payouts = "Payouts"
        var id: String { rawValue }
        var key: String {
            switch self {
            case .leads: return "leads"
            case .opportunities: return "opportunityMissions"
            case .followUps: return "followUps"
            case .deals: return "deals"
            case .payouts: return "payouts"
            }
        }
    }

    private struct Item: Identifiable {
        let id: String
        let title: String
        let detail: String
        let status: String
        let source: String
        let version: String
        let canSubmit: Bool

        init?(record: [String: Any], area: Area) {
            let key = YHUDash.text(record, "id", "leadId", "followUpId", "dealId", "payoutId")
            let allowed = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
            guard !key.isEmpty, let safe = key.addingPercentEncoding(withAllowedCharacters: allowed),
                  safe != ".", safe != ".." else { return nil }
            id = safe
            let label = YHUDash.text(record, "title", "companyName", "leadName", "company", "name", "subject")
            title = label.isEmpty ? area.rawValue : label
            detail = YHUDash.text(record, "description", "academyMissionNeed", "notes", "note", "summary", "nextAction")
            source = YHUDash.text(record, "sourceDivision", "region", "ownerName")
            let assignment = YHUDash.text(record, "assignmentStatus")
            let phase = YHUDash.text(record, "assignmentStatus", "taskStatus", "pipelineStage", "status")
            let review = YHUDash.text(record, "reviewStatus")
            status = phase.isEmpty ? review : phase
            version = YHUDash.text(record, "updatedAt", "updated_at")
            let routed = record["routedFromAdmin"] as? Bool == true || !assignment.isEmpty
                || YHUDash.text(record, "sourceMethod").lowercased().hasPrefix("admin_routed_")
                || YHUDash.text(record, "callType").lowercased() == "opportunity_mission"
            let closed = ["submitted", "pending_review", "approved", "completed", "rejected"].contains(phase.lowercased())
                || ["pending_review", "approved", "completed", "rejected"].contains(review.lowercased())
            canSubmit = area == .leads && routed && !closed && !version.isEmpty
        }
    }

    @State private var area: Area = .leads
    @State private var rows: [Item] = []
    @State private var showing: Item?
    @State private var token: String?
    @State private var busy = false
    @State private var errorText = ""
    @State private var notice = ""

    var body: some View {
        List {
            Section {
                Picker("Workspace", selection: $area) {
                    ForEach(Area.allCases) { Text($0.rawValue).tag($0) }
                }
            }
            if !notice.isEmpty { Text(notice).foregroundColor(YHUTheme.accent) }
            if busy { ProgressView("Loading missions...") }
            if !errorText.isEmpty {
                Text(errorText).foregroundColor(YHUTheme.warning)
                Button(YHUNativeCopy.action(.retry, language: commonActionLanguage)) { Task { await load(area) } }
            } else if !busy && rows.isEmpty {
                YHUStaticText("Nothing to show yet.", key: "nothing to show yet.").foregroundColor(.secondary)
            }
            ForEach(rows) { item in
                VStack(alignment: .leading, spacing: 6) {
                    Text(item.title).font(YHUFont.text(.headline))
                    if !item.source.isEmpty { Text(item.source.capitalized).font(YHUFont.text(.caption)) }
                    if !item.status.isEmpty { Text(item.status.replacingOccurrences(of: "_", with: " ").capitalized).font(YHUFont.text(.caption)) }
                    if !item.detail.isEmpty { Text(item.detail) }
                    if item.canSubmit {
                        Button("Submit Completion Proof") { showing = item }.buttonStyle(.borderless)
                    }
                }
            }
        }
        .navigationTitle("Lead & Opportunity Missions")
        .navigationBarTitleDisplayMode(.inline)
        .task(id: area) { await load(area) }
        .refreshable { await load(area) }
        .sheet(item: $showing, onDismiss: { Task { await load(area) } }) { item in
            if let token {
                ProofForm(title: item.title, itemID: item.id, version: item.version, token: token) { notice = $0 }
            }
        }
    }

    @MainActor private func load(_ selection: Area) async {
        busy = true
        rows = []
        errorText = ""
        defer { if area == selection && !Task.isCancelled { busy = false } }
        do {
            if token == nil { token = try YHUKeychain.read() }
            guard let token else { errorText = "Sign in again to view missions."; return }
            let path = selection == .opportunities ? "/api/academy/opportunity-missions" : "/api/academy/lead-missions/workspace"
            let reply = try await YHUAPI.requestObject(path, expectedToken: token)
            guard area == selection, !Task.isCancelled else { return }
            guard reply["success"] as? Bool == true, let values = reply[selection.key] as? [[String: Any]] else {
                errorText = "Could not read missions."; return
            }
            var seen = Set<String>()
            rows = values.compactMap { Item(record: $0, area: selection) }.filter { seen.insert($0.id).inserted }
        } catch {
            if area == selection && !Task.isCancelled { errorText = error.localizedDescription }
        }
    }

    private struct ProofForm: View {
        @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
        @Environment(\.dismiss) private var dismiss
        @State private var proof = ""
        @State private var saving = false
        @State private var discard = false
        @State private var errorText = ""
        @State private var uncertain = false
        let title: String
        let itemID: String
        let version: String
        let token: String
        let onSubmitted: (String) -> Void
        private var clean: String { proof.trimmingCharacters(in: .whitespacesAndNewlines) }

        var body: some View {
            NavigationView {
                Form {
                    Section(header: Text(title)) {
                        Text("Describe what you completed and include any relevant proof.")
                        TextEditor(text: $proof).frame(minHeight: 120).accessibilityLabel("Completion proof").disabled(saving || uncertain)
                        if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
                    }
                }
                .navigationTitle("Completion Proof")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(YHUNativeCopy.action(.close, language: commonActionLanguage)) { if clean.isEmpty { dismiss() } else { discard = true } }.disabled(saving)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Submit") { Task { await submit() } }
                            .disabled(saving || uncertain || clean.isEmpty || clean.utf16.count > 2500)
                    }
                }
            }
            .navigationViewStyle(.stack)
            .interactiveDismissDisabled(!clean.isEmpty || saving)
            .confirmationDialog("Discard this draft?", isPresented: $discard, titleVisibility: .visible) {
                Button("Discard Draft", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
        }

        @MainActor private func submit() async {
            guard !saving, !uncertain, !clean.isEmpty, clean.utf16.count <= 2500 else { return }
            saving = true
            errorText = ""
            defer { saving = false }
            do {
                let reply = try await YHUAPI.requestObject("/api/academy/lead-missions/" + itemID + "/submit", method: "POST",
                    json: ["completionProof": clean, "expectedUpdatedAt": version], expectedToken: token)
                guard reply["success"] as? Bool == true, reply["lead"] is [String: Any] else {
                    uncertain = true
                    errorText = "Could not confirm submission. Close and refresh the assignment before trying again."
                    return
                }
                onSubmitted(reply["message"] as? String ?? "Submitted for review.")
                dismiss()
            } catch {
                let failure = error as NSError
                uncertain = failure.domain != "YHU" || !(400..<500).contains(failure.code) || failure.code == 409
                errorText = uncertain ? "Close and refresh the assignment to check its status." : error.localizedDescription
            }
        }
    }
}
