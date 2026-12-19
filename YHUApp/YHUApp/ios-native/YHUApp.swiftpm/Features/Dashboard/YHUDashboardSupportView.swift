import SwiftUI
import Foundation

private struct YHUSupportCategory: Identifiable {
    let id: String
    let label: String
    let hint: String
    let prompt: String
}

private enum YHUSupportContent {
    static let conversationId = "dashboard_ticket_main"

    static let welcome =
        "What is your issue? Choose the closest category. You can report a bug, ask about access, or ask how Academy, Plazas, and Federation work."

    static let categories: [YHUSupportCategory] = [
        .init(
            id: "general",
            label: "General Support",
            hint: "Use this if the issue does not fit a specific category.",
            prompt: "Describe your issue, what you clicked, and what happened."
        ),
        .init(
            id: "platform_guide",
            label: "Platform Guide / Divisions",
            hint: "Questions about what Academy, Plazas, or Federation does and how the three divisions work together.",
            prompt: "Ask about Academy, Plazas, Federation, or how the YH Universe divisions work."
        ),
        .init(
            id: "earning_paths",
            label: "Earning / Money Paths",
            hint: "Questions about Academy, Plazas, Federation, referrals, missions, opportunities, or deal rooms.",
            prompt: "Tell us which earning path you need help with."
        ),
        .init(
            id: "billing",
            label: "Billing & Payments",
            hint: "Payment problems, invoices, checkout, OxaPay, Stripe, failed payment, or billing questions.",
            prompt: "Tell us the payment method, plan, amount, and what went wrong."
        ),
        .init(
            id: "academy",
            label: "Academy",
            hint: "Roadmap, missions, Academy access, AI Coach, lessons, community feed, or application issues.",
            prompt: "Tell us which Academy feature is affected."
        ),
        .init(
            id: "federation",
            label: "Federation",
            hint: "Federation application, access, directory, deal rooms, networking, or YHF badge issues.",
            prompt: "Tell us what Federation page or action is causing the issue."
        ),
        .init(
            id: "plazas",
            label: "Plazas",
            hint: "Plaza access, Patron application, regional Plaza, marketplace, meetups, or profile issues.",
            prompt: "Tell us which Plaza feature is affected and what result you expected."
        ),
        .init(
            id: "profile",
            label: "Profile / Edit Profile",
            hint: "Avatar, cover photo, username, bio, skills, marketplace readiness, or profile save issues.",
            prompt: "Tell us what profile field you changed and whether it saved."
        ),
        .init(
            id: "login_account",
            label: "Login / Account Access",
            hint: "Login, OTP, password reset, session expiry, account access, or auth issues.",
            prompt: "Tell us what login/account step failed and what message you saw."
        ),
        .init(
            id: "subscriptions",
            label: "Subscriptions / Unsubscribe",
            hint: "Active subscription visibility, unsubscribe, renewal, cancellation, or plan status.",
            prompt: "Tell us which subscription or badge plan you are managing."
        ),
        .init(
            id: "verification_badge",
            label: "Verification Badge",
            hint: "YHA/YHF badge payment, activation, visibility, or verified status issues.",
            prompt: "Tell us which badge is affected and what status you see."
        ),
        .init(
            id: "messages",
            label: "Messages / Business Chats",
            hint: "Private messages, group chats, Business Chats, replies, unread states, or chat problems.",
            prompt: "Tell us which conversation type is affected and what failed."
        ),
        .init(
            id: "applications",
            label: "Applications / Pending Approval",
            hint: "Academy, Plaza, Federation applications, pending status, rejected status, or enter-button problems.",
            prompt: "Tell us which application is affected and its current status."
        ),
        .init(
            id: "technical_bug",
            label: "Technical Bug / UI Issue",
            hint: "Broken button, loader, visual glitch, console error, mobile layout, or unexpected behavior.",
            prompt: "Describe the bug, device/browser, page, and steps to reproduce it."
        ),
        .init(
            id: "uploads_media",
            label: "Uploads / Media",
            hint: "Image, avatar, cover, post media, video, or file upload issues.",
            prompt: "Tell us what you uploaded and what happened."
        ),
        .init(
            id: "referrals_commissions",
            label: "Referrals / Commissions",
            hint: "Referral code, invited users, payout, commission activity, or reward tracking issues.",
            prompt: "Tell us which referral or commission item looks wrong."
        ),
        .init(
            id: "other",
            label: "Other",
            hint: "Use this when none of the listed categories match.",
            prompt: "Describe the issue clearly with any useful context."
        )
    ]
}

private struct YHUSupportMessage: Identifiable {
    let id: String
    let role: String
    let text: String

