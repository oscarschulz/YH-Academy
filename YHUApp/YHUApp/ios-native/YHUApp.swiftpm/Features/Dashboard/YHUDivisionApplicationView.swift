import SwiftUI
import Foundation

// Existing YHU backend owns application review,
// readiness calculations and approval decisions.

enum YHUDivisionApplicationKind: String, Identifiable {
    case academy, plazas, federation

    var id: String { rawValue }
    var title: String { rawValue.capitalized }

    var submitPath: String {
        switch self {
        case .academy:
            return "/api/academy/membership-apply"
        case .plazas:
            return "/api/plaza/application"
        case .federation:
            return "/api/federation/application"
        }
    }

    var statusPath: String {
        switch self {
        case .academy:
            return "/api/academy/membership-status"
        case .plazas:
            return "/api/plaza/application-status"
        case .federation:
            return "/api/federation/application-status"
        }
    }

    var authorityKey: String {
        switch self {
        case .academy: return "canEnterAcademy"
        case .plazas: return "canEnterPlaza"
        case .federation: return "canEnterFederation"
        }
    }
}

private struct YHUApplicationQuestion: Identifiable {
    let id: String
    let title: String
    let choices: [String]
    let multiple: Bool
    let required: Bool

    init(
        _ id: String,
        _ title: String,
        choices: [String] = [],
        multiple: Bool = false,
        required: Bool = true
    ) {
        self.id = id
        self.title = title
        self.choices = choices
        self.multiple = multiple
        self.required = required
    }
}

