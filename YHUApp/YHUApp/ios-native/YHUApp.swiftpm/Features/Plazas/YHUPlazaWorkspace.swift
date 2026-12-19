import SwiftUI

enum YHUPlazaWorkspace: Hashable, CaseIterable {
    case feed, regions, opportunities, meetups, plazaDirectory, plazaBridge, plazaRequests

    var configuration: YHUDivisionWorkspaceConfiguration {
        switch self {
        case .feed:
            return ("Plaza Feed", "text.bubble", "/api/plaza/feed?limit=60", ["feed"],
                    ["title"], ["text", "body"], [["authorName", "member"], ["region"]])
        case .regions:
            return ("Regions", "globe", "/api/plaza/regions?limit=80", ["regions"],
                    ["label", "title", "name", "region"], ["text", "description", "summary"],
                    [["continent"], ["network"]])
        case .opportunities:
            return ("Opportunities", "briefcase", "/api/plaza/opportunities?limit=80",
                    ["opportunities"], ["title"], ["text", "description"],
                    [["type"], ["region"], ["status", "opportunityStatus"]])
        case .meetups:
            return ("Meetups", "calendar", "/api/plaza/meetups?limit=120", ["meetups"],
                    ["title"], ["description", "text"], [["region"], ["location"], ["format"]])
        case .plazaDirectory:
            return ("Plaza Directory", "person.2", "/api/plaza/directory?limit=80", ["directory"],
                    ["displayName", "fullName", "name", "username"], ["canOffer", "can_offer"],
                    [["roleTrack", "role", "headline"], ["region"]])
        case .plazaBridge:
            return ("Bridge", "point.3.connected.trianglepath.dotted", "/api/plaza/bridge?limit=60",
                    ["bridge"], ["title", "name"], ["description", "text", "summary"], [["type"], ["region"], ["status"]])
        case .plazaRequests:
            return ("Plaza Requests", "tray", "/api/plaza/requests?limit=100", ["requests"],
                    ["title", "objective", "subject"], ["message", "description", "text"], [["status"], ["type"], ["region"]])
        }
    }
}


struct YHUPlazaOwnedRequest: Identifiable {
    let id: String
    let version: String
    let title: String
    let message: String
    let status: String

    init?(record: [String: Any]) {
        let value = YHUDash.text(record, "id")
        let revision = YHUDash.text(record, "updatedAt")
        guard record["isOwner"] as? Bool == true, !revision.isEmpty, !value.isEmpty,
              let encoded = value.addingPercentEncoding(withAllowedCharacters:
                CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              encoded != ".", encoded != ".." else { return nil }
        id = encoded
        version = revision
        title = YHUDash.text(record, "title", "objective")
        message = YHUDash.text(record, "message", "description")
        status = YHUDash.text(record, "status")
    }

    var route: String { "/api/plaza/requests/\(id)" }
}

struct YHUPlazaOwnedRequestView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss
    @State private var action: Action?
    @State private var working = false
    @State private var needsReload = false
    @State private var errorText = ""
    @State private var draftTitle: String
    @State private var draftMessage: String
    @State private var discard = false

    let request: YHUPlazaOwnedRequest
    let onUpdated: (String) -> Void

    init(request: YHUPlazaOwnedRequest, onUpdated: @escaping (String) -> Void) {
        self.request = request
        self.onUpdated = onUpdated
        _draftTitle = State(initialValue: request.title)
        _draftMessage = State(initialValue: request.message)
    }

    private var isDraft: Bool { request.status.lowercased() == "draft" }
    private var dirty: Bool { isDraft && (draftTitle != request.title || draftMessage != request.message) }

