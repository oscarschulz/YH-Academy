import SwiftUI

enum YHUFederationWorkspace: Hashable, CaseIterable {
    case federationCommand, federationDirectory, federationConnect, federationRequests, dealRooms, federationReferrals

    var configuration: YHUDivisionWorkspaceConfiguration {
        switch self {
        case .federationCommand:
            return ("Command", "chart.bar", "/api/federation/command", [], [], [], [])
        case .federationDirectory:
            return ("Federation Directory", "person.2", "/api/federation/directory", ["members"],
                    ["name", "fullName", "username"], ["description", "bio"],
                    [["role", "profession"], ["category", "primaryCategory"], ["country"]])
        case .federationConnect:
            return ("Connect Opportunities", "link", "/api/federation/connect/opportunities", ["opportunities"],
                    ["title", "name"], ["description", "summary"], [["category"], ["country"], ["strategicValue"]])
        case .federationRequests:
            return ("Connect Requests", "tray", "/api/federation/connect/my-requests", ["requests"],
                    ["title", "opportunityTitle", "memberName"], ["requestReason", "description", "message"], [["status"], ["adminStatus"], ["paymentStatus"]])
        case .dealRooms:
            return ("Deal Rooms", "briefcase", "/api/federation/deal-rooms", ["rooms"],
                    ["title"], ["description", "text"], [["roomType", "type"], ["dealStatus"]])
        case .federationReferrals:
            return ("Federation Referrals", "person.2", "/api/federation/referrals", [], [], [], [])
        }
    }
}


struct YHUFederationConnectTarget {
    let ownerID: String
    let leadID: String
    let title: String
    let role: String
    let type: String
    let country: String
    let city: String
    let tier: String

    init?(record: [String: Any]) {
        ownerID = YHUDash.text(record, "ownerUid")
        leadID = YHUDash.text(record, "leadId")
        guard !ownerID.isEmpty, !leadID.isEmpty else { return nil }
        title = YHUDash.text(record, "title")
        role = YHUDash.text(record, "contactRole")
        type = YHUDash.text(record, "contactType", "category")
        country = YHUDash.text(record, "country")
        city = YHUDash.text(record, "city")
        tier = YHUDash.text(record, "tier")
    }
}


struct YHUFederationRequestDetail: Identifiable {
    let id: String
    let title: String
    let status: String
    let payment: String
    let canCheckLead: Bool

    init?(record: [String: Any]) {
        let raw = YHUDash.text(record, "id", "requestId")
        guard !raw.isEmpty, let encoded = raw.addingPercentEncoding(withAllowedCharacters:
            CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-._~")),
              encoded != ".", encoded != ".." else { return nil }
        id = encoded
        title = YHUDash.text(record, "opportunityTitle", "title")
        status = YHUDash.text(record, "status").lowercased()
        payment = YHUDash.text(record, "paymentStatus").lowercased()
        let ledger = YHUDash.text(record, "paymentLedgerStatus").lowercased()
        canCheckLead = !YHUDash.text(record, "leadId").isEmpty &&
            payment != "refunded" && ledger != "refunded" &&
            (payment == "paid" || ["paid", "intro_delivered", "completed"].contains(status))
    }
}

@MainActor
struct YHUFederationRequestDetailView: View {
    @EnvironmentObject private var session: YHUSession
    @StateObject private var apple = YHUFederationApplePurchase()
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    let request: YHUFederationRequestDetail
    @State private var loading = false
    @State private var errorText = ""
    @State private var lead: [String: String] = [:]
    @State private var generation = 0

    private let fields: [(String, String)] = [
        ("companyName", "Company"), ("companyWebsite", "Website"), ("contactName", "Contact"),
        ("contactRole", "Role"), ("contactType", "Type"), ("email", "Email"), ("phone", "Phone"),
        ("city", "City"), ("country", "Country")
    ]

    private func label(_ value: String) -> String {
        value.isEmpty ? "Not available" : value.replacingOccurrences(of: "_", with: " ").capitalized
    }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text(request.title.isEmpty ? "Connect request" : request.title)) {
                    YHUFormCard {
                        Text("Request: \(label(request.status))")
                        Text("Payment: \(label(request.payment))")
                        if (request.canCheckLead || apple.settled) && lead.isEmpty {
                            Button("Verify Access and Show Contact") { Task { await reveal() } }.disabled(loading)
                        }
                    }
                }
                if loading { YHULoadingLogo(message: "Checking access…") }
                if apple.pending || apple.displayPrice != nil || !apple.message.isEmpty {
                    Section(header: Text("Apple Payment")) {
                        YHUFormCard {
                            if apple.pending {
                                Button("Check Apple Payment") { Task { await apple.retryConfirmation() } }
                                    .disabled(apple.busy)
                            } else if let price = apple.displayPrice {
                                Button("Buy with Apple (\(price))") { Task { await apple.purchase() } }
                                    .disabled(apple.busy)
                            }
                            if apple.busy { YHULoadingLogo(message: "Checking Apple payment") }
                            if !apple.message.isEmpty { Text(apple.message).foregroundColor(.secondary) }
                        }
                    }
                }
                if !errorText.isEmpty { Text(errorText).foregroundColor(YHUTheme.warning) }
                if !lead.isEmpty {
                    Section(header: Text("Verified lead details")) {
                        YHUFormCard {
                            ForEach(fields.indices, id: \.self) { index in
                                let field = fields[index]
                                if let value = lead[field.0], !value.isEmpty {
                                    VStack(alignment: .leading, spacing: 4) {
                                        Text(field.1).font(.caption).foregroundColor(.secondary)
                                        Text(value).textSelection(.enabled)
                                    }
                                }
                            }
                            Button("Hide Contact Details") { clear() }
                        }
                    }
                }
            }
            .navigationTitle("Connect Request")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Done") { dismiss() }.disabled(apple.busy) } }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(apple.busy)
        .task {
            guard !request.canCheckLead, case .signedIn(let user) = session.state,
                  let account = user.id ?? user.uid else { return }
            await apple.configure(request: request.id, account: account)
        }
        .onDisappear { clear() }
        .onChange(of: scenePhase) { phase in if phase != .active { clear() } }
    }

    @MainActor
    private func reveal() async {
        guard (request.canCheckLead || apple.settled), !loading, scenePhase == .active else { return }
        loading = true
        errorText = ""
        let current = generation
        defer { if generation == current { loading = false } }
        do {
            let reply = try await YHUAPI.requestObject("/api/federation/connect/requests/\(request.id)/unlocked-lead")
            guard generation == current, scenePhase == .active else { return }
            guard reply["success"] as? Bool == true, let data = reply["lead"] as? [String: Any] else {
                errorText = "YHU did not verify access."
                return
            }
            var visible: [String: String] = [:]
            for (key, _) in fields {
                let value = YHUDash.text(data, key)
                if !value.isEmpty { visible[key] = value }
            }
            lead = visible
            if visible.isEmpty { errorText = "Verified, but there are no contact details to display." }
        } catch {
            guard generation == current else { return }
            errorText = error.localizedDescription
        }
    }

    private func clear() {
        generation += 1
        lead = [:]
        loading = false
        errorText = ""
    }
}