struct YHUDivisionApplicationView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    let kind: YHUDivisionApplicationKind
    let user: YHUUser
    let onSubmitted: () -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var answers: [String: String] = [:]
    @State private var initialAnswers: [String: String] = [:]
    @State private var showDiscardConfirmation = false
    @State private var page = 0
    @State private var checking = true
    @State private var submitting = false
    @State private var ready = false
    @State private var submitted = false
    @State private var confirmed = false
    @State private var federationApproved = false
    @State private var errorText = ""
    @State private var academyApproved = false
    @State private var readinessNotice = ""
    @State private var agreement = [false, false, false]

    private var hasUnsavedAnswers: Bool {
        !submitted && (answers != initialAnswers || agreement.contains(true))
    }

    private func v(_ key: String) -> String {
        (answers[key] ?? "").trimmingCharacters(
            in: .whitespacesAndNewlines
        )
    }

    private func text(
        _ item: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let result = item[key] as? String,
               !result.isEmpty {
                return result
            }
        }
        return ""
    }

    private func dict(_ value: Any?) -> [String: Any] {
        value as? [String: Any] ?? [:]
    }

    private func list(_ key: String) -> [String] {
        var seen = Set<String>()

        return v(key).split(separator: ",").compactMap {
            piece -> String? in

            let value = piece.trimmingCharacters(
                in: .whitespacesAndNewlines
            )

            if value.isEmpty || seen.contains(value)
                || seen.count >= 8 {
                return nil
            }

            seen.insert(value)
            return value
        }
    }

    private func field(
        _ id: String,
        _ title: String,
        _ options: [String] = [],
        _ multi: Bool = false,
        _ required: Bool = true
    ) -> YHUApplicationQuestion {
        YHUApplicationQuestion(
            id,
            title,
            choices: options,
            multiple: multi,
            required: required
        )
    }

    private var questions: [YHUApplicationQuestion] {
        switch kind {
        case .academy:
            return [
                field("firstName", "First Name"),
                field("surname", "Surname"),
                field("countryOfResidence", "Country of residence"),
                field("cityOfResidence", "City of residence"),
                field("countryOfOrigin", "Country of origin"),
                field("email", "Drop your best e-mail address"),
                field("age", "Age"),
                field(
                    "occupationAtAge",
                    "What do you do for a living at your current age?",
                    [],
                    true
                ),
                field(
                    "skills",
                    "What are you good at? What are your skills?",
                    [],
                    true
                ),
                field(
                    "referredByUsername",
                    "Who referred you? (username)",
                    [],
                    false,
                    false
                ),
                field(
                    "hearAboutUs",
                    "If no one referred you, how did you hear from us?",
                    [],
                    true,
                    v("referredByUsername").isEmpty
                ),
                field(
                    "seriousness",
                    "How serious are you about being accepted?",
                    [
                        "Very Serious",
                        "Serious but need structure",
                        "Looking to learn",
                        "Just Curious"
                    ]
                ),
                field(
                    "nonNegotiable",
                    "What is the one trait or standard that makes you a good fit for The Academy?",
                    [],
                    true
                )
            ]

        case .plazas:
            let membership = v("membershipType")
            let direct = membership == "direct_strategic"

            var result = [
                field(
                    "membershipType",
                    "Are you a member of Young Hustlers?",
                    [
                        "academy",
                        "federation",
                        "direct_strategic",
                        "not_yet"
                    ]
                ),
                field("email", "Drop your best e-mail"),
                field("fullName", "Name & Surname"),
                field("age", "Age"),
                field(
                    "currentProject",
                    "What is one project you are currently building or planning?",
                    [],
                    true
                ),
                field(
                    "resourcesNeeded",
                    "What resources do you need most right now?",
                    [],
                    true
                ),
                field(
                    "joinedAt",
                    direct
                        ? "What is your professional or strategic background?"
                        : "When did you join Young Hustlers approximately?"
                ),
                field(
                    "learntSoFar",
                    direct
                        ? "What proof or experience do you have?"
                        : "What have you learnt so far?",
                    [],
                    true
                ),
                field(
                    "contribution",
                    "What can you contribute to the Plazas?",
                    [],
                    true
                )
            ]

            if direct {
                result += [
                    field(
                        "strategicRole",
                        "Strongest strategic role or position"
                    ),
                    field(
                        "strategicProof",
                        "What verifiable proof makes you valuable?",
                        [],
                        true
                    ),
                    field(
                        "audienceOrNetwork",
                        "Describe your audience, network or access",
                        [],
                        true
                    ),
                    field(
                        "capitalOrAccess",
                        "Capital, deal flow, hiring power or distribution",
                        [],
                        true
                    ),
                    field(
                        "highValueReason",
                        "Why should admin review you as high value?",
                        [],
                        true
                    )
                ]
            }

            result.append(
                field(
                    "wantsPatron",
                    "Become a Patrón or a Plazas leader?",
                    ["yes", "no"]
                )
            )

            if v("wantsPatron") == "yes" {
                result += [
                    field(
                        "patronExpectation",
                        "What do you expect as a Patrón?",
                        [],
                        true
                    ),
                    field(
                        "leadershipExperience",
                        "Have you led or managed anything before?",
                        [],
                        true
                    )
                ]
            }

            result.append(
                field("country", "Country of Residence")
            )

            result.append(
                field(
                    "wantsMarketplace",
                    "Do you provide products or services?",
                    ["yes", "no"]
                )
            )

            if v("wantsMarketplace") == "yes" {
                result.append(
                    field(
                        "servicesProducts",
                        "List your products or services",
                        [],
                        true
                    )
                )
            }

            result.append(
                field(
                    "referredBy",
                    "Who referred you?",
                    [],
                    false,
                    false
                )
            )

            if v("referredBy").isEmpty {
                result.append(
                    field(
                        "howHeard",
                        "If nobody referred you, how did you hear about us?",
                        [],
                        true
                    )
                )
            }

            return result

        case .federation:
            var result = [
                field("fullName", "Full Name"),
                field("email", "Email"),
                field("telegram", "Telegram Username"),
                field("role", "Current Role / Title"),
                field("country", "Country of Residence"),
                field("city", "City of Residence"),
                field(
                    "company",
                    "Company / Organization",
                    [],
                    false,
                    false
                ),
                field(
                    "profileLink",
                    "LinkedIn / Website / X Profile",
                    [],
                    false,
                    false
                ),
                field(
                    "primaryCategory",
                    "Primary Federation Category",
                    [
                        "Lawyers & Legal Strategists",
                        "Politicians & Policy Advisors",
                        "Entrepreneurs & Investors",
                        "Influencers & Media Architects",
                        "Cybersecurity Experts",
                        "Doctors, Engineers, Athletes & Specialists",
                        "Operators Across Industries",
                        "Students / Campus Leaders",
                        "Other High-Value Contact"
                    ]
                ),
                field(
                    "valueBring",
                    "What makes you valuable to the Federation?",
                    [],
                    true
                ),
                field(
                    "accessContribution",
                    "What expertise, influence or network can you contribute?",
                    [],
                    true
                ),
                field(
                    "regionsOfAccess",
                    "Which regions, cities or countries can you access?"
                )
            ]

            if !academyApproved {
                result += [
                    field(
                        "directAuthorityProof",
                        "Why should admin treat you as a high-value applicant?",
                        [],
                        true
                    ),
                    field(
                        "directProofLinks",
                        "Proof links or public references",
                        [],
                        true
                    ),
                    field(
                        "directNetworkSize",
                        "Audience / Network Size"
                    ),
                    field(
                        "directCapitalAccess",
                        "Capital / Deal / Hiring Access"
                    ),
                    field(
                        "directRiskNote",
                        "Any risks or verification notes?",
                        [],
                        true,
                        false
                    )
                ]
            }

            result += [
                field(
                    "lookingForContact",
                    "Looking for specific contacts?",
                    ["Yes", "No", "Maybe Later"]
                ),
                field(
                    "wantedContactTypes",
                    "What type of contact?",
                    [],
                    false,
                    false
                ),
                field(
                    "wantedContactRegion",
                    "Preferred country/city",
                    [],
                    false,
                    false
                ),
                field(
                    "contactUrgency",
                    "Urgency",
                    ["Low", "Medium", "High", "Immediate"],
                    false,
                    false
                ),
                field(
                    "wantedContactReason",
                    "Why do you need this contact?",
                    [],
                    true,
                    false
                ),
                field(
                    "canProvideContacts",
                    "Can you provide valuable contacts?",
                    [
                        "Yes, direct contacts",
                        "Yes, through my network",
                        "Maybe",
                        "Not yet"
                    ]
                ),
                field(
                    "contactTypesCanProvide",
                    "Which contacts can you provide?",
                    [],
                    false,
                    false
                ),
                field(
                    "supplyRegions",
                    "Which regions can you cover?",
                    [],
                    false,
                    false
                ),
                field(
                    "openToAdminMatching",
                    "Open to admin matching?",
                    [
                        "Yes",
                        "No",
                        "Only for serious opportunities"
                    ]
                ),
                field(
                    "declarations",
                    "Federation Declarations"
                )
            ]

            return result
        }
    }

    var body: some View {
        NavigationView {
            formContent
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        if !submitted {
                            Button(YHUNativeCopy.action(.cancel, language: commonActionLanguage)) {
                                if hasUnsavedAnswers {
                                    showDiscardConfirmation = true
                                } else {
                                    dismiss()
                                }
                            }
                            .disabled(submitting)
                        }
                    }
                }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(hasUnsavedAnswers || submitting)
        .confirmationDialog(YHUNativeCopy.text("ui.static.discard your application draft?", language: yhuAccountScreenLanguage, fallback: "Discard your application draft?"), isPresented: $showDiscardConfirmation, titleVisibility: .visible) {
            Button(YHUNativeCopy.text("ui.static.discard draft", language: yhuAccountScreenLanguage, fallback: "Discard Draft"), role: .destructive) { dismiss() }
            Button(YHUNativeCopy.text("ui.static.keep editing", language: yhuAccountScreenLanguage, fallback: "Keep Editing"), role: .cancel) {}
        }
    }

    private var formContent: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 18) {
                Text("\(kind.title.uppercased()) APPLICATION")
                    .font(YHUFont.text(.caption).bold())
                    .foregroundColor(YHUTheme.accent)

                if checking {
                    ProgressView(
                        "Verifying eligibility and application status..."
                    )
                }

                if !errorText.isEmpty {
                    Text(errorText)
                        .foregroundColor(YHUTheme.warning)

                    if !ready && !submitted {
                        Button(YHUNativeCopy.text("ui.static.recheck status", language: yhuAccountScreenLanguage, fallback: "Recheck Status")) {
                            Task {
                                await checkStatus()
                            }
                        }
                    }
                }

                if ready && !readinessNotice.isEmpty {
                    Text(readinessNotice)
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.muted)
                }

                if submitted {
                    Label(
                        federationApproved ? "Application approved" : "Application received",
                        systemImage: "checkmark.seal.fill"
                    )
                    .font(YHUFont.title(.title2).bold())

                    Text(
                        federationApproved
                            ? "Your application is approved. Return to Dashboard for your current Federation access."
                            : confirmed
                            ? "The YHU backend confirms that your application is on file. Admin review controls access."
                            : "The server acknowledged submission, but status refresh is pending. Do not submit a duplicate application."
                    )
                    .font(YHUFont.text(.footnote))

                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        onSubmitted()
                    }
                    .buttonStyle(YHUWebPrimaryButtonStyle())

                } else if ready {
                    let items = questions
                    let current = min(
                        max(0, page),
                        items.count
                    )

                    Text(
                        "\(min(current + 1, items.count)) / \(items.count) questions"
                    )
                    .font(YHUFont.text(.caption))

                    ProgressView(
                        value: Double(current),
                        total: Double(max(1, items.count))
                    )
                    .tint(YHUTheme.accent)

                    if current == items.count {
                        Text(YHUNativeCopy.text("ui.static.review your application", language: yhuAccountScreenLanguage, fallback: "Review your application"))
                            .font(YHUFont.title(.title3).bold())

                        ForEach(items) { question in
                            if question.id != "declarations" {
                                VStack(
                                    alignment: .leading,
                                    spacing: 3
                                ) {
                                    Text(question.title)
                                        .font(YHUFont.text(.caption))
                                        .foregroundColor(
                                            YHUTheme.muted
                                        )

                                    Text(
                                        v(question.id).isEmpty
                                            ? "—"
                                            : v(question.id)
                                    )
                                }

                                Divider()
                            }
                        }

                        Text(
                            YHUNativeCopy.text("ui.static.approval and readiness are determined by the yhu backend.", language: yhuAccountScreenLanguage, fallback: "Approval and readiness are determined by the YHU backend.")
                        )
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)

                    } else {
                        let question = items[current]

                        Text(question.title)
                            .font(YHUFont.title(.title3).bold())

                        questionEditor(question)
                    }

                    HStack {
                        Button(YHUNativeCopy.action(.back, language: commonActionLanguage)) {
                            page = max(0, current - 1)
                            errorText = ""
                        }
                        .disabled(
                            current == 0 || submitting
                        )

                        Spacer()

                        if current == items.count {
                            Button(
                                submitting
                                    ? "Submitting..."
                                    : "Submit Application"
                            ) {
                                Task {
                                    await submit()
                                }
                            }
                            .buttonStyle(YHUWebPrimaryButtonStyle())
                            .disabled(submitting)
                        } else {
                            Button(YHUNativeCopy.action(.continueFlow, language: commonActionLanguage)) {
                                advance(items[current])
                            }
                            .buttonStyle(YHUWebPrimaryButtonStyle())
                        }
                    }
                }
            }
            .padding(18)
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle(
            "\(kind.title) Application"
        )
        .navigationBarTitleDisplayMode(.inline)
        .tint(YHUTheme.accent)
        .task {
            await checkStatus()
        }
    }

    @ViewBuilder
    private func questionEditor(
        _ question: YHUApplicationQuestion
    ) -> some View {
        if question.id == "declarations" {
            VStack(
                alignment: .leading,
                spacing: 12
            ) {
                Toggle(
                    "I understand that Federation access is selective.",
                    isOn: $agreement[0]
                )

                Toggle(
                    "All information I provide is accurate.",
                    isOn: $agreement[1]
                )

                Toggle(
                    "I will use Federation contacts professionally.",
                    isOn: $agreement[2]
                )
            }
        } else {
            let binding = Binding<String>(
                get: {
                    answers[question.id] ?? ""
                },
                set: {
                    answers[question.id] = $0
                }
            )

            if !question.choices.isEmpty {
                Picker(
                    question.title,
                    selection: binding
                ) {
                    Text(YHUNativeCopy.text("ui.static.select an answer", language: yhuAccountScreenLanguage, fallback: "Select an answer"))
                        .tag("")

                    ForEach(
                        question.choices,
                        id: \.self
                    ) { choice in
                        Text(
                            choice.replacingOccurrences(
                                of: "_",
                                with: " "
                            ).capitalized
                        )
                        .tag(choice)
                    }
                }
                .pickerStyle(.menu)

            } else if question.multiple {
                TextEditor(text: binding)
                    .frame(minHeight: 125)
                    .padding(5)
                    .background(
                        YHUTheme.text.opacity(0.08)
                    )

            } else {
                TextField(
                    question.title,
                    text: binding
                )
                .textInputAutocapitalization(
                    question.id == "email"
                        ? .never
                        : .sentences
                )
                .keyboardType(
                    question.id == "email"
                        ? .emailAddress
                        : question.id == "age"
                            ? .numberPad
                            : .default
                )
                .padding(12)
                .background(YHUTheme.text.opacity(0.08))
            }
        }
    }

    private func validate(
        _ question: YHUApplicationQuestion
    ) -> String? {
        if question.id == "declarations" {
            return agreement.allSatisfy({ $0 })
                ? nil
                : "Confirm all three declarations."
        }

        if question.required && v(question.id).isEmpty {
            return "This answer is required."
        }

        if question.id == "email" {
            let parts = v("email").split(
                separator: "@",
                omittingEmptySubsequences: false
            )

            if parts.count != 2
                || parts[0].isEmpty
                || !parts[1].contains(".") {
                return "Enter a valid email address."
            }
        }

        if question.id == "age"
            && !(13...120).contains(
                Int(v("age")) ?? 0
            ) {
            return "Enter a valid age."
        }

        return nil
    }

    private func advance(
        _ question: YHUApplicationQuestion
    ) {
        if let problem = validate(question) {
            errorText = problem
            return
        }

        errorText = ""
        page = min(
            page + 1,
            questions.count
        )
    }

    @MainActor
    private func checkStatus() async {
        guard !checking || !ready else {
            return
        }

        checking = true
        errorText = ""
        ready = false

        defer {
            checking = false
        }

        do {
            let status = try await YHUAPI.requestObject(
                kind.statusPath
            )

            let normalized = text(
                status,
                "applicationStatus"
            ).lowercased()

            let application = dict(
                status["application"]
            )

            let exists =
                status["hasApplication"] as? Bool == true
                || !application.isEmpty

            let approved =
                status[kind.authorityKey] as? Bool == true
                || normalized == "approved"

            let resubmit =
                kind != .academy
                && [
                    "rejected",
                    "declined",
                    "denied"
                ].contains(normalized)

            if approved {
                errorText =
                    "Your \(kind.title) membership is already approved."
                return
            }

            if exists && !resubmit {
                errorText =
                    "An application already exists (\(normalized.isEmpty ? "under review" : normalized))."
                return
            }

            let academy = try? await YHUAPI.requestObject(
                "/api/academy/membership-status"
            )

            let academyAccess = academy ?? [:]

            academyApproved =
                academyAccess["canEnterAcademy"] as? Bool == true
                || text(
                    academyAccess,
                    "applicationStatus"
                ).lowercased() == "approved"

            readinessNotice = ""

            if kind != .academy {
                let threshold = kind == .plazas ? 60 : 80

                if !academyApproved {
                    readinessNotice =
                        "Direct Strategic Review: applications remain open. Admin will assess your experience, network and contribution."
                } else if let home = try? await YHUAPI.requestObject(
                    "/api/academy/home"
                ),
                let readiness = home["plazaReadiness"]
                    as? [String: Any] {

                    let number = readiness["score"] as? NSNumber
                    let string = readiness["score"] as? String

                    if let score = number?.intValue
                        ?? Int(string ?? "") {

                        let current = max(0, min(100, score))

                        readinessNotice =
                            "Academy readiness: \(current)/\(threshold). This is an advisory signal, not an application lock. Admin approval is still required."
                    } else {
                        readinessNotice =
                            "Academy readiness score unavailable. You may still submit for admin review."
                    }
                } else {
                    readinessNotice =
                        "Academy readiness score unavailable. You may still submit for admin review."
                }
            }

            let profile = try? await YHUAPI.requestObject(
                "/api/academy/profile"
            )

            let universe = try? await YHUAPI.requestObject(
                "/api/universe/profile"
            )

            let a = dict(profile?["profile"])
            let b = dict(
                universe?["profile"] ?? universe?["user"]
            )

            let academyName = text(
                a,
                "display_name",
                "displayName",
                "fullName"
            )

            let universeName = text(
                b,
                "display_name",
                "displayName",
                "fullName",
                "name"
            )

            let name = academyName.isEmpty
                ? universeName
                : academyName

            let fallbackName = name.isEmpty
                ? (user.fullName ?? user.username ?? "")
                : name

            let names = fallbackName.split(
                separator: " "
            ).map(String.init)

            let country = text(
                a,
                "country",
                "countryOfResidence"
            )

            let city = text(
                a,
                "city",
                "cityOfResidence"
            )

            let prefilledAnswers = [
                "firstName": names.first ?? "",
                "surname": names.dropFirst()
                    .joined(separator: " "),
                "fullName": fallbackName,
                "email": user.email ?? text(a, "email"),
                "country": country,
                "city": city,
                "countryOfResidence": country,
                "cityOfResidence": city,
                "countryOfOrigin": text(
                    a,
                    "countryOfOrigin"
                ),
                "regionsOfAccess": [city, country]
                    .filter { !$0.isEmpty }
                    .joined(separator: ", ")
            ]

            if initialAnswers.isEmpty {
                answers = prefilledAnswers
                if academyApproved {
                    answers["membershipType"] = "academy"
                }
                initialAnswers = answers
                page = 0
            }
            ready = true

        } catch {
            errorText =
                "Could not verify application status: \(error.localizedDescription)"
        }
    }

    private func submission() -> [String: Any] {
        let fullName = kind == .academy
            ? [
                v("firstName"),
                v("surname")
              ]
              .filter { !$0.isEmpty }
              .joined(separator: " ")
            : v("fullName")

        let email = v("email").lowercased()

        let track = academyApproved
            ? "academy_progression"
            : "direct_strategic"

        switch kind {
        case .academy:
            let referral = v(
                "referredByUsername"
            ).trimmingCharacters(
                in: CharacterSet(charactersIn: "@")
            )

            return [
                "applicationType": "academy-membership",
                "name": fullName,
                "firstName": v("firstName"),
                "surname": v("surname"),
                "fullName": fullName,
                "username": user.username ?? "",
                "email": email,
                "age": v("age"),
                "occupationAtAge": v("occupationAtAge"),
                "skills": v("skills"),
                "referredByUsername": referral,
                "hearAboutUs": v("hearAboutUs"),
                "cityOfResidence": v("cityOfResidence"),
                "countryOfResidence": v("countryOfResidence"),
                "countryOfOrigin": v("countryOfOrigin"),
                "locationCountry": [
                    v("cityOfResidence"),
                    v("countryOfResidence")
                ]
                .filter { !$0.isEmpty }
                .joined(separator: ", "),
                "seriousness": v("seriousness"),
                "nonNegotiable": v("nonNegotiable"),
                "whyNow": v("hearAboutUs").isEmpty
                    ? "Referred by @\(referral)"
                    : v("hearAboutUs"),
                "mainGoal": v("occupationAtAge"),
                "proofWork": v("skills"),
                "sacrifice": "",
                "weeklyHours": "",
                "adminNote": ""
            ]

        case .plazas:
            let membership = v("membershipType")

            let applicationTrack =
                membership == "not_yet"
                ? "general_review"
                : track

            return [
                "schemaVersion": "plaza-dashboard-typeform-v1",
                "source": "Dashboard Plaza Application",
                "applicationTrack": applicationTrack,
                "directStrategicApplicant":
                    applicationTrack == "direct_strategic",
                "membershipType": membership,
                "email": email,
                "fullName": fullName,
                "age": v("age"),
                "currentProject": v("currentProject"),
                "resourcesNeeded": v("resourcesNeeded"),
                "joinedAt": v("joinedAt"),
                "learntSoFar": v("learntSoFar"),
                "contribution": v("contribution"),
                "directStrategicProfile": [
                    "strategicRole": v("strategicRole"),
                    "strategicProof": v("strategicProof"),
                    "audienceOrNetwork": v("audienceOrNetwork"),
                    "capitalOrAccess": v("capitalOrAccess"),
                    "highValueReason": v("highValueReason")
                ],
                "wantsPatron": v("wantsPatron"),
                "patronExpectation":
                    v("wantsPatron") == "yes"
                    ? v("patronExpectation")
                    : "",
                "leadershipExperience":
                    v("wantsPatron") == "yes"
                    ? v("leadershipExperience")
                    : "",
                "country": v("country"),
                "wantsMarketplace": v("wantsMarketplace"),
                "servicesProducts":
                    v("wantsMarketplace") == "yes"
                    ? v("servicesProducts")
                    : "",
                "referredBy": v("referredBy"),
                "howHeard": v("howHeard")
            ]

        case .federation:
            let wanted = list("wantedContactTypes")
            let offered = list("contactTypesCanProvide")

            let tags = Array(
                Set(wanted + offered)
            )
            .sorted()
            .prefix(8)
            .map { $0 }

            return [
                "applicationType": "federation-access",
                "division": "Federation",
                "divisions": ["Federation"],
                "source": "Dashboard Federation Application",
                "applicationTrack": track,
                "directStrategicApplicant":
                    !academyApproved,
                "name": fullName,
                "fullName": fullName,
                "username": user.username ?? "",
                "email": email,
                "telegram": v("telegram"),
                "role": v("role"),
                "profession": v("role"),
                "country": v("country"),
                "city": v("city"),
                "region": [
                    v("city"),
                    v("country")
                ]
                .filter { !$0.isEmpty }
                .joined(separator: ", "),
                "company": v("company"),
                "profileLink": v("profileLink"),
                "primaryCategory": v("primaryCategory"),
                "valueBring": v("valueBring"),
                "networkValue": v("valueBring"),
                "accessContribution": v("accessContribution"),
                "regionsOfAccess": v("regionsOfAccess"),
                "directStrategicProof": [
                    "authorityProof": v("directAuthorityProof"),
                    "proofLinks": v("directProofLinks"),
                    "networkSize": v("directNetworkSize"),
                    "capitalAccess": v("directCapitalAccess"),
                    "riskNote": v("directRiskNote")
                ],
                "lookingForContact": v("lookingForContact"),
                "wantedContactTypes": wanted,
                "wantedContactTypesRaw": v("wantedContactTypes"),
                "wantedContactRegion": v("wantedContactRegion"),
                "contactUrgency": v("contactUrgency"),
                "wantedContactReason": v("wantedContactReason"),
                "canProvideContacts": v("canProvideContacts"),
                "contactTypesCanProvide": offered,
                "contactTypesCanProvideRaw":
                    v("contactTypesCanProvide"),
                "supplyRegions": v("supplyRegions"),
                "openToAdminMatching": v("openToAdminMatching"),
                "declarationSelectiveAccess": agreement[0],
                "declarationAccurateInfo": agreement[1],
                "declarationProfessionalUse": agreement[2],
                "federationTags": tags,
                "federationProfileMap": [
                    "role": v("role"),
                    "primaryCategory": v("primaryCategory"),
                    "lookingFor": v("wantedContactReason"),
                    "canOffer": v("valueBring"),
                    "wantsAccessTo": v("wantedContactTypes"),
                    "tags": tags,
                    "openTo": ["review"],
                    "profileVersion": 1
                ],
                "notes": [
                    "Submitted through native Dashboard Federation gate."
                ]
            ]
        }
    }

    @MainActor
    private func submit() async {
        guard !submitting && ready && !submitted else {
            return
        }

        let items = questions

        for (index, question) in items.enumerated() {
            if let invalid = validate(question) {
                errorText = invalid
                page = index
                return
            }
        }

        submitting = true
        errorText = ""

        defer {
            submitting = false
        }

        do {
            let latest = try await YHUAPI.requestObject(
                kind.statusPath
            )

            let status = text(
                latest,
                "applicationStatus"
            ).lowercased()

            let markedExisting = (latest["hasApplication"] as? Bool) == true
            let exists = markedExisting || !dict(latest["application"]).isEmpty

            let rejected = [
                "rejected",
                "declined",
                "denied"
            ].contains(status)

            let approved = (latest[kind.authorityKey] as? Bool) == true || status == "approved"
            let cannotResubmit = exists && !(kind != .academy && rejected)
            if approved || cannotResubmit {
                errorText =
                    "Application already exists or your access is approved. Refresh the Dashboard."
                return
            }

            let reply = try await YHUAPI.requestObject(
                kind.submitPath,
                method: "POST",
                json: submission()
            )

            submitted = true

            if kind == .federation {
                federationApproved = text(reply, "applicationStatus").lowercased() == "approved"
            }

            confirmed = !dict(
                reply["application"]
            ).isEmpty

            let refreshed = try? await YHUAPI.requestObject(kind.statusPath)
            if let latest = refreshed {
                if kind == .federation {
                    let status = text(latest, "applicationStatus").lowercased()
                    if !status.isEmpty { federationApproved = status == "approved" }
                }
                let hasApplication = (latest["hasApplication"] as? Bool) == true
                let hasApplicationDetails = !dict(latest["application"]).isEmpty
                confirmed = confirmed || hasApplication || hasApplicationDetails
            }

        } catch {
            errorText =
                "Submission could not be confirmed: \(error.localizedDescription). Recheck status before retrying."

            // Ambiguous network result:
            // never automatically submit a duplicate.
            ready = false
        }
    }
}