    private enum Action {
        case save, submit, delete
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text(request.status.isEmpty ? "Request" : request.status)) {
                    if isDraft {
                        TextField("Title", text: $draftTitle).disabled(working || needsReload)
                        TextEditor(text: $draftMessage).frame(minHeight: 80).accessibilityLabel("Request message")
                            .disabled(working || needsReload)
                    } else {
                        Text(request.title.isEmpty ? "Plaza Request" : request.title).font(YHUFont.text(.headline))
                        if !request.message.isEmpty { Text(request.message) }
                    }
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
                if isDraft && dirty {
                    Button("Save Draft Changes") { Task { await update(.save) } }
                        .disabled(working || needsReload || draftTitle.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || draftTitle.utf16.count > 120 || draftMessage.utf16.count > 1200)
                }
                if isDraft && !request.message.isEmpty {
                    Button("Submit Draft for Review") { action = .submit }
                        .disabled(working || needsReload || dirty)
                }
                Button("Delete Request", role: .destructive) { action = .delete }
                    .disabled(working || needsReload)
            }
            .navigationTitle("Plaza Request")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) { if dirty { discard = true } else { dismiss() } }.disabled(working)
                }
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(working || dirty)
        .alert("Discard unsaved draft changes?", isPresented: $discard) {
            Button("Discard Changes", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
        .confirmationDialog(action == .delete ? "Delete this request?" : "Submit this request for review?",
                            isPresented: Binding(get: { action != nil }, set: { if !$0 { action = nil } }),
                            titleVisibility: .visible) {
            if action == .delete {
                Button("Delete Request", role: .destructive) { Task { await update(.delete) } }
            } else {
                Button("Submit for Review") { Task { await update(.submit) } }
            }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        }
    }

    @MainActor
    private func update(_ action: Action) async {
        guard !working, !needsReload,
              action == .delete || (isDraft && ((action == .save && dirty) || (!dirty && !request.message.isEmpty))) else { return }
        working = true
        defer { working = false }
        errorText = ""
        var payload = ["expectedUpdatedAt": request.version]
        let deleting = action == .delete
        if deleting { payload["reason"] = "Deleted from My Requests." }
        else if action == .save {
            let title = draftTitle.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !title.isEmpty, title.utf16.count <= 120, draftMessage.utf16.count <= 1200 else { return }
            payload["title"] = title
            payload["objective"] = title
            payload["message"] = draftMessage.trimmingCharacters(in: .whitespacesAndNewlines)
        } else { payload["status"] = "Submitted" }
        do {
            let reply = try await YHUAPI.requestObject(request.route + (action == .submit ? "/status" : ""),
                                                       method: deleting ? "DELETE" : "PATCH", json: payload)
            guard reply["success"] as? Bool == true else {
                needsReload = true
                errorText = "Could not confirm the change. Close this request and refresh."
                return
            }
            onUpdated(deleting ? "Plaza request deleted." : action == .save ? "Plaza draft updated." : "Plaza request submitted for review.")
            dismiss()
        } catch {
            let detail = error as NSError
            needsReload = detail.domain != "YHU" || [0, 404, 409, 412, 428].contains(detail.code) || detail.code >= 500
            errorText = needsReload ? "Could not confirm the change. Close this request and refresh." : error.localizedDescription
        }
    }
}


struct YHUPlazaOpportunityFields: Equatable {
    static let types = ["Opportunity", "Job Opportunity", "Hire Talent", "Get Hired", "Operator Bounty", "Hiring",
                        "Collaboration", "Partnership", "Introduction", "Service Listing", "Service Request",
                        "Project Opening", "Regional Support"]
    static let economyModes = ["not_sure", "free", "paid", "commission", "revenue_share", "bounty", "equity"]
    static let escalationModes = ["none", "academy_payout_signal", "federation_candidate", "federation_paid_intro"]
    static let priceTypes = ["custom_quote", "fixed", "hourly", "package", "commission"]
    static let providerTypes = ["plaza_provider", "academy_member", "federation_member", "agency_team"]

    var economy = "not_sure"
    var escalation = "none"
    var budgetMin = ""
    var budgetMax = ""
    var commission = ""
    var note = ""
    var serviceCategory = ""
    var servicePriceType = "custom_quote"
    var serviceProviderType = "plaza_provider"
    var serviceTags = ""
    var deliveryTime = ""
    var outcome = ""
    var requirements = ""

    static func amount(_ value: String) -> Double? {
        let clean = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.isEmpty { return 0 }
        let decimal = Locale.current.decimalSeparator ?? "."
        let normalized = decimal == "." ? clean : clean.replacingOccurrences(of: decimal, with: ".")
        let segments = normalized.split(separator: ".", omittingEmptySubsequences: false)
        guard segments.count <= 2, normalized.utf8.count <= 18,
              segments.allSatisfy({ $0.utf8.allSatisfy { (48...57).contains($0) } }),
              let amount = Double(normalized), amount.isFinite, amount >= 0 else { return nil }
        return amount
    }

    func valid(currency: String) -> Bool {
        guard let min = Self.amount(budgetMin), let max = Self.amount(budgetMax),
              let rate = Self.amount(commission), rate <= 100,
              min <= max || budgetMax.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
              currency.utf8.count == 3, currency.utf8.allSatisfy({ (65...90).contains($0) }) else { return false }
        return note.utf16.count <= 1000 && serviceCategory.utf16.count <= 120
    }

