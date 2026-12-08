import SwiftUI

struct YHUAcademyCoachView: View {
    @Environment(\.colorScheme) private var colorScheme
    private struct Message: Identifiable {
        let id: String
        let role: String
        let text: String
    }
    private struct Mentor { let value: String; let label: String }
    private let mentors: [Mentor] = [
        .init(value: "", label: "General Coach"), .init(value: "alex_hormozi", label: "Alex Hormozi"),
        .init(value: "elon_musk", label: "Elon Musk"), .init(value: "mark_zuckerberg", label: "Mark Zuckerberg"),
        .init(value: "steve_jobs", label: "Steve Jobs"), .init(value: "naval_ravikant", label: "Naval Ravikant"),
        .init(value: "sam_altman", label: "Sam Altman"), .init(value: "warren_buffett", label: "Warren Buffett"),
        .init(value: "jeff_bezos", label: "Jeff Bezos"), .init(value: "julius_caesar", label: "Julius Caesar"),
        .init(value: "alexander_the_great", label: "Alexander The Great"), .init(value: "marcus_aurelius", label: "Marcus Aurelius"),
        .init(value: "seneca", label: "Seneca"), .init(value: "epictetus", label: "Epictetus"),
        .init(value: "socrates", label: "Socrates"), .init(value: "plato", label: "Plato"),
        .init(value: "aristotle", label: "Aristotle"), .init(value: "confucius", label: "Confucius"),
        .init(value: "sun_tzu", label: "Sun Tzu"), .init(value: "niccolo_machiavelli", label: "Niccolò Machiavelli")
    ]
    @State private var messages: [Message] = []
    @State private var draft = ""
    @State private var selected = ""
    @State private var access = false
    @State private var loading = false
    @State private var loaded = false
    @State private var sending = false
    @State private var needsReload = false
    @State private var errorText = ""
    @State private var accessError = ""
    @State private var responseInfo = ""
    @State private var boundToken: String?

