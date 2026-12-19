import SwiftUI
import Foundation
import CoreFoundation

private enum YHUContactKind:
    String, CaseIterable, Identifiable {

    case internalLead = "Internal"
    case external = "External"

    var id: String { rawValue }
}

private enum YHUContactFormatting {

    static func object(
        _ value: Any?
    ) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    static func list(
        _ value: Any?
    ) -> [[String: Any]] {
        (value as? [Any] ?? []).compactMap {
            $0 as? [String: Any]
        }
    }

    static func text(
        _ data: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let value = data[key] as? String,
               !value.isEmpty {
                return value
            }

            if let value = data[key] as? NSNumber {
                return value.stringValue
            }
        }

        return ""
    }

    static func textValue(
        _ value: Any?
    ) -> String {
        if let value = value as? NSNumber {
            if CFGetTypeID(value) == CFBooleanGetTypeID() {
                return value.boolValue ? "true" : "false"
            }

            return value.stringValue
        }

        return value as? String ?? ""
    }

    static func encodedId(
        _ value: String
    ) -> String {
        let allowed = CharacterSet(
            charactersIn:
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
        )

        return value.addingPercentEncoding(
            withAllowedCharacters: allowed
        ) ?? ""
    }
}

private struct YHUContactRecord: Identifiable {

    let id: String
    let serverId: String
    let kind: YHUContactKind
    let data: [String: Any]

    init(
        _ data: [String: Any],
        kind: YHUContactKind,
        index: Int
    ) {
        self.data = data
        self.kind = kind

        serverId = YHUContactFormatting.text(
            data,
            "id",
            "contactId",
            "leadId"
        )

        id = kind.rawValue + ":" + (
            serverId.isEmpty
                ? "row-\(index)"
                : serverId
        )
    }

    var title: String {
        let value = YHUContactFormatting.text(
            data,
            "fullName",
            "contactName",
            "name",
            "companyName",
            "company",
            "email",
            "phone"
        )

        return value.isEmpty
            ? "Unnamed Contact"
            : value
    }

    var subtitle: String {
        let items = [
            YHUContactFormatting.text(
                data,
                "contactRole",
                "role"
            ),
            YHUContactFormatting.text(
                data,
                "companyName",
                "company"
            ),
            [
                YHUContactFormatting.text(data, "city"),
                YHUContactFormatting.text(data, "country")
            ]
            .filter { !$0.isEmpty }
            .joined(separator: ", ")
        ]

        return items
            .filter {
                !$0.isEmpty && $0 != title
            }
            .joined(separator: " · ")
    }

    var communication: String {
        [
            YHUContactFormatting.text(data, "email"),
            YHUContactFormatting.text(data, "phone")
        ]
        .filter { !$0.isEmpty }
        .joined(separator: " · ")
    }

    var sourceMission: String {
        YHUContactFormatting.text(
            data,
            "sourceMissionTitle",
            "missionTitle",
            "title"
        )
    }

    var notes: String {
        YHUContactFormatting.text(
            data,
            "notes"
        )
    }
}

private enum YHUContactFieldKind: String {
    case text
    case email
    case number
    case date
    case notes
    case select
}

private struct YHUContactField: Identifiable {

    let id: String
    let label: String
    let kind: YHUContactFieldKind
    let choices: [(String, String)]

    init(
        _ id: String,
        _ label: String,
        _ kind: YHUContactFieldKind = .text,
        _ choices: [(String, String)] = []
    ) {
        self.id = id
        self.label = label
        self.kind = kind
        self.choices = choices
    }
}

private enum YHUContactSchema {

    static let external: [YHUContactField] = [
        .init("fullName", "Full Name"),
        .init("companyName", "Company"),
        .init("contactRole", "Role"),
        .init("email", "Email", .email),
        .init("phone", "Phone"),
        .init("city", "City"),
        .init("country", "Country"),
        .init("notes", "Notes", .notes)
    ]