    func payload(currency: String, isService: Bool) -> [String: Any] {
        let clean: (String) -> String = { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
        var json: [String: Any] = [
            "economyMode": economy, "currency": currency,
            "budgetMin": Self.amount(budgetMin) ?? 0, "budgetMax": Self.amount(budgetMax) ?? 0,
            "commissionRate": Self.amount(commission) ?? 0,
            "federationEscalation": escalation, "monetizationNote": clean(note)
        ]
        if isService {
            json["serviceCategory"] = clean(serviceCategory)
            json["servicePriceType"] = servicePriceType
            json["serviceProviderType"] = serviceProviderType
            json["serviceTags"] = clean(serviceTags)
            json["serviceDeliveryTime"] = clean(deliveryTime)
            json["serviceOutcome"] = clean(outcome)
            json["serviceRequirements"] = clean(requirements)
        }
        return json
    }
}

struct YHUPlazaOpportunityForm: View {
    @Binding var fields: YHUPlazaOpportunityFields
    @Binding var currency: String
    let isService: Bool

    var body: some View {
        Section(header: YHUStaticText("Opportunity details", key: "opportunity details")) {
            picker("Compensation", selection: $fields.economy, options: YHUPlazaOpportunityFields.economyModes)
            TextField("Currency code", text: $currency)
            TextField("Minimum budget (optional)", text: $fields.budgetMin).keyboardType(.decimalPad)
            TextField("Maximum budget (optional)", text: $fields.budgetMax).keyboardType(.decimalPad)
            TextField("Commission % (optional)", text: $fields.commission).keyboardType(.decimalPad)
            picker("Escalation", selection: $fields.escalation, options: YHUPlazaOpportunityFields.escalationModes)
            TextField("Monetization note (optional)", text: $fields.note)
            if isService {
                TextField("Service category", text: $fields.serviceCategory)
                picker("Price type", selection: $fields.servicePriceType, options: YHUPlazaOpportunityFields.priceTypes)
                picker("Provider type", selection: $fields.serviceProviderType, options: YHUPlazaOpportunityFields.providerTypes)
                TextField("Service tags", text: $fields.serviceTags)
                TextField("Delivery time", text: $fields.deliveryTime)
                TextField("Expected outcome", text: $fields.outcome)
                TextField("Requirements", text: $fields.requirements)
            }
        }
    }

    private func picker(_ title: String, selection: Binding<String>, options: [String]) -> some View {
        Picker(title, selection: selection) {
            ForEach(options, id: \.self) {
                Text($0.replacingOccurrences(of: "_", with: " ").capitalized).tag($0)
            }
        }
    }
}


struct YHUPlazaPatronView: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    private static let statusRoute = "/api/plaza/patron-application-status"
    private struct Region: Identifiable {
        let id: String
        let label: String
        let continent: String
        let network: String

        init?(record: [String: Any]) {
            let key = YHUDash.text(record, "id", "regionId", "region_id")
            let title = YHUDash.text(record, "label", "title", "name", "region")
            guard !key.isEmpty, !title.isEmpty else { return nil }
            id = key
            label = title
            continent = YHUDash.text(record, "continent")
            network = YHUDash.text(record, "network")
        }
    }

    @State private var regions: [Region] = []
    @State private var regionID = ""
    @State private var role = "Regional Patron"
    @State private var name = ""
    @State private var city = ""
    @State private var country = ""
    @State private var handle = ""
    @State private var experience = ""
    @State private var plan = ""
    @State private var meetups = ""
    @State private var proof = ""
    @State private var reason = ""
    @State private var status = ""
    @State private var hasApplication = false
    @State private var checked = false
    @State private var loading = false
    @State private var saving = false
    @State private var confirm = false
    @State private var errorText = ""

    private func clean(_ s: String) -> String { s.trimmingCharacters(in: .whitespacesAndNewlines) }

    private var eligible: Bool {
        checked && !hasApplication && !saving && !loading && regions.contains { $0.id == regionID }
            && !clean(name).isEmpty && !clean(experience).isEmpty && !clean(plan).isEmpty && !clean(reason).isEmpty
    }