    init(
        _ source: [String: Any],
        index: Int
    ) {
        let identifier = source["id"] as? String ?? ""

        id = identifier.isEmpty
            ? "entry-\(index)"
            : identifier

        role = (source["role"] as? String) == "user"
            ? "user"
            : "assistant"

        text = (
            source["text"] as? String
            ?? source["message"] as? String
            ?? source["content"] as? String
            ?? ""
        ).trimmingCharacters(
            in: .whitespacesAndNewlines
        )
    }
}

struct YHUDashboardSupportView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss

    @State private var categoryId = "general"
    @State private var messageText = ""
    @State private var messages: [YHUSupportMessage] = []

    @State private var loading = false
    @State private var sending = false
    @State private var feedback = ""
    @State private var ticketCode = ""

    private var category: YHUSupportCategory {
        YHUSupportContent.categories.first {
            $0.id == categoryId
        } ?? YHUSupportContent.categories[0]
    }

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                VStack(spacing: 0) {
                    VStack(
                        alignment: .leading,
                        spacing: 11
                    ) {
                        HStack(spacing: 12) {
                            AsyncImage(
                                url: URL(
                                    string:
                                        "/assets/yh-ai-robot-avatar.png",
                                    relativeTo: YHUAPI.baseURL
                                )
                            ) { image in
                                image
                                    .resizable()
                                    .scaledToFill()
                            } placeholder: {
                                Image(
                                    systemName:
                                        "bubble.left.and.bubble.right.fill"
                                )
                            }
                            .frame(width: 42, height: 42)
                            .clipShape(
                                RoundedRectangle(
                                    cornerRadius: 11
                                )
                            )

                            VStack(
                                alignment: .leading,
                                spacing: 3
                            ) {
                                Text(YHUNativeCopy.text("ui.static.support ticket", language: yhuAccountScreenLanguage, fallback: "SUPPORT TICKET"))
                                    .font(YHUFont.text(.caption2).bold())
                                    .foregroundColor(
                                        YHUTheme.accent
                                    )

                                YHUStaticText("YH Dashboard Assistant", key: "yh dashboard assistant")
                                    .font(YHUFont.text(.headline))
                                    .foregroundColor(YHUTheme.text)
                            }
                        }

                        Text(
                            YHUNativeCopy.text("ui.static.choose a category and explain the issue.", language: yhuAccountScreenLanguage, fallback: "Choose a category and explain the issue.")
                        )
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.muted)

                        Picker(
                            "What is your issue?",
                            selection: $categoryId
                        ) {
                            ForEach(
                                YHUSupportContent.categories
                            ) { item in
                                Text(item.label)
                                    .tag(item.id)
                            }
                        }
                        .pickerStyle(.menu)
                        .tint(YHUTheme.accent)

                        Text(category.hint)
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)

                        if !ticketCode.isEmpty {
                            Text(
                                "Support ticket: \(ticketCode)"
                            )
                            .font(YHUFont.text(.caption).bold())
                            .foregroundColor(YHUTheme.success)
                        }

                        if !feedback.isEmpty {
                            Text(feedback)
                                .font(YHUFont.text(.caption))
                                .foregroundColor(YHUTheme.warning)
                        }
                    }
                    .frame(
                        maxWidth: .infinity,
                        alignment: .leading
                    )
                    .padding(16)

                    Divider()
                        .background(
                            YHUTheme.accent.opacity(0.2)
                        )

                    ScrollViewReader { proxy in
                        ScrollView {
                            LazyVStack(
                                alignment: .leading,
                                spacing: 12
                            ) {
                                if loading {
                                    ProgressView(
                                        "Loading assistant history..."
                                    )
                                    .tint(YHUTheme.accent)
                                }

                                ForEach(messages) { message in
                                    VStack(
                                        alignment: .leading,
                                        spacing: 5
                                    ) {
                                        Text(
                                            message.role == "user"
                                                ? "You"
                                                : "YH Assistant"
                                        )
                                        .font(YHUFont.text(.caption).bold())
                                        .foregroundColor(
                                            YHUTheme.accent
                                        )

                                        Text(message.text)
                                            .font(YHUFont.text(.subheadline))
                                            .foregroundColor(YHUTheme.text)
                                            .textSelection(.enabled)
                                    }
                                    .padding(13)
                                    .frame(
                                        maxWidth: .infinity,
                                        alignment:
                                            message.role == "user"
                                                ? .trailing
                                                : .leading
                                    )
                                    .background(
                                        message.role == "user"
                                            ? YHUTheme.action.opacity(0.19)
                                            : YHUTheme.text.opacity(0.06)
                                    )
                                    .clipShape(
                                        RoundedRectangle(
                                            cornerRadius: 12
                                        )
                                    )
                                    .id(message.id)
                                }

                                if sending {
                                    ProgressView(
                                        "Sending support ticket..."
                                    )
                                    .tint(YHUTheme.accent)
                                }
                            }
                            .padding(16)
                        }
                        .onChange(of: messages.count) { _ in
                            if let last = messages.last {
                                withAnimation {
                                    proxy.scrollTo(
                                        last.id,
                                        anchor: .bottom
                                    )
                                }
                            }
                        }
                    }

                    Divider()
                        .background(
                            YHUTheme.accent.opacity(0.2)
                        )

                    VStack(
                        alignment: .leading,
                        spacing: 10
                    ) {
                        ZStack(alignment: .topLeading) {
                            if messageText.isEmpty {
                                Text(category.prompt)
                                    .font(YHUFont.text(.footnote))
                                    .foregroundColor(
                                        YHUTheme.muted
                                    )
                                    .padding(.top, 12)
                                    .padding(.leading, 9)
                            }

                            TextEditor(
                                text: $messageText
                            )
                            .frame(height: 85)
                            .padding(5)
                        }
                        .background(
                            YHUTheme.text.opacity(0.06)
                        )
                        .clipShape(
                            RoundedRectangle(
                                cornerRadius: 12
                            )
                        )

                        Button {
                            Task {
                                await send()
                            }
                        } label: {
                            Label(
                                sending
                                    ? YHUNativeCopy.text("ui.static.sending...", language: commonActionLanguage, fallback: "Sending...")
                                    : "Send Support Ticket",
                                systemImage: "paperplane.fill"
                            )
                            .frame(maxWidth: .infinity)
                            .padding(9)
                        }
                        .buttonStyle(YHUWebPrimaryButtonStyle())
                        .disabled(
                            sending
                            ||
                            messageText.trimmingCharacters(
                                in: .whitespacesAndNewlines
                            ).isEmpty
                        )
                    }
                    .padding(14)
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.support", language: yhuAccountScreenLanguage, fallback: "Support"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .task {
            _ = await loadHistory()
        }
    }

    @MainActor
    private func loadHistory() async -> Bool {
        loading = true

        defer {
            loading = false
        }

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/dashboard/assistant/messages?conversationId=\(YHUSupportContent.conversationId)"
                )

            let raw =
                response["messages"] as? [[String: Any]]
                ?? []

            messages = raw.isEmpty
                ? [
                    YHUSupportMessage(
                        [
                            "role": "assistant",
                            "text": YHUSupportContent.welcome
                        ],
                        index: 0
                    )
                  ]
                : raw.enumerated().map {
                    YHUSupportMessage(
                        $0.element,
                        index: $0.offset
                    )
                  }

            feedback = ""
            return true
        } catch {
            if messages.isEmpty {
                messages = [
                    YHUSupportMessage(
                        [
                            "role": "assistant",
                            "text":
                                "Assistant history could not be loaded. You can still send a message."
                        ],
                        index: 0
                    )
                ]
            }

            feedback = error.localizedDescription
            return false
        }
    }

    @MainActor
    private func send() async {
        let details =
            messageText.trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        guard !details.isEmpty,
              !sending else {
            return
        }

        sending = true
        feedback = ""

        defer {
            sending = false
        }

        let ticketMessage =
            "Issue Category: \(category.label)\nIssue Details: \(details)"

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/dashboard/assistant/chat",
                    method: "POST",
                    json: [
                        "conversationId":
                            YHUSupportContent.conversationId,
                        "message":
                            ticketMessage,
                        "ticketDetails":
                            details,
                        "issueCategory":
                            category.id,
                        "issueCategoryLabel":
                            category.label,
                        "contextHint":
                            "dashboard_ticket:\(category.id)"
                    ]
                )

            messageText = ""

            let ticket =
                response["supportTicket"]
                    as? [String: Any]
                ?? [:]

            if let code = ticket["ticketCode"]
                as? String {
                ticketCode = code
            }

            let loaded = await loadHistory()

            if !loaded {
                let previous = messages

                messages = previous + [
                    YHUSupportMessage(
                        [
                            "role": "user",
                            "text": ticketMessage
                        ],
                        index: previous.count
                    ),
                    YHUSupportMessage(
                        [
                            "role": "assistant",
                            "text":
                                response["reply"] as? String
                                ?? "Your message was received."
                        ],
                        index: previous.count + 1
                    )
                ]
            }
        } catch {
            feedback = error.localizedDescription

            // Keep the draft for retry.
            // A failed request is not a confirmed ticket.
        }
    }
}