    static let lead: [YHUContactField] = [
        .init("tier", "Tier", .select, [
            ("", "Select tier"),
            ("T1", "T1 - High Value"),
            ("T2", "T2 - Mid Value"),
            ("T3", "T3 - Low Value")
        ]),

        .init("companyName", "Company Name"),
        .init("companyWebsite", "Company Website"),
        .init("contactName", "Contact Name"),
        .init("contactRole", "Contact Role"),

        .init("contactType", "Contact Type", .select, [
            ("", "Select type"),
            ("employee", "Employee"),
            ("manager", "Manager"),
            ("founder", "Founder"),
            ("owner", "Owner"),
            ("unknown", "Unknown")
        ]),

        .init("email", "Email", .email),
        .init("phone", "Phone"),
        .init("city", "City"),
        .init("country", "Country"),

        .init("sourceMethod", "Source Method", .select, [
            ("", "Select source"),
            ("Google Maps", "Google Maps"),
            ("Search Engine", "Search Engine"),
            ("AI Research", "AI Research"),
            ("Referral", "Referral"),
            ("Website Form", "Website Form"),
            ("Social Media", "Social Media"),
            ("Other", "Other")
        ]),

        .init("callOutcome", "Call Outcome", .select, [
            ("", "Select outcome"),
            ("No answer", "No answer"),
            ("Gatekeeper only", "Gatekeeper only"),
            ("Useful conversation", "Useful conversation"),
            ("Direct contact obtained", "Direct contact obtained"),
            ("Follow-up opened", "Follow-up opened"),
            ("Dead lead", "Dead lead"),
            ("Warm lead", "Warm lead")
        ]),

        .init("interestLevel", "Interest Level", .select, [
            ("", "Select level"),
            ("Cold", "Cold"),
            ("Warm", "Warm"),
            ("Hot", "Hot")
        ]),

        .init("rapportLevel", "Rapport Level", .select, [
            ("", "Select level"),
            ("1", "1"),
            ("2", "2"),
            ("3", "3"),
            ("4", "4"),
            ("5", "5")
        ]),

        .init("pipelineStage", "Pipeline Stage", .select, [
            ("", "Select stage"),
            ("Prospected", "Prospected"),
            ("Called", "Called"),
            ("Contact Identified", "Contact Identified"),
            ("Direct Channel Opened", "Direct Channel Opened"),
            ("Rapport Building", "Rapport Building"),
            ("Applied", "Applied"),
            ("Accepted", "Accepted"),
            ("Archived", "Archived")
        ]),

        .init("priority", "Priority", .select, [
            ("", "Select priority"),
            ("High", "High"),
            ("Medium", "Medium"),
            ("Low", "Low")
        ]),

        .init("nextAction", "Next Action", .select, [
            ("", "Select next action"),
            ("Call", "Call"),
            ("Text", "Text"),
            ("Email", "Email"),
            ("Voice Note", "Voice Note"),
            ("Send Form", "Send Form"),
            ("Archive", "Archive"),
            ("Nurture", "Nurture")
        ]),

        .init("channel", "Channel", .select, [
            ("", "Select channel"),
            ("WhatsApp", "WhatsApp"),
            ("Email", "Email"),
            ("Phone", "Phone"),
            ("Telegram", "Telegram"),
            ("Other", "Other")
        ]),

        .init("taskStatus", "Task Status", .select, [
            ("", "Select status"),
            ("Due", "Due"),
            ("Waiting", "Waiting"),
            ("Done", "Done"),
            ("Stalled", "Stalled"),
            ("Archived", "Archived")
        ]),

        .init("callType", "Call Type", .select, [
            ("", "Select call type"),
            ("Initial Call", "Initial Call"),
            ("Follow-Up Call", "Follow-Up Call"),
            ("Gatekeeper Call", "Gatekeeper Call"),
            ("Owner Call", "Owner Call")
        ]),

        .init("objection", "Objection", .select, [
            ("", "Select objection"),
            ("No objection", "No objection"),
            ("Busy", "Busy"),
            ("Email me", "Email me"),
            ("Not interested", "Not interested"),
            ("Gatekeeper block", "Gatekeeper block"),
            ("Price objection", "Price objection"),
            ("Timing objection", "Timing objection"),
            ("Other", "Other")
        ]),

        .init(
            "followUpDueDate",
            "Follow-up Due Date (YYYY-MM-DD)",
            .date
        ),

        .init(
            "sellerPriceAmount",
            "Operator Selling Price",
            .number
        ),

        .init("currency", "Currency", .select, [
            ("USD", "USD"),
            ("EUR", "EUR"),
            ("GBP", "GBP"),
            ("NGN", "NGN"),
            ("PHP", "PHP"),
            ("INR", "INR")
        ]),

        .init("saleEnabled", "Marketplace Listing", .select, [
            (
                "true",
                "Submit for Federation marketplace review"
            ),
            (
                "false",
                "Private lead only"
            )
        ]),

        .init("notes", "Notes", .notes)
    ]
}

private struct YHUContactEditorRequest: Identifiable {