    var body: some View {
        Form {
            if loading { ProgressView("Checking Patron status…") }
            if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            if hasApplication {
                Section(header: YHUStaticText("Application status", key: "application status")) {
                    Text(status.isEmpty ? "Application on file" : status.replacingOccurrences(of: "_", with: " ").capitalized)
                    Text("This is the same status shown by YHU on the web.").font(YHUFont.text(.footnote))
                }
            } else if checked {
                Section(header: YHUStaticText("Apply to lead a Plaza", key: "apply to lead a plaza")) {
                    Picker("Region", selection: $regionID) {
                        Text("Select a region").tag("")
                        ForEach(regions) { Text($0.label).tag($0.id) }
                    }
                    TextField("Preferred role", text: $role)
                    TextField("Full name", text: $name)
                    TextField("Base city", text: $city)
                    TextField("Country", text: $country)
                    TextField("Communication handle", text: $handle)
                    TextField("Leadership experience", text: $experience)
                    TextField("Plaza plan", text: $plan)
                    TextField("Meetup plan", text: $meetups)
                    TextField("Proof link", text: $proof).keyboardType(.URL)
                    TextField("Why should you lead this Plaza?", text: $reason)
                    Button("Submit for admin review") { confirm = true }.disabled(!eligible)
                }
                .disabled(saving)
            } else if !loading {
                Button("Check Application Status") { Task { await reload() } }.disabled(saving)
            }
        }
        .navigationTitle("Plaza Patron")
        .task { await reload() }
        .refreshable { await reload() }
        .alert("Submit your Patron application?", isPresented: $confirm) {
            Button("Submit") { Task { await submit() } }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        }
    }

    @MainActor
    private func reload() async {
        guard !loading, !saving else { return }
        loading = true
        checked = false
        errorText = ""
        defer { loading = false }
        do {
            let application = try await YHUAPI.requestObject(Self.statusRoute)
            guard application["success"] as? Bool == true, let exists = application["hasApplication"] as? Bool else {
                errorText = "The server did not confirm your application status."
                return
            }
            hasApplication = exists
            status = YHUDash.text(application, "status")
            if !exists {
                let response = try await YHUAPI.requestObject("/api/plaza/regions?limit=80")
                guard let list = response["regions"] as? [[String: Any]] else {
                    errorText = "Could not read the Plaza regions."
                    return
                }
                var seen = Set<String>()
                regions = list.compactMap(Region.init(record:)).filter { seen.insert($0.id).inserted }
            }
            checked = true
        } catch {
            if !Task.isCancelled { errorText = error.localizedDescription }
        }
    }

    @MainActor
    private func submit() async {
        guard eligible, let region = regions.first(where: { $0.id == regionID }) else { return }
        guard name.utf16.count <= 140, role.utf16.count <= 100, city.utf16.count <= 100,
              country.utf16.count <= 100, handle.utf16.count <= 160, experience.utf16.count <= 1200,
              plan.utf16.count <= 1200, meetups.utf16.count <= 900, proof.utf16.count <= 260, reason.utf16.count <= 900 else {
            errorText = "One or more fields are too long. Shorten them and try again."
            return
        }
        saving = true
        defer { saving = false }
        errorText = ""
        do {
            let existing = try await YHUAPI.requestObject(Self.statusRoute)
            guard existing["success"] as? Bool == true, let exists = existing["hasApplication"] as? Bool else {
                checked = false
                errorText = "Could not confirm eligibility. Check your application status before retrying."
                return
            }
            if exists {
                hasApplication = true
                status = YHUDash.text(existing, "status")
                return
            }
            let result = try await YHUAPI.requestObject("/api/plaza/patron-applications", method: "POST", json: [
                "regionId": region.id, "region": region.label, "continent": region.continent, "network": region.network,
                "preferredRole": clean(role), "fullName": clean(name), "baseCity": clean(city), "country": clean(country),
                "communicationHandle": clean(handle), "leadershipExperience": clean(experience), "plazaPlan": clean(plan),
                "meetupPlan": clean(meetups), "proofLink": clean(proof), "whyYou": clean(reason)
            ])
            guard result["success"] as? Bool == true,
                  let application = result["application"] as? [String: Any], !application.isEmpty else {
                checked = false
                errorText = "Submission not confirmed. Check your application status before retrying."
                return
            }
            hasApplication = true
            status = YHUDash.text(application, "status", "reviewStatus")
        } catch {
            checked = false
            errorText = error.localizedDescription + " Check your application status before retrying."
        }
    }
}


