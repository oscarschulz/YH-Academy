import SwiftUI

private struct YHURoadmapChoice: Identifiable {
    let id: String
    let label: String
}

private struct YHURoadmapQuestion: Identifiable {
    enum Kind: Equatable { case choice, paragraph, number, text }
    let id: String
    let label: String
    let kind: Kind
    let required: Bool
    let choices: [YHURoadmapChoice]
}

private struct YHURoadmapScope: Identifiable {
    let id: String
    let label: String
    let schema: String
    let fields: [YHURoadmapQuestion]

    // Values match the shared Academy intake contract.
    static let catalog: [Self] = [
        .init(id: "money_business", label: "Money, Wealth & Business", schema: "money_business_v1", fields: [
            .init(id: "businessGoalType", label: "What type of business would you like to start or grow?", kind: .choice, required: true, choices: [.init(id: "service", label: "Service business"), .init(id: "agency", label: "Agency"), .init(id: "ecommerce", label: "E-commerce"), .init(id: "saas", label: "SaaS"), .init(id: "content", label: "Content / Personal brand"), .init(id: "other", label: "Other")]),
            .init(id: "businessModelWanted", label: "Which business model are you most interested in?", kind: .text, required: true, choices: []),
            .init(id: "pastBusinessExperience", label: "What experiences do you already have in business?", kind: .paragraph, required: true, choices: []),
            .init(id: "haveMadeMoneyOnline", label: "Have you made money online already?", kind: .choice, required: true, choices: [.init(id: "yes", label: "Yes"), .init(id: "no", label: "No")]),
            .init(id: "onlineIncomeRange", label: "What is your current online income level?", kind: .choice, required: false, choices: [.init(id: "0", label: "None yet"), .init(id: "1_100", label: "$1 - $100"), .init(id: "100_1000", label: "$100 - $1,000"), .init(id: "1000_5000", label: "$1,000 - $5,000"), .init(id: "5000_plus", label: "$5,000+")]),
            .init(id: "capitalAvailable", label: "How much starting capital do you realistically have?", kind: .choice, required: false, choices: [.init(id: "0_100", label: "$0 - $100"), .init(id: "100_500", label: "$100 - $500"), .init(id: "500_2000", label: "$500 - $2,000"), .init(id: "2000_plus", label: "$2,000+")]),
            .init(id: "salesExperienceLevel", label: "How strong are your sales skills right now?", kind: .choice, required: true, choices: [.init(id: "none", label: "No experience"), .init(id: "basic", label: "Basic"), .init(id: "intermediate", label: "Intermediate"), .init(id: "advanced", label: "Advanced")]),
            .init(id: "preferredBusinessChannel", label: "Which channel do you want to focus on first?", kind: .text, required: false, choices: []),
            .init(id: "biggestMoneyBlocker", label: "What is your biggest money or business blocker right now?", kind: .paragraph, required: true, choices: [])
        ]),
        .init(id: "mindset_psychology", label: "Mindset & Psychology", schema: "mindset_psychology_v1", fields: [
            .init(id: "mainInternalProblem", label: "What is your biggest internal struggle right now?", kind: .paragraph, required: true, choices: []),
            .init(id: "disciplineLevel", label: "How would you rate your discipline right now?", kind: .choice, required: true, choices: [.init(id: "very_low", label: "Very low"), .init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "confidenceLevel", label: "How would you rate your confidence right now?", kind: .choice, required: true, choices: [.init(id: "very_low", label: "Very low"), .init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "overthinkingLevel", label: "How much do you struggle with overthinking?", kind: .choice, required: true, choices: [.init(id: "rarely", label: "Rarely"), .init(id: "sometimes", label: "Sometimes"), .init(id: "often", label: "Often"), .init(id: "constantly", label: "Constantly")]),
            .init(id: "stressTriggerPattern", label: "What usually triggers your stress?", kind: .paragraph, required: false, choices: []),
            .init(id: "selfSabotagePattern", label: "What self-sabotage pattern do you notice most?", kind: .paragraph, required: false, choices: []),
            .init(id: "desiredMentalShift", label: "What mental shift do you want the AI to help you build first?", kind: .paragraph, required: true, choices: [])
        ]),
        .init(id: "fitness_health", label: "Fitness & Health", schema: "fitness_health_v1", fields: [
            .init(id: "bodyGoal", label: "What would you like to achieve?", kind: .choice, required: true, choices: [.init(id: "cut_weight", label: "Cut weight"), .init(id: "gain_weight", label: "Gain weight"), .init(id: "build_muscle", label: "Build muscle"), .init(id: "improve_conditioning", label: "Improve conditioning")]),
            .init(id: "trainingExperienceMonths", label: "How long have you been training already?", kind: .number, required: true, choices: []),
            .init(id: "trainingStyle", label: "How do you want to train?", kind: .choice, required: true, choices: [.init(id: "gym", label: "Gym"), .init(id: "calisthenics", label: "Calisthenics"), .init(id: "martial_arts", label: "Martial arts"), .init(id: "home_workouts", label: "Home workouts")]),
            .init(id: "dietStyle", label: "What kind of eating style are you following now?", kind: .text, required: false, choices: []),
            .init(id: "gymAccess", label: "Do you currently have gym access?", kind: .choice, required: true, choices: [.init(id: "yes", label: "Yes"), .init(id: "no", label: "No")]),
            .init(id: "currentWeightRange", label: "What is your current weight range?", kind: .text, required: false, choices: []),
            .init(id: "targetWeightRange", label: "What is your target weight range?", kind: .text, required: false, choices: []),
            .init(id: "injuryOrLimitation", label: "Do you have any injury or physical limitation?", kind: .paragraph, required: false, choices: []),
            .init(id: "fitnessConsistencyBlocker", label: "What usually ruins your consistency?", kind: .paragraph, required: true, choices: [])
        ]),
        .init(id: "communication_networking", label: "Communication & Networking", schema: "communication_networking_v1", fields: [
            .init(id: "mainCommunicationGoal", label: "What is your main communication goal right now?", kind: .paragraph, required: true, choices: []),
            .init(id: "publicSpeakingLevel", label: "What is your current public speaking level?", kind: .choice, required: true, choices: [.init(id: "none", label: "No experience"), .init(id: "basic", label: "Basic"), .init(id: "intermediate", label: "Intermediate"), .init(id: "advanced", label: "Advanced")]),
            .init(id: "coldOutreachExperience", label: "Have you done cold outreach before?", kind: .choice, required: true, choices: [.init(id: "yes", label: "Yes"), .init(id: "no", label: "No")]),
            .init(id: "networkingConfidence", label: "How confident are you when networking?", kind: .choice, required: true, choices: [.init(id: "very_low", label: "Very low"), .init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "socialFearLevel", label: "How much social fear do you currently deal with?", kind: .choice, required: true, choices: [.init(id: "very_low", label: "Very low"), .init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "persuasionGoal", label: "What do you want to get better at persuading people to do?", kind: .paragraph, required: false, choices: []),
            .init(id: "currentEnvironmentQuality", label: "Is your current environment helping or hurting your communication growth?", kind: .paragraph, required: false, choices: [])
        ]),
        .init(id: "knowledge_for_life", label: "Knowledge for Life", schema: "knowledge_for_life_v1", fields: [
            .init(id: "mainKnowledgeGoal", label: "What do you mainly want to understand better right now?", kind: .paragraph, required: true, choices: []),
            .init(id: "topicsOfInterest", label: "Which topics are you most interested in?", kind: .text, required: true, choices: []),
            .init(id: "readingFrequency", label: "How often do you currently read or study deeply?", kind: .choice, required: true, choices: [.init(id: "rarely", label: "Rarely"), .init(id: "weekly", label: "A few times a week"), .init(id: "daily", label: "Daily")]),
            .init(id: "contentConsumptionStyle", label: "How do you prefer to consume information?", kind: .choice, required: true, choices: [.init(id: "books", label: "Books"), .init(id: "videos", label: "Videos"), .init(id: "mixed", label: "Mixed"), .init(id: "audio", label: "Audio")]),
            .init(id: "criticalThinkingLevel", label: "How strong is your critical thinking right now?", kind: .choice, required: true, choices: [.init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "researchDepthPreference", label: "Do you prefer fast summaries or deep research?", kind: .choice, required: true, choices: [.init(id: "fast_summaries", label: "Fast summaries"), .init(id: "balanced", label: "Balanced"), .init(id: "deep_research", label: "Deep research")])
        ]),
        .init(id: "politics_2030_agenda", label: "Politics & the 2030 Agenda", schema: "politics_2030_agenda_v1", fields: [
            .init(id: "mainPoliticalGoal", label: "What do you want to understand better in politics right now?", kind: .paragraph, required: true, choices: []),
            .init(id: "politicalAwarenessLevel", label: "How would you rate your current awareness level?", kind: .choice, required: true, choices: [.init(id: "beginner", label: "Beginner"), .init(id: "intermediate", label: "Intermediate"), .init(id: "advanced", label: "Advanced")]),
            .init(id: "topicCluster", label: "Which area do you want to focus on first?", kind: .choice, required: true, choices: [.init(id: "geopolitics", label: "Geopolitics"), .init(id: "governance_policy", label: "Governance / Policy"), .init(id: "economics_power", label: "Economics / Power structures"), .init(id: "agenda_2030", label: "2030 Agenda"), .init(id: "media_narratives", label: "Media narratives"), .init(id: "mixed", label: "Mixed")]),
            .init(id: "regionsOfInterest", label: "Which countries, regions, or institutions matter most to you?", kind: .text, required: false, choices: []),
            .init(id: "newsConsumptionStyle", label: "How do you currently follow political information?", kind: .choice, required: true, choices: [.init(id: "rarely", label: "Rarely"), .init(id: "summaries", label: "Mostly summaries"), .init(id: "daily_news", label: "Daily news"), .init(id: "long_form", label: "Long-form analysis"), .init(id: "mixed", label: "Mixed")]),
            .init(id: "politicalDiscussionConfidence", label: "How confident are you discussing political issues critically?", kind: .choice, required: true, choices: [.init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "biggestPoliticalConfusion", label: "What political issue or pattern confuses you most right now?", kind: .paragraph, required: true, choices: [])
        ]),
        .init(id: "philosophy", label: "Philosophy", schema: "philosophy_v1", fields: [
            .init(id: "mainPhilosophyQuestion", label: "What is the main philosophical question you care about right now?", kind: .paragraph, required: true, choices: []),
            .init(id: "philosophyArea", label: "Which area of philosophy pulls you most right now?", kind: .choice, required: true, choices: [.init(id: "ethics", label: "Ethics"), .init(id: "meaning_purpose", label: "Meaning / Purpose"), .init(id: "logic_reasoning", label: "Logic / Reasoning"), .init(id: "self_mastery", label: "Self-mastery"), .init(id: "truth_reality", label: "Truth / Reality"), .init(id: "mixed", label: "Mixed")]),
            .init(id: "readingExperience", label: "What is your current philosophy reading level?", kind: .choice, required: true, choices: [.init(id: "none", label: "None yet"), .init(id: "basic", label: "Basic"), .init(id: "intermediate", label: "Intermediate"), .init(id: "advanced", label: "Advanced")]),
            .init(id: "preferredLearningStyle", label: "How do you prefer to explore philosophy?", kind: .choice, required: true, choices: [.init(id: "books", label: "Books"), .init(id: "lectures", label: "Lectures"), .init(id: "conversations", label: "Conversations"), .init(id: "writing", label: "Writing / journaling"), .init(id: "mixed", label: "Mixed")]),
            .init(id: "reflectionHabit", label: "How often do you reflect deeply on ideas or life questions?", kind: .choice, required: true, choices: [.init(id: "rarely", label: "Rarely"), .init(id: "weekly", label: "Weekly"), .init(id: "daily", label: "Daily")]),
            .init(id: "argumentConfidence", label: "How confident are you in breaking down arguments and ideas logically?", kind: .choice, required: true, choices: [.init(id: "low", label: "Low"), .init(id: "medium", label: "Medium"), .init(id: "high", label: "High")]),
            .init(id: "desiredPhilosophicalShift", label: "What change in perspective do you want the AI to help you build first?", kind: .paragraph, required: true, choices: [])
        ])
    ]
}

struct YHUAcademyRoadmapIntakeView: View {
    @Environment(\.dismiss) private var dismiss
    let expectedToken: String
    let onSubmitted: (String) -> Void

    @State private var focusID = ""
    @State private var level = ""
    @State private var minutes = 30
    @State private var goal = ""
    @State private var blocker = ""
    @State private var quickWin = ""
    @State private var answers: [String: String] = [:]
    @State private var saving = false
    @State private var verifying = false
    @State private var mustVerify = false
    @State private var confirmDiscard = false
    @State private var didChange = false
    @State private var message = ""

    static func canStart(_ membership: [String: Any]) -> Bool {
        membership["success"] as? Bool == true &&
            membership["canEnterAcademy"] as? Bool == true &&
            membership["hasRoadmapAccess"] as? Bool == false &&
            membership["roadmapApplication"] is NSNull
    }

    static func isFirstSetup(expectedToken: String) async throws -> Bool {
        do {
            // If an existing or legacy plan loads, leave it alone.
            _ = try await YHUAPI.requestObject("/api/academy/home", expectedToken: expectedToken)
            return false
        } catch let error as NSError where
            error.domain == "YHU" && error.code == 403 &&
            error.localizedDescription == "Roadmap access not approved yet." {
            return true
        }
    }

    private var scope: YHURoadmapScope? {
        YHURoadmapScope.catalog.first { $0.id == focusID }
    }

    private func clean(_ value: String) -> String {
        value.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func response(for question: YHURoadmapQuestion) -> String {
        clean(answers[focusID + ":" + question.id] ?? "")
    }

    private var valid: Bool {
        guard let scope, !level.isEmpty,
              clean(goal).count >= 12, clean(blocker).count >= 12 else { return false }
        return scope.fields.allSatisfy { question in
            let value = response(for: question)
            if value.isEmpty { return !question.required }
            switch question.kind {
            case .number: return Double(value)?.isFinite == true
            case .choice: return question.choices.contains { $0.id == value }
            default: return true
            }
        }
    }

    private var busy: Bool { saving || verifying }

    var body: some View {
        NavigationView {
            Form {
                Section(header: Text("Focus and Time")) {
                    YHUFormCard {
                        Picker("Main focus", selection: $focusID) {
                            Text("Select a focus").tag("")
                            ForEach(YHURoadmapScope.catalog) { option in
                                Text(option.label).tag(option.id)
                            }
                        }.pickerStyle(.menu)
                        Picker("Current level", selection: $level) {
                            Text("Select a level").tag("")
                            ForEach(["Beginner", "Intermediate", "Advanced"], id: \.self) { value in
                                Text(value).tag(value)
                            }
                        }.pickerStyle(.menu)
                        Stepper("Daily time: \(minutes) min", value: $minutes, in: 15...240, step: 15)
                    }
                }

                Section(header: Text("Your First 28 Days")) {
                    YHUFormCard {
                        TextField("What do you want to achieve?", text: $goal)
                        TextField("What is holding you back?", text: $blocker)
                        TextField("First small win (optional)", text: $quickWin)
                        Text("Be specific so the plan reflects your goal and what is holding you back.")
                            .font(.footnote).foregroundColor(.secondary)
                    }
                }

                if let scope {
                    Section(header: Text(scope.label)) {
                        YHUFormCard {
                            ForEach(scope.fields) { question in
                                questionRow(question)
                            }
                        }
                    }
                }

                Section {
                    if !message.isEmpty {
                        Text(message).foregroundColor(.secondary)
                    }
                    if busy {
                        YHULoadingLogo(message: saving ? "Building your Roadmap…" : "Checking Roadmap status…")
                    }
                    if mustVerify {
                        Button("Check Roadmap Status") { Task { await verifySubmission() } }
                            .disabled(busy)
                    } else {
                        Button("Build Roadmap") { Task { await submit() } }
                            .disabled(!valid || busy)
                    }
                }
            }
            .disabled(busy)
            .navigationTitle("Roadmap Setup")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        if didChange { confirmDiscard = true } else { dismiss() }
                    }.disabled(busy)
                }
            }
            .onChange(of: focusID) { _ in didChange = true }
            .onChange(of: level) { _ in didChange = true }
            .onChange(of: minutes) { _ in didChange = true }
            .onChange(of: goal) { _ in didChange = true }
            .onChange(of: blocker) { _ in didChange = true }
            .onChange(of: quickWin) { _ in didChange = true }
            .onChange(of: answers) { _ in didChange = true }
            .confirmationDialog("Discard this Roadmap draft?", isPresented: $confirmDiscard, titleVisibility: .visible) {
                Button("Discard Draft", role: .destructive) { dismiss() }
                Button("Keep Editing", role: .cancel) {}
            }
        }
        .navigationViewStyle(.stack)
        .interactiveDismissDisabled(didChange || busy)
    }

    @ViewBuilder
    private func questionRow(_ question: YHURoadmapQuestion) -> some View {
        let key = focusID + ":" + question.id
        let binding = Binding<String>(get: { answers[key] ?? "" }, set: { answers[key] = $0 })
        let label = question.label + (question.required ? "" : " (optional)")
        if question.kind == .choice {
            VStack(alignment: .leading, spacing: 6) {
                Text(label).font(.subheadline)
                Picker(label, selection: binding) {
                    Text("Select an answer").tag("")
                    ForEach(question.choices) { choice in
                        Text(choice.label).tag(choice.id)
                    }
                }.labelsHidden().pickerStyle(.menu).accessibilityLabel(Text(label))
            }
        } else {
            VStack(alignment: .leading, spacing: 6) {
                Text(label).font(.subheadline)
                if question.kind == .paragraph {
                    TextEditor(text: binding)
                        .frame(minHeight: 76)
                        .accessibilityLabel(Text(label))
                } else {
                    TextField("Answer", text: binding)
                        .keyboardType(question.kind == .number ? .numbersAndPunctuation : .default)
                        .accessibilityLabel(Text(label))
                }
            }
        }
    }

    @MainActor
    private func submit() async {
        guard let scope, valid, !busy, !mustVerify else { return }
        saving = true
        message = ""
        defer { saving = false }
        do {
            let status = try await YHUAPI.requestObject("/api/academy/membership-status", expectedToken: expectedToken)
            guard Self.canStart(status),
                  try await Self.isFirstSetup(expectedToken: expectedToken) else {
                if status["hasRoadmapAccess"] as? Bool == true {
                    finish("Your Roadmap is already set up. Loading it now.")
                } else {
                    message = "Roadmap setup is no longer available for this account. Close and refresh Academy."
                    mustVerify = true
                }
                return
            }
        } catch {
            message = error.localizedDescription
            return
        }
        let selectedAnswers = Dictionary(uniqueKeysWithValues: scope.fields.map { ($0.id, response(for: $0)) }
            .filter { !$0.1.isEmpty })
        do {
            let body: [String: Any] = [
                "focusArea": scope.label, "focusAreaKey": scope.id, "schemaKey": scope.schema,
                "currentLevel": level, "target30Days": clean(goal), "dailyMinutes": String(minutes),
                "dailyHours": String(Double(minutes) / 60), "weeklyHours": String(Double(minutes * 7) / 60),
                "blockerText": clean(blocker), "firstQuickWin": clean(quickWin), "scopeAnswers": selectedAnswers
            ]
            let reply = try await YHUAPI.requestObject("/api/academy/roadmap-apply",
                method: "POST", json: body, expectedToken: expectedToken, timeout: 100)
            guard reply["success"] as? Bool == true, reply["hasRoadmapAccess"] as? Bool == true else {
                message = "The server did not confirm the Roadmap. Check its status before trying again."
                mustVerify = true
                return
            }
            finish("Roadmap setup saved. Loading your plan.")
        } catch {
            message = "The save was not confirmed. Check Roadmap status before submitting again."
            mustVerify = true
        }
    }

    @MainActor
    private func verifySubmission() async {
        guard !busy else { return }
        verifying = true
        defer { verifying = false }
        do {
            let status = try await YHUAPI.requestObject("/api/academy/membership-status", expectedToken: expectedToken)
            if status["hasRoadmapAccess"] as? Bool == true {
                finish("Roadmap setup saved. Loading your plan.")
            } else if Self.canStart(status) {
                message = "No saved Roadmap yet. Wait a moment and check again before retrying from the Roadmap screen."
            } else {
                message = "Setup is not available for this account. Close and refresh Academy."
            }
        } catch {
            message = error.localizedDescription
        }
    }

    private func finish(_ notice: String) {
        guard (try? YHUKeychain.read()) == expectedToken else { return }
        didChange = false
        onSubmitted(notice)
        dismiss()
    }
}