    let id: String
    let contact: YHUContactRecord?
    let kind: YHUContactKind

    init(
        contact: YHUContactRecord? = nil,
        kind: YHUContactKind
    ) {
        self.contact = contact
        self.kind = kind

        id = kind.rawValue + ":" + (
            contact?.serverId ?? "new"
        )
    }
}

// YHU_P6_CONTACTS_20261120
private struct YHUContactEditorView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"

    @Environment(\.dismiss)
    private var dismiss

    let request: YHUContactEditorRequest
    let onSaved: () -> Void

    @State private var draft: [String: String]
    @State private var loading = false
    @State private var leadLoaded = false
    @State private var saving = false
    @State private var errorText = ""

    init(
        request: YHUContactEditorRequest,
        onSaved: @escaping () -> Void
    ) {
        self.request = request
        self.onSaved = onSaved

        let source = request.contact?.data ?? [:]

        let fields = request.kind == .external
            ? YHUContactSchema.external
            : YHUContactSchema.lead

        var initial: [String: String] = [:]

        for field in fields {
            initial[field.id] =
                YHUContactFormatting.textValue(
                    source[field.id]
                )
        }

        if request.kind == .internalLead {
            if (initial["currency"] ?? "").isEmpty {
                initial["currency"] = "USD"
            }

            if (initial["saleEnabled"] ?? "").isEmpty {
                initial["saleEnabled"] = "false"
            }
        }

        _draft = State(initialValue: initial)
    }

    private var isLead: Bool {
        request.kind == .internalLead
    }

    private var fields: [YHUContactField] {
        isLead
            ? YHUContactSchema.lead
            : YHUContactSchema.external
    }

    var body: some View {
        NavigationView {
            Form {
                if loading {
                    ProgressView("Loading saved lead...")
                }

                if !errorText.isEmpty {
                    Text(errorText)
                        .foregroundColor(YHUTheme.warning)

                    if isLead && !leadLoaded && !loading {
                        Button(YHUNativeCopy.text("ui.static.retry loading lead", language: yhuAccountScreenLanguage, fallback: "Retry Loading Lead")) {
                            Task { await loadLead() }
                        }
                    }
                }

                Section(
                    isLead
                        ? "Academy Lead"
                        : "External Contact"
                ) {
                    ForEach(fields) { field in
                        fieldView(field)
                    }
                }

                Section {
                    Button(
                        saving
                            ? "Saving..."
                            : request.contact == nil
                                ? "Save Contact"
                                : "Save Changes"
                    ) {
                        Task {
                            await save()
                        }
                    }
                    .disabled(loading || saving || (isLead && !leadLoaded))
                }
            }
            .navigationTitle(
                isLead
                    ? "Edit Academy Lead"
                    : request.contact == nil
                        ? "Add Contact"
                        : "Edit Contact"
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage)) {
                        dismiss()
                    }
                    .disabled(saving)
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            if isLead {
                await loadLead()
            }
        }
    }

    @ViewBuilder
    private func fieldView(
        _ field: YHUContactField
    ) -> some View {
        let value = Binding<String>(
            get: {
                draft[field.id] ?? ""
            },
            set: {
                draft[field.id] = $0
            }
        )

        switch field.kind {
        case .select:
            Picker(
                field.label,
                selection: value
            ) {
                ForEach(
                    field.choices.indices,
                    id: \.self
                ) { index in
                    Text(
                        field.choices[index].1
                    )
                    .tag(
                        field.choices[index].0
                    )
                }
            }

        case .notes:
            VStack(
                alignment: .leading,
                spacing: 7
            ) {
                Text(field.label)

                TextEditor(text: value)
                    .frame(minHeight: 85)
            }

        default:
            TextField(
                field.label,
                text: value
            )
            .keyboardType(
                field.kind == .email
                    ? .emailAddress
                    : field.kind == .number
                        ? .decimalPad
                        : .default
            )
            .textInputAutocapitalization(
                field.kind == .email
                    ? .never
                    : .sentences
            )
            .autocorrectionDisabled(
                field.kind == .email
            )
        }
    }

    @MainActor
    private func loadLead() async {
        guard let id = request.contact?.serverId,
              !id.isEmpty else {
            errorText = "Missing lead identifier."
            return
        }

        leadLoaded = false
        loading = true

        defer {
            loading = false
        }

        do {
            let encoded =
                YHUContactFormatting.encodedId(id)

            let result =
                try await YHUAPI.requestObject(
                    "/api/academy/lead-missions/leads/\(encoded)"
                )

            let lead =
                YHUContactFormatting.object(
                    result["lead"]
                )

            guard !lead.isEmpty else {
                throw NSError(
                    domain: "YHU",
                    code: 404,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Lead not found."
                    ]
                )
            }

            let nested =
                YHUContactFormatting.object(
                    lead["data"]
                )

            let merged = nested.merging(lead) {
                _, newer in newer
            }

            for field in fields {
                var value =
                    YHUContactFormatting.textValue(
                        merged[field.id]
                    )

                if field.id == "followUpDueDate",
                   value.count >= 10 {
                    value = String(
                        value.prefix(10)
                    )
                }

                draft[field.id] = value
            }

            if (draft["currency"] ?? "").isEmpty {
                draft["currency"] = "USD"
            }

            if (draft["saleEnabled"] ?? "").isEmpty {
                draft["saleEnabled"] = "false"
            }
            leadLoaded = true
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func save() async {
        guard !loading && !saving && (!isLead || leadLoaded) else {
            return
        }

        errorText = ""

        var payload: [String: Any] = [:]

        for field in fields {
            payload[field.id] = (
                draft[field.id] ?? ""
            ).trimmingCharacters(
                in: .whitespacesAndNewlines
            )
        }

        if isLead {
            guard let company =
                    payload["companyName"] as? String,
                  !company.isEmpty else {
                errorText =
                    "Company name is required."
                return
            }
        } else {
            let identifiers = [
                "fullName",
                "companyName",
                "email",
                "phone"
            ]

            guard identifiers.contains(where: {
                !(payload[$0] as? String ?? "").isEmpty
            }) else {
                errorText =
                    "Enter a name, company, email, or phone number."
                return
            }
        }

        if let email =
            payload["email"] as? String {
            payload["email"] =
                email.lowercased()
        }

        saving = true

        defer {
            saving = false
        }

        do {
            let serverId =
                request.contact?.serverId ?? ""

            let method =
                serverId.isEmpty ? "POST" : "PATCH"

            let path: String

            if isLead {
                guard !serverId.isEmpty else {
                    throw NSError(
                        domain: "YHU",
                        code: 400,
                        userInfo: [
                            NSLocalizedDescriptionKey:
                                "Lead ID missing."
                        ]
                    )
                }

                let encoded =
                    YHUContactFormatting.encodedId(
                        serverId
                    )

                path =
                    "/api/academy/lead-missions/leads/\(encoded)"
            } else if serverId.isEmpty {
                path = "/api/contacts"
            } else {
                let encoded =
                    YHUContactFormatting.encodedId(
                        serverId
                    )

                path =
                    "/api/contacts/\(encoded)"
            }

            _ = try await YHUAPI.requestObject(
                path,
                method: isLead ? "PATCH" : method,
                json: payload
            )

            onSaved()
            dismiss()
        } catch {
            errorText = error.localizedDescription
        }
    }
}