struct YHUPlazaPatronDeskView: View {
    var initialRequestID = ""
    @State private var handledInitialRequest = false
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @EnvironmentObject private var session: YHUSession
    @State private var deskToken: String?
    @State private var selectedRequest: RoutedRequest?
    @State private var sections: [DeskSection] = []
    @State private var approved = false
    @State private var loaded = false
    @State private var busy = false
    @State private var posting = false
    @State private var needsRefresh = false
    @State private var ask = false
    @State private var title = ""
    @State private var bodyText = ""
    @State private var message = ""
    @State private var errorText = ""

    private struct DeskSection: Identifiable {
        let id: String
        let label: String
        let rows: [Row]
    }

    private struct Row: Identifiable {
        let id: Int
        let title: String
        let summary: String
        let request: RoutedRequest?
    }

    private struct RoutedRequest: Identifiable {
        enum Next: String {
            case review = "Under Review"
            case matched = "Matched"
            case close = "Closed"

            var button: String {
                switch self {
                case .review: return "Start Review"
                case .matched: return "Mark Matched"
                case .close: return "Close Request"
                }
            }
        }

        let id: String
        let routeID: String
        let version: String
        let objective: String
        let detail: String
        let requester: String
        let region: String
        let status: String
        let note: String
        let next: Next?

        static func normalize(_ text: String) -> String {
            text.lowercased().replacingOccurrences(of: "_", with: " ")
                .replacingOccurrences(of: "-", with: " ")
                .trimmingCharacters(in: .whitespacesAndNewlines)
        }

        init?(item: [String: Any], canManage: Bool) {
            let key = YHUDash.text(item, "id")
            guard !key.isEmpty, key != ".", key != "..",
                  let path = key.addingPercentEncoding(withAllowedCharacters:
                    CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")) else { return nil }
            id = key
            routeID = path
            version = YHUDash.text(item, "updatedAt")
            objective = YHUDash.text(item, "objective", "title", "subject")
            detail = YHUDash.text(item, "message", "description", "summary")
            requester = YHUDash.text(item, "name", "authorName")
            region = YHUDash.text(item, "patronRegion", "region")
            status = Self.normalize(YHUDash.text(item, "status"))
            note = YHUDash.text(item, "patronActionNote")
            if !canManage || version.isEmpty {
                next = nil
            } else {
                switch status {
                case "submitted", "new": next = .review
                case "under review", "review": next = .matched
                case "conversation opened": next = .close
                default: next = nil
                }
            }
        }
    }

    private struct RoutedRequestView: View {
        @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
        @Environment(\.dismiss) private var dismiss
        let request: RoutedRequest
        let expectedToken: String
        let onUpdated: (String) -> Void

        @State private var confirming = false
        @State private var saving = false
        @State private var reloadNeeded = false
        @State private var failure = ""

