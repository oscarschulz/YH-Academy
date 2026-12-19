import SwiftUI

struct YHUPasswordRecoveryView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var accountCopyLanguage = "en"
    let onBackToLogin: () -> Void

    private enum Step: Hashable {
        case email, verify, reset, done
    }

    @State private var step: Step = .email
    @State private var email = ""
    @State private var code = ""
    @State private var resetToken = ""
    @State private var newPassword = ""
    @State private var confirmPassword = ""
    @State private var showPassword = false
    @State private var busy = false
    @State private var notice: String?

    var body: some View {
        YHUAuthCard { _ in
            VStack(spacing: 18) {
                Image("YHULogo", bundle: YHUAssets.bundle)
                    .resizable().scaledToFit()
                    .frame(width: 76, height: 76)
                    .shadow(color: YHUTheme.action.opacity(0.25), radius: 18, x: 0, y: 10)
                Text(title)
                    .font(YHUFont.title(.title2, size: 24))
                    .foregroundColor(YHUTheme.text)
                    .multilineTextAlignment(.center)
                Text(subtitle)
                    .font(.system(size: 14))
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)
                if let notice {
                    Text(notice)
                        .foregroundColor(YHUTheme.error).font(YHUFont.text(.footnote))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityIdentifier("yhuRecoveryError")
                }
                recoveryStep
                    .id(step)
                    .yhuEntrance(duration: 0.35)
            }
        }
        .onDisappear { resetToken = ""; newPassword = ""; confirmPassword = "" }
    }

    @ViewBuilder
    private var recoveryStep: some View {
        switch step {
        case .email: emailForm
        case .verify: verificationForm
        case .reset: passwordForm
        case .done: completionView
        }
    }

    private var title: String {
        switch step {
        case .email: return "Reset Password"
        case .verify: return "Verify Reset Code"
        case .reset: return "Create New Password"
        case .done: return "Password Changed!"
        }
    }

    private var subtitle: String {
        switch step {
        case .email:
            return "Enter your registered email address to receive a recovery code."
        case .verify:
            return "Enter the code sent to \(email)."
        case .reset:
            return "Set a new password for your YHU account."
        case .done:
            return "Your password has been successfully updated."
        }
    }

    private var emailForm: some View {
        VStack(spacing: 15) {
            TextField("you@email.com", text: $email)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.emailAddress)
                .textContentType(.emailAddress)
                .accessibilityIdentifier("yhuRecoveryEmail")
                .yhuRecoveryField()

            actionButton("Send Recovery Code") {
                Task { await sendRecoveryCode() }
            }

            Button(
                YHUNativeCopy.text("ui.static.cancel & back to login", language: yhuAccountScreenLanguage, fallback: "Cancel & Back to Login"),
                action: onBackToLogin
            )
            .foregroundColor(YHUTheme.accent)
            .disabled(busy)
        }
    }

    private var verificationForm: some View {
        VStack(spacing: 15) {
            TextField(YHUNativeCopy.text("ui.static.6-digit reset code", language: yhuAccountScreenLanguage, fallback: "6-digit reset code"), text: $code)
                .keyboardType(.numberPad)
                .textContentType(.oneTimeCode)
                .onChange(of: code) { newValue in
                    code = String(
                        newValue.filter { "0123456789".contains($0) }.prefix(6)
                    )
                }
                .accessibilityIdentifier("yhuRecoveryCode")
                .yhuRecoveryField()

            actionButton("Verify Code") {
                Task { await verifyRecoveryCode() }
            }

            Button(YHUNativeCopy.text("ui.static.resend recovery code", language: yhuAccountScreenLanguage, fallback: "Resend Recovery Code")) {
                Task { await sendRecoveryCode() }
            }
            .disabled(busy)
            .foregroundColor(YHUTheme.accent)

            Button(
                YHUNativeCopy.text("ui.static.cancel request", language: yhuAccountScreenLanguage, fallback: "Cancel Request"),
                action: onBackToLogin
            )
            .foregroundColor(YHUTheme.muted)
            .disabled(busy)
        }
    }

    private var passwordForm: some View {
        VStack(spacing: 15) {
            Group {
                if showPassword {
                    TextField(
                        YHUNativeCopy.text("ui.static.new password", language: accountCopyLanguage, fallback: "New Password"),
                        text: $newPassword
                    )
                    TextField(
                        YHUNativeCopy.text("ui.static.confirm new password", language: accountCopyLanguage, fallback: "Confirm New Password"),
                        text: $confirmPassword
                    )
                } else {
                    SecureField(
                        YHUNativeCopy.text("ui.static.new password", language: accountCopyLanguage, fallback: "New Password"),
                        text: $newPassword
                    )
                    SecureField(
                        YHUNativeCopy.text("ui.static.confirm new password", language: accountCopyLanguage, fallback: "Confirm New Password"),
                        text: $confirmPassword
                    )
                }
            }
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .yhuRecoveryField()

            Toggle(
                "Show passwords",
                isOn: $showPassword
            )
            .tint(YHUTheme.accent)
            .foregroundColor(YHUTheme.text)

            actionButton("Save New Password →") {
                Task { await saveNewPassword() }
            }
        }
    }

    private var completionView: some View {
        VStack(spacing: 17) {
            Image(systemName: "checkmark.seal.fill")
                .font(.system(size: 50))
                .foregroundColor(YHUTheme.accent)

            YHUPrimaryButton(
                title: YHUNativeCopy.text("ui.static.back to login", language: accountCopyLanguage, fallback: "Back to Login"),
                action: onBackToLogin
            )
        }
    }

    private func actionButton(
        _ label: String,
        action: @escaping () -> Void
    ) -> some View {
        YHUPrimaryButton(
            title: busy ? "Please wait..." : label,
            action: action
        )
        .disabled(busy)
    }

    @MainActor
    private func sendRecoveryCode() async {
        let cleanEmail = email
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        guard !busy else { return }

        guard cleanEmail.contains("@"),
              cleanEmail.contains(".") else {
            notice = "Enter a valid registered email address."
            return
        }

        busy = true
        notice = nil
        defer { busy = false }

        do {
            _ = try await YHUAPI.request(
                "/api/forgot-password",
                method: "POST",
                json: ["email": cleanEmail]
            )

            email = cleanEmail
            resetToken = ""
            code = ""
            step = .verify
        } catch {
            notice = error.localizedDescription
        }
    }

    @MainActor
    private func verifyRecoveryCode() async {
        guard !busy else { return }

        guard code.count == 6 else {
            notice = "Enter the 6-digit recovery code."
            return
        }

        busy = true
        notice = nil
        defer { busy = false }

        do {
            let reply = try await YHUAPI.request(
                "/api/verify-forgot-otp",
                method: "POST",
                json: [
                    "email": email,
                    "otpCode": code
                ]
            )

            guard let proof = reply.resetToken,
                  proof.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil else {
                notice = "Secure recovery is not enabled on the server yet. Please contact support."
                return
            }
            resetToken = proof
            code = ""
            step = .reset
        } catch let error as YHUAPIError {
            if ["reset_code_invalid", "reset_code_attempts_exceeded"].contains(error.reply?.code ?? "") {
                code = ""
                resetToken = ""
            }
            notice = error.localizedDescription
        } catch {
            notice = error.localizedDescription
        }
    }

    @MainActor
    private func saveNewPassword() async {
        guard !busy else { return }

        guard !resetToken.isEmpty else {
            notice = "Request and verify a new recovery code."
            step = .verify
            return
        }
        guard (8...128).contains(newPassword.utf16.count) else {
            notice = "Password must be between 8 and 128 characters."
            return
        }

        guard newPassword == confirmPassword else {
            notice = "Passwords do not match."
            return
        }

        busy = true
        notice = nil
        defer { busy = false }

        do {
            _ = try await YHUAPI.request(
                "/api/reset-password",
                method: "POST",
                json: [
                    "email": email,
                    "newPassword": newPassword,
                    "resetToken": resetToken
                ]
            )

            newPassword = ""
            confirmPassword = ""
            code = ""
            resetToken = ""
            step = .done
        } catch {
            notice = error.localizedDescription
            if let apiError = error as? YHUAPIError,
               apiError.reply?.code == "reset_proof_invalid" ||
               apiError.status == 403 || apiError.status == 409 ||
               YHUAPI.requiresFreshLogin(apiError) {
                resetToken = ""
                code = ""
                newPassword = ""
                confirmPassword = ""
                step = .verify
            }
        }
    }
}

private struct YHURecoveryFieldModifier: ViewModifier {
    func body(content: Content) -> some View {
        content
            .font(.system(size: 15))
            .foregroundColor(YHUTheme.text)
            .tint(YHUTheme.accent)
            .padding(14)
            .background(YHUTheme.background)
            .clipShape(
                RoundedRectangle(cornerRadius: 12)
            )
            .overlay(
                RoundedRectangle(cornerRadius: 12)
                    .stroke(
                        YHUTheme.accent.opacity(0.25)
                    )
            )
    }
}

private extension View {
    func yhuRecoveryField() -> some View {
        modifier(YHURecoveryFieldModifier())
    }
}