    private let historyRoute = "/api/academy/assistant/messages?conversationId=coach_main"
    private var cleanDraft: String { draft.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(spacing: 8) {
            HStack {
                Text("Academy AI Coach").font(.headline)
                Spacer()
            }.padding(.horizontal)
            Picker("Learn From", selection: $selected) {
                ForEach(access ? mentors : Array(mentors.prefix(1)), id: \.value) { option in Text(option.label).tag(option.value) }
            }.disabled(loading || sending)
            if !access { Text(accessError.isEmpty ? "Learn From requires an active YHA badge or Learn From entitlement. Manage your YHA badge in Settings." : accessError).font(.caption).foregroundColor(.secondary).padding(.horizontal) }
            if !errorText.isEmpty { Text(errorText).font(.footnote).foregroundColor(YHUTheme.warning).padding(.horizontal) }
            if !responseInfo.isEmpty { Text(responseInfo).font(.caption).foregroundColor(.secondary) }
            ScrollViewReader { proxy in
                YHUPullToRefreshScrollView(action: { await load() }) {
                    LazyVStack(alignment: .leading, spacing: 12) {
                        if loading { YHULoadingLogo(message: "Loading coach history…") }
                        if loaded && messages.isEmpty { Text("Ask your coach about your Roadmap, goals, or next mission.").foregroundColor(.secondary) }
                        ForEach(messages) { item in
                            HStack {
                                if item.role == "user" { Spacer(minLength: 20) }
                                VStack(alignment: .leading, spacing: 5) {
                                    Text(item.role == "user" ? "You" : "Academy Coach").font(.caption.bold()).foregroundColor(YHUTheme.cyan)
                                    Text(item.text)
                                        .foregroundColor(colorScheme == .light ? YHUTheme.text : nil)
                                        .textSelection(.enabled)
                                }
                                .padding(12)
                                .background(colorScheme == .light
                                    ? (item.role == "user" ? YHUTheme.raised : YHUTheme.surface)
                                    : YHUDash.panel)
                                .cornerRadius(12)
                                if item.role != "user" { Spacer(minLength: 20) }
                            }.id(item.id)
                        }
                        if sending { YHULoadingLogo(message: "Coach is responding…") }
                        Color.clear.frame(height: 1).id("coach-bottom")
                    }.padding().frame(maxWidth: 760).frame(maxWidth: .infinity)
                }
                .onChange(of: messages.count) { _ in proxy.scrollTo("coach-bottom", anchor: .bottom) }
            }
            HStack(alignment: .bottom, spacing: 12) {
                TextEditor(text: $draft)
                    .yhuLightEditorSurface()
                    .frame(height: 70)
                    .accessibilityLabel("Coach message")
                    .disabled(sending || !loaded || needsReload)
                Button { Task { await send() } } label: { Image(systemName: "paperplane.fill").padding(10) }
                    .accessibilityLabel("Send to coach").buttonStyle(.borderedProminent)
                    .disabled(cleanDraft.isEmpty || sending || loading || !loaded || needsReload || (!selected.isEmpty && !access))
            }
            .padding(12)
            .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 12))
            .yhuCardLining(cornerRadius: 12)
            .frame(maxWidth: 760)
            .padding(.horizontal)
        }
        .background(YHUTheme.background.ignoresSafeArea())
        .navigationTitle("AI Coach").navigationBarTitleDisplayMode(.inline)
        .task { await load() }
    }

    private func decode(_ reply: [String: Any]) throws -> [Message] {
        guard let records = reply["messages"] as? [[String: Any]] else {
            throw NSError(domain: "YHU", code: 502, userInfo: [NSLocalizedDescriptionKey: "Invalid coach history response."])
        }
        return records.enumerated().compactMap { index, item in
            let role = YHUDash.text(item, "role")
            let text = YHUDash.text(item, "text", "content")
            guard ["user", "assistant"].contains(role), !text.isEmpty else { return nil }
            return Message(id: "coach-\(index)", role: role, text: text)
        }
    }

    @MainActor private func sessionIsCurrent(_ token: String) -> Bool {
        guard !Task.isCancelled else { return false }
        if (try? YHUKeychain.read()) == token { return true }
        loaded = false; messages = []; draft = ""; access = false; selected = ""
        errorText = "Your account changed. Reopen Academy."
        return false
    }

    @MainActor private func load() async {
        guard !loading, !sending else { return }
        guard let token = try? YHUKeychain.read(), boundToken == nil || boundToken == token else { loaded = false; messages = []; draft = ""; selected = ""; access = false; errorText = "Your account changed. Reopen Academy."; return }
        boundToken = token
        loading = true; errorText = ""; accessError = ""
        defer { loading = false }
        do {
            let reply = try await YHUAPI.requestObject(historyRoute, expectedToken: token)
            guard sessionIsCurrent(token) else { return }
            messages = try decode(reply)
            loaded = true; needsReload = false
        } catch { guard sessionIsCurrent(token) else { return }; loaded = false; messages = []; errorText = error.localizedDescription }
        do {
            let reply = try await YHUAPI.requestObject("/api/payments/academy/learn-from-access", expectedToken: token)
            guard sessionIsCurrent(token) else { return }
            access = YHUDash.object(reply["access"])["active"] as? Bool == true
        } catch { guard sessionIsCurrent(token) else { return }; access = false; accessError = "Learn From entitlement could not be verified." }
        if !access { selected = "" }
    }

    @MainActor private func send() async {
        guard loaded, !sending, !loading, !needsReload, !cleanDraft.isEmpty, selected.isEmpty || access, let boundToken else { return }
        guard sessionIsCurrent(boundToken) else { return }
        let text = cleanDraft
        let mentor = selected
        sending = true; errorText = ""; responseInfo = ""
        defer { sending = false }
        do {
            let reply = try await YHUAPI.requestObject("/api/academy/assistant/chat", method: "POST", json: ["conversationId": "coach_main", "message": text, "contextHint": mentor.isEmpty ? "academy_modal" : "academy_modal_learn_from_" + mentor, "learnFrom": mentor], expectedToken: boundToken, timeout: 120)
            guard sessionIsCurrent(boundToken) else { return }
            let response = YHUDash.text(reply, "reply")
            guard !response.isEmpty else { needsReload = true; errorText = "Reply not confirmed. Pull down to refresh the chat before sending again."; return }
            draft = ""
            if reply["fallback"] as? Bool == true { responseInfo = "Coach returned a fallback response." }
            do {
                let history = try await YHUAPI.requestObject(historyRoute, expectedToken: boundToken)
                guard sessionIsCurrent(boundToken) else { return }
                messages = try decode(history)
            } catch {
                guard sessionIsCurrent(boundToken) else { return }
                messages.append(Message(id: UUID().uuidString, role: "user", text: text))
                messages.append(Message(id: UUID().uuidString, role: "assistant", text: response))
                needsReload = true; errorText = "Reply received. Pull down to refresh the chat before sending again."
            }
        } catch {
            guard sessionIsCurrent(boundToken) else { return }
            needsReload = true; errorText = error.localizedDescription + " Pull down to refresh the chat before retrying."
        }
    }
}