        var body: some View {
            NavigationView {
                Form {
                    Section(header: YHUStaticText("Request Details", key: "request details")) {
                        Text(request.objective.isEmpty ? "Plaza Request" : request.objective).font(YHUFont.text(.headline))
                        if !request.status.isEmpty { Text(request.status.capitalized).foregroundColor(.secondary) }
                        if !request.requester.isEmpty { Text("Requester: \(request.requester)") }
                        if !request.region.isEmpty { Text("Plaza: \(request.region)") }
                        if !request.detail.isEmpty { Text(request.detail) }
                        if !request.note.isEmpty { Text("Patron note: \(request.note)") }
                    }
                    if !failure.isEmpty { Text(failure).foregroundColor(YHUTheme.warning) }
                    if reloadNeeded {
                        Button("Return and Reload") { dismiss() }
                    } else if let next = request.next {
                        Button(next.button, role: next == .close ? .destructive : nil) { confirming = true }
                            .disabled(saving)
                    }
                    if saving { ProgressView("Saving status…") }
                }
                .navigationTitle("Review Request")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) { dismiss() }.disabled(saving)
                    }
                }
                .confirmationDialog("Update this request?", isPresented: $confirming, titleVisibility: .visible) {
                    if let next = request.next {
                        Button(next.button, role: next == .close ? .destructive : nil) {
                            Task { await update(next) }
                        }
                    }
                    Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
                }
            }
            .navigationViewStyle(.stack)
            .interactiveDismissDisabled(saving)
        }

        @MainActor
        private func update(_ next: RoutedRequest.Next) async {
            guard !saving, !reloadNeeded, request.next == next, !request.version.isEmpty else { return }
            saving = true
            defer { saving = false }
            do {
                let reply = try await YHUAPI.requestObject("/api/plaza/patron/requests/\(request.routeID)/status",
                    method: "PATCH", json: ["status": next.rawValue, "expectedUpdatedAt": request.version],
                    expectedToken: expectedToken)
                guard reply["success"] as? Bool == true,
                      let item = reply["request"] as? [String: Any],
                      YHUDash.text(item, "id") == request.id,
                      RoutedRequest.normalize(YHUDash.text(item, "status")) == RoutedRequest.normalize(next.rawValue) else {
                    reloadNeeded = true
                    failure = "The change could not be confirmed. Reload to see the current status."
                    return
                }
                onUpdated("Request status updated to \(next.rawValue).")
                dismiss()
            } catch {
                reloadNeeded = true
                failure = error.localizedDescription
            }
        }
    }

    private var cleanTitle: String { title.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var cleanBody: String { bodyText.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        Form {
            if busy { ProgressView() }
            if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            if !message.isEmpty { Text(message) }
            if !loaded || needsRefresh {
                Button("Reload Patron Desk") { Task { await load() } }.disabled(busy || posting)
            }
            if loaded && !approved {
                Text("Patron Desk unlocks after YHU approves your application.")
            }
            if loaded && approved {
                Section(header: YHUStaticText("New announcement", key: "new announcement")) {
                    TextField("Title", text: $title)
                    TextEditor(text: $bodyText).frame(minHeight: 70).accessibilityLabel("Announcement")
                    Button("Publish…") { ask = true }
                        .disabled(busy || posting || needsRefresh || cleanTitle.isEmpty || cleanBody.isEmpty ||
                                  cleanTitle.utf16.count > 180 || cleanBody.utf16.count > 2000)
                }.disabled(posting)
                ForEach(sections) { section in
                    Section(header: Text(section.label)) {
                        if section.rows.isEmpty { Text("No items.").foregroundColor(.secondary) }
                        ForEach(section.rows) { row in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(row.title).font(YHUFont.text(.headline))
                                if !row.summary.isEmpty { Text(row.summary).font(YHUFont.text(.footnote)) }
                                if let request = row.request, !needsRefresh {
                                    Button("Review Request") { selectedRequest = request }
                                        .buttonStyle(.borderless)
                                        .disabled(busy || posting)
                                }
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Patron Desk")
        .task { await load() }
        .refreshable { await load() }
        .sheet(item: $selectedRequest, onDismiss: { Task { await load() } }) { request in
            if let deskToken {
                RoutedRequestView(request: request, expectedToken: deskToken) { result in
                    message = result
                }
            }
        }
        .alert("Publish to your Plaza?", isPresented: $ask) {
            Button("Publish") { Task { await publish() } }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        }
    }

    @MainActor
    private func load() async {
        guard !busy, !posting else { return }
        busy = true
        loaded = false
        errorText = ""
        deskToken = nil
        sections = []
        defer { busy = false }
        do {
            guard let token = try YHUKeychain.read(), !token.isEmpty else {
                throw URLError(.userAuthenticationRequired)
            }
            let result = try await YHUAPI.requestObject("/api/plaza/patron/desk", expectedToken: token)
            guard result["success"] as? Bool == true, let access = result["isPatron"] as? Bool else {
                errorText = "The server did not confirm Patron Desk access."
                return
            }
            approved = access
            deskToken = token
            sections = access ? [
                section("routedRequests", "Routed requests", result, titles: ["title", "subject", "objective"]),
                section("meetups", "Meetups", result, titles: ["title", "name"]),
                section("announcements", "Announcements", result, titles: ["title", "subject"]),
                section("recommendations", "Recommendations", result, titles: ["title", "candidateName"]),
                section("introOutcomes", "Intro outcomes", result, titles: ["title", "outcome"]),
                section("payouts", "Payout status", result, titles: ["title", "type"])
            ] : []
            needsRefresh = false
            loaded = true
            if access, !initialRequestID.isEmpty, !handledInitialRequest {
                let item = (result["routedRequests"] as? [[String: Any]])?.first {
                    YHUDash.text($0, "id") == initialRequestID
                }
                if let item, let request = RoutedRequest(item: item, canManage: ownsAssignment(item)) {
                    handledInitialRequest = true
                    selectedRequest = request
                } else {
                    errorText = "This routed request is no longer available or you do not have access."
                }
            }
        } catch {
            if !Task.isCancelled { errorText = error.localizedDescription }
        }
    }

    @MainActor
    private func section(_ key: String, _ label: String, _ result: [String: Any], titles: [String]) -> DeskSection {
        let values = result[key] as? [[String: Any]] ?? []
        let rows = values.prefix(100).enumerated().map { index, item -> Row in
            let title = titles.lazy.compactMap { item[$0] as? String }.first(where: { !$0.isEmpty })
            let summary = YHUDash.text(item, "status", "reviewStatus", "summary")
            let request = key == "routedRequests" ? RoutedRequest(item: item, canManage: ownsAssignment(item)) : nil
            return Row(id: index, title: title ?? "Item \(index + 1)", summary: summary, request: request)
        }
        return DeskSection(id: key, label: label, rows: rows)
    }

    @MainActor
    private func ownsAssignment(_ item: [String: Any]) -> Bool {
        guard case .signedIn(let user) = session.state else { return false }
        let assigned = YHUDash.text(item, "patronUserId")
        return !assigned.isEmpty && [user.id, user.uid].compactMap { $0 }.contains(assigned)
    }

    @MainActor
    private func publish() async {
        guard loaded, approved, !busy, !posting, !needsRefresh,
              !cleanTitle.isEmpty, !cleanBody.isEmpty,
              cleanTitle.utf16.count <= 180, cleanBody.utf16.count <= 2000 else { return }
        posting = true
        message = ""
        errorText = ""
        do {
            let result = try await YHUAPI.requestObject("/api/plaza/patron/announcements", method: "POST",
                                                        json: ["title": cleanTitle, "body": cleanBody, "category": "announcement"])
            if result["success"] as? Bool == true, result["announcement"] is [String: Any] {
                title = ""
                bodyText = ""
                message = "Announcement published."
                posting = false
                await load()
                return
            }
            errorText = "Publication not confirmed. Reload the desk before retrying."
        } catch {
            errorText = error.localizedDescription + " Reload the desk before retrying."
        }
        needsRefresh = true
        posting = false
    }
}


struct YHUMeetupDraft: Identifiable {
    let id: String
    let region: String
    let title: String
    let location: String
    let detail: String
    let format: String
    let date: Date

    init?(record: [String: Any]) {
        let raw = YHUDash.text(record, "id", "meetupId")
        let encoding = CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")
        guard record["canManage"] as? Bool == true, !raw.isEmpty,
              let safe = raw.addingPercentEncoding(withAllowedCharacters: encoding),
              safe != ".", safe != ".." else { return nil }
        let standard = ISO8601DateFormatter()
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let stamp = YHUDash.text(record, "scheduledAt", "startAt", "startsAt")
        guard let parsed = fractional.date(from: stamp) ?? standard.date(from: stamp) else { return nil }
        id = safe
        date = parsed
        region = YHUDash.text(record, "regionId", "region_id")
        title = YHUDash.text(record, "title")
        location = YHUDash.text(record, "location")
        detail = YHUDash.text(record, "description", "text")
        let storedFormat = YHUDash.text(record, "format")
        format = ["online", "hybrid"].contains(storedFormat) ? storedFormat : "in-person"
    }
}

struct YHUPlazaMeetupEditor: View {
    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    private struct Region: Identifiable {
        let id: String
        let name: String
    }
    @Environment(\.dismiss) private var dismiss
    @State private var title: String
    @State private var location: String
    @State private var detail: String
    @State private var format: String
    @State private var date: Date
    @State private var region: String
    @State private var regions: [Region] = []
    @State private var token: String?
    @State private var busy = false
    @State private var loading = true
    @State private var confirming = false
    @State private var discarding = false
    @State private var uncertain = false
    @State private var errorText = ""

    let meetup: YHUMeetupDraft?
    let onSaved: (String) -> Void

    init(meetup: YHUMeetupDraft?, onSaved: @escaping (String) -> Void) {
        self.meetup = meetup
        self.onSaved = onSaved
        _title = State(initialValue: meetup?.title ?? "")
        _location = State(initialValue: meetup?.location ?? "")
        _detail = State(initialValue: meetup?.detail ?? "")
        _format = State(initialValue: meetup?.format ?? "in-person")
        _date = State(initialValue: meetup?.date ?? Date().addingTimeInterval(3600))
        _region = State(initialValue: meetup?.region ?? "")
    }

    private func clean(_ input: String) -> String { input.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var dirty: Bool {
        title != (meetup?.title ?? "") || location != (meetup?.location ?? "") ||
        detail != (meetup?.detail ?? "") || format != (meetup?.format ?? "in-person") ||
        region != (meetup?.region ?? "") || (meetup.map { date != $0.date } ?? false)
    }
    private var valid: Bool {
        regions.contains { $0.id == region } && !clean(title).isEmpty &&
        !clean(location).isEmpty && !clean(detail).isEmpty
    }

    var body: some View {
        NavigationView {
            Form {
                if loading { ProgressView("Loading Plaza regions...") }
                if !loading && regions.isEmpty {
                    Button("Reload Regions") { Task { await loadRegions() } }.disabled(busy || uncertain)
                }
                Section {
                    Picker("Plaza Region", selection: $region) {
                        if region.isEmpty || !regions.contains(where: { $0.id == region }) {
                            Text("Select a Plaza").tag(region)
                        }
                        ForEach(regions) { item in Text(item.name).tag(item.id) }
                    }
                    TextField("Title", text: $title)
                    Picker("Format", selection: $format) {
                        Text("In person").tag("in-person")
                        Text("Online").tag("online")
                        Text("Hybrid").tag("hybrid")
                    }
                    DatePicker("Date and time", selection: $date)
                    TextField("Location or link", text: $location)
                    TextEditor(text: $detail).frame(minHeight: 100).accessibilityLabel("Description")
                }
                .disabled(busy || uncertain)
                if meetup != nil {
                    Button("Delete Meetup", role: .destructive) { confirming = true }
                        .disabled(busy || uncertain || token == nil)
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
            }
            .navigationTitle(meetup == nil ? "New Meetup" : "Edit Meetup")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(YHUNativeCopy.action(.close, language: commonActionLanguage)) {
                        if dirty { discarding = true } else { dismiss() }
                    }.disabled(busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(busy ? "Saving..." : "Save") { Task { await save(delete: false) } }
                        .disabled(!valid || busy || uncertain || token == nil)
                }
            }
        }
        .navigationViewStyle(.stack)
        .task { await loadRegions() }
        .interactiveDismissDisabled(dirty || busy)
        .confirmationDialog("Discard meetup changes?", isPresented: $discarding, titleVisibility: .visible) {
            Button("Discard Changes", role: .destructive) { dismiss() }
            Button("Keep Editing", role: .cancel) {}
        }
        .confirmationDialog("Delete this meetup?", isPresented: $confirming, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await save(delete: true) } }
            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage), role: .cancel) {}
        }
    }

    @MainActor
    private func loadRegions() async {
        loading = true
        errorText = ""
        defer { loading = false }
        do {
            if token == nil { token = try YHUKeychain.read() }
            guard let token else { errorText = "Sign in again to continue."; return }
            let reply = try await YHUAPI.requestObject("/api/plaza/regions?limit=80", expectedToken: token)
            guard let records = reply["regions"] as? [[String: Any]] else {
                errorText = "Could not read Plaza regions."
                return
            }
            var seen = Set<String>()
            regions = records.compactMap { row in
                let id = YHUDash.text(row, "id", "regionId")
                let name = YHUDash.text(row, "name", "region", "title", "label")
                guard !id.isEmpty, !name.isEmpty, seen.insert(id).inserted else { return nil }
                return Region(id: id, name: name)
            }
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func save(delete: Bool) async {
        guard !busy, !uncertain, let token, delete ? meetup != nil : valid else { return }
        busy = true
        errorText = ""
        defer { busy = false }
        let route = "/api/plaza/meetups" + (meetup.map { "/" + $0.id } ?? "")
        let payload: [String: Any] = ["regionId": region, "format": format, "title": clean(title),
                                      "scheduledAt": ISO8601DateFormatter().string(from: date),
                                      "location": clean(location), "description": clean(detail)]
        do {
            let reply = try await YHUAPI.requestObject(route, method: delete ? "DELETE" : meetup == nil ? "POST" : "PATCH",
                                                       json: delete ? nil : payload, expectedToken: token)
            guard reply["success"] as? Bool == true, delete || reply["meetup"] is [String: Any] else {
                uncertain = true
                errorText = "Could not confirm the change. Close and refresh before trying again."
                return
            }
            onSaved(delete ? "Meetup deleted." : meetup == nil ? "Meetup created." : "Meetup updated.")
            dismiss()
        } catch {
            let failure = error as NSError
            uncertain = failure.domain != "YHU" || !(400..<500).contains(failure.code)
            errorText = uncertain ? "Could not confirm the change. Close and refresh before trying again." : error.localizedDescription
        }
    }
}