struct YHUContactsView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"

    @Environment(\.dismiss)
    private var dismiss

    @State private var internalContacts:
        [YHUContactRecord] = []

    @State private var externalContacts:
        [YHUContactRecord] = []

    @State private var tab:
        YHUContactKind = .internalLead

    @State private var search = ""

    @State private var editor:
        YHUContactEditorRequest?

    @State private var deleteCandidate:
        YHUContactRecord?

    @State private var showDelete = false
    @State private var busy = false
    @State private var loading = false
    @State private var loaded = false
    @State private var errorText = ""

    private var visibleContacts:
        [YHUContactRecord] {

        let list = tab == .internalLead
            ? internalContacts
            : externalContacts

        let term =
            search.trimmingCharacters(
                in: .whitespacesAndNewlines
            ).lowercased()

        guard !term.isEmpty else {
            return list
        }

        return list.filter { item in
            let searchable = [
                item.title,
                item.subtitle,
                item.communication,
                item.sourceMission,
                item.notes
            ]

            return searchable.contains {
                $0.lowercased().contains(term)
            }
        }
    }

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background
                    .ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 14
                    ) {
                        YHUStaticText("RELATIONSHIP DATABASE", key: "relationship database")
                            .font(YHUFont.text(.caption).bold())
                            .tracking(1.5)
                            .foregroundColor(
                                YHUTheme.accent
                            )

                        YHUStaticText("My Contacts", key: "my contacts")
                            .font(YHUFont.title(.title2).bold())
                            .foregroundColor(YHUTheme.text)

                        Text(
                            YHUNativeCopy.text("ui.static.contacts from academy missions and contacts you saved manually.", language: yhuAccountScreenLanguage, fallback: "Contacts from Academy missions and contacts you saved manually.")
                        )
                        .font(YHUFont.text(.subheadline))
                        .foregroundColor(
                            YHUTheme.muted
                        )

                        Picker(
                            "Contact Type",
                            selection: $tab
                        ) {
                            ForEach(
                                YHUContactKind.allCases
                            ) { kind in
                                Text(
                                    kind.rawValue +
                                    " (\(kind == .internalLead ? internalContacts.count : externalContacts.count))"
                                )
                                .tag(kind)
                            }
                        }
                        .pickerStyle(.segmented)
                        .onChange(of: tab) { _ in
                            search = ""
                        }

                        TextField(
                            YHUNativeCopy.text("ui.static.search name, company, email, role or location", language: yhuAccountScreenLanguage, fallback: "Search name, company, email, role or location"),
                            text: $search
                        )
                        .textInputAutocapitalization(
                            .never
                        )
                        .padding(12)
                        .background(
                            YHUTheme.text.opacity(0.08)
                        )
                        .clipShape(
                            RoundedRectangle(
                                cornerRadius: 10
                            )
                        )

                        if tab == .external {
                            Button {
                                editor =
                                    YHUContactEditorRequest(
                                        kind: .external
                                    )
                            } label: {
                                Label(
                                    YHUNativeCopy.text("ui.static.add external contact", language: yhuAccountScreenLanguage, fallback: "Add External Contact"),
                                    systemImage: "plus"
                                )
                            }
                            .buttonStyle(
                                .borderedProminent
                            )
                        }

                        if loading {
                            ProgressView(
                                YHUNativeCopy.text("ui.static.loading contacts.", language: commonActionLanguage, fallback: "Loading contacts...")
                            )
                            .tint(YHUTheme.accent)
                        }

                        if !errorText.isEmpty {
                            VStack(
                                alignment: .leading,
                                spacing: 8
                            ) {
                                Text(errorText)
                                    .foregroundColor(
                                        .orange
                                    )

                                Button(YHUNativeCopy.action(.retry, language: commonActionLanguage)) {
                                    Task {
                                        await reload()
                                    }
                                }
                            }
                        }

                        if loaded {
                            Text(
                                "\(visibleContacts.count) of \(tab == .internalLead ? internalContacts.count : externalContacts.count) contacts"
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(
                                YHUTheme.muted
                            )

                            if visibleContacts.isEmpty {
                                Text(
                                    search.isEmpty
                                        ? tab == .external
                                            ? "No external contacts yet."
                                            : "No Academy mission contacts yet."
                                        : "No contacts match your search."
                                )
                                .foregroundColor(
                                    YHUTheme.muted
                                )
                                .padding(18)
                            } else {
                                LazyVGrid(
                                    columns: [
                                        GridItem(.adaptive(minimum: 280), spacing: 11)
                                    ],
                                    spacing: 11
                                ) {
                                    ForEach(
                                        visibleContacts
                                    ) { contact in
                                        contactCard(
                                            contact
                                        )
                                    }
                                }
                            }
                        }
                    }
                    .frame(maxWidth: 1040)
                    .frame(maxWidth: .infinity)
                    .padding(16)
                }
                .refreshable {
                    await reload()
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.my contacts", language: yhuAccountScreenLanguage, fallback: "My Contacts"))
            .navigationBarTitleDisplayMode(
                .inline
            )
            .toolbar {
                ToolbarItemGroup(
                    placement: .navigationBarTrailing
                ) {
                    Button {
                        Task {
                            await reload()
                        }
                    } label: {
                        Image(
                            systemName: "arrow.clockwise"
                        )
                    }
                    .disabled(loading)

                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            await reload()
        }
        .sheet(item: $editor) { request in
            YHUContactEditorView(
                request: request
            ) {
                Task {
                    await reload()
                }
            }
        }
        .confirmationDialog(
            YHUNativeCopy.text("ui.static.delete contact or academy lead?", language: yhuAccountScreenLanguage, fallback: "Delete contact or Academy lead?"),
            isPresented: $showDelete,
            titleVisibility: .visible
        ) {
            Button(
                YHUNativeCopy.text("ui.static.delete permanently", language: yhuAccountScreenLanguage, fallback: "Delete Permanently"),
                role: .destructive
            ) {
                Task {
                    await deleteSelected()
                }
            }

            Button(
                YHUNativeCopy.action(.cancel, language: commonActionLanguage),
                role: .cancel
            ) {
                deleteCandidate = nil
            }
        } message: {
            Text(
                deleteCandidate?.kind == .internalLead
                    ? "Delete this Academy mission lead? It will also be removed from My Contacts. This cannot be undone."
                    : "Delete this external contact? This cannot be undone."
            )
        }
    }

    private func contactCard(
        _ item: YHUContactRecord
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 10
        ) {
            HStack(alignment: .top) {
                VStack(
                    alignment: .leading,
                    spacing: 6
                ) {
                    Text(
                        item.kind == .internalLead
                            ? "ACADEMY MISSION"
                            : "EXTERNAL"
                    )
                    .font(YHUFont.text(.caption2).bold())
                    .foregroundColor(
                        YHUTheme.accent
                    )

                    Text(item.title)
                        .font(YHUFont.text(.headline))
                        .foregroundColor(YHUTheme.text)
                }

                Spacer()

                if !item.serverId.isEmpty {
                    Menu {
                        Button {
                            editor =
                                YHUContactEditorRequest(
                                    contact: item,
                                    kind: item.kind
                                )
                        } label: {
                            Label(
                                item.kind == .external ? "Edit Contact" : "Edit Lead",
                                systemImage: "pencil"
                            )
                        }

                        Button(
                            role: .destructive
                        ) {
                            deleteCandidate = item
                            showDelete = true
                        } label: {
                            Label(
                                item.kind == .external ? "Delete Contact" : "Delete Lead",
                                systemImage: "trash"
                            )
                        }
                    } label: {
                        Image(
                            systemName: "ellipsis.circle"
                        )
                        .font(YHUFont.title(.title3))
                        .foregroundColor(
                            YHUTheme.accent
                        )
                    }
                    .disabled(busy)
                }
            }

            if !item.subtitle.isEmpty {
                Text(item.subtitle)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(
                        YHUTheme.muted
                    )
            }

            if !item.communication.isEmpty {
                Text(item.communication)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(
                        YHUTheme.muted
                    )
            }

            if !item.notes.isEmpty {
                Text(item.notes)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.text)
            }

            if item.kind == .internalLead &&
               !item.sourceMission.isEmpty {
                Text(
                    "Source: " + item.sourceMission
                )
                .font(YHUFont.text(.caption2))
                .foregroundColor(
                    YHUTheme.accent
                )
            }
        }
        .frame(
            maxWidth: .infinity,
            alignment: .leading
        )
        .padding(15)
        .background(
            YHUTheme.surface
        )
        .clipShape(
            RoundedRectangle(
                cornerRadius: 14
            )
        )
        .overlay(
            RoundedRectangle(
                cornerRadius: 14
            )
            .stroke(
                YHUTheme.accent.opacity(0.18)
            )
        )
    }

    @MainActor
    private func reload() async {
        guard !loading else {
            return
        }

        loading = true
        errorText = ""

        defer {
            loading = false
        }

        do {
            let result =
                try await YHUAPI.requestObject(
                    "/api/contacts"
                )

            internalContacts =
                YHUContactFormatting.list(
                    result["internalContacts"]
                )
                .enumerated()
                .map {
                    YHUContactRecord(
                        $0.element,
                        kind: .internalLead,
                        index: $0.offset
                    )
                }

            externalContacts =
                YHUContactFormatting.list(
                    result["externalContacts"]
                )
                .enumerated()
                .map {
                    YHUContactRecord(
                        $0.element,
                        kind: .external,
                        index: $0.offset
                    )
                }

            loaded = true
        } catch {
            errorText =
                error.localizedDescription
        }
    }

    @MainActor
    private func deleteSelected() async {
        guard let item = deleteCandidate,
              !item.serverId.isEmpty,
              !busy else {
            return
        }

        busy = true

        defer {
            busy = false
            deleteCandidate = nil
        }

        do {
            let encoded =
                YHUContactFormatting.encodedId(
                    item.serverId
                )

            let endpoint =
                item.kind == .external
                    ? "/api/contacts/\(encoded)"
                    : "/api/academy/lead-missions/leads/\(encoded)"

            _ = try await YHUAPI.requestObject(
                endpoint,
                method: "DELETE"
            )

            if item.kind == .external {
                externalContacts.removeAll {
                    $0.serverId == item.serverId
                }
            } else {
                internalContacts.removeAll {
                    $0.serverId == item.serverId
                }
            }
        } catch {
            errorText =
                error.localizedDescription
        }
    }
}
