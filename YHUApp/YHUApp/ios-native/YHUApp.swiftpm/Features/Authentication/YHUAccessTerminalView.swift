import SwiftUI

struct YHUAccessTerminalView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var accountCopyLanguage = "en"
    @EnvironmentObject private var session: YHUSession

    let initialVerificationEmail: String?
    let onCreateAccount: () -> Void
    let onForgotPassword: () -> Void
    let onVerificationBackToLogin: (() -> Void)?

    @State private var identifier = ""
    @State private var password = ""
    @State private var showPassword = false
    @State private var verificationRequired = false
    @State private var verificationInitialized = false
    @State private var verificationEmail = ""
    @State private var verificationCode = ""
    @State private var otpExpiresAt = Date()
    @State private var busy = false
    @State private var notice: String?

    @FocusState private var focusedField: String?

    var body: some View {
        YHUAuthCard { _ in
            VStack(spacing: 0) {
                loginHeader
                if let notice {
                    Text(notice)
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.error)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(.bottom, 12)
                        .accessibilityIdentifier("yhuLoginError")
                }
                if verificationRequired { otpContent } else { loginContent }
            }
        }
        .onAppear {
            guard !verificationInitialized else { return }
            verificationInitialized = true
            if let email = initialVerificationEmail?
                .trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty {
                verificationEmail = email.lowercased()
                verificationCode = ""
                verificationRequired = true
                otpExpiresAt = Date().addingTimeInterval(120)
            }
        }
    }

    private var loginHeader: some View {
        VStack(spacing: 6) {
            Image("YHULogo", bundle: YHUAssets.bundle)
                .resizable()
                .scaledToFit()
                .frame(width: 76, height: 76)
                .shadow(color: YHUTheme.action.opacity(0.25), radius: 18, x: 0, y: 10)
                .accessibilityLabel("Young Hustlers Universe")
            Text(verificationRequired ? "YOUNG HUSTLERS UNIVERSE" : "Access Terminal")
                .font(YHUFont.title(.title2, size: verificationRequired ? 21 : 25))
                .foregroundColor(YHUTheme.text)
                .multilineTextAlignment(.center)
                .padding(.top, 10)
            Text(verificationRequired
                 ? "Enter the verification code sent to your email."
                 : "Secure entry to your divisions")
                .font(.system(size: 13))
                .foregroundColor(YHUTheme.muted)
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(.bottom, 26)
    }

    private var loginContent: some View {
        VStack(alignment: .leading, spacing: 16) {
            fieldLabel("Email or username")

            HStack(spacing: 11) {
                Image(systemName: "envelope")
                    .foregroundColor(YHUTheme.muted)

                TextField(
                    "you@example.com",
                    text: $identifier
                )
                .textContentType(.username)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .keyboardType(.emailAddress)
                .submitLabel(.next)
                .focused($focusedField, equals: "identifier")
                .onSubmit { focusedField = "password" }
                .accessibilityIdentifier(
                    "yhuLoginIdentifier"
                )
            }
            .modifier(YHULoginFieldStyle(focused: focusedField == "identifier"))

            fieldLabel("Password")

            HStack(spacing: 11) {
                Image(systemName: "lock")
                    .foregroundColor(YHUTheme.muted)

                Group {
                    if showPassword {
                        TextField(
                            YHUNativeCopy.text("ui.static.enter your password", language: yhuAccountScreenLanguage, fallback: "Enter your password"),
                            text: $password
                        )
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    } else {
                        SecureField(
                            YHUNativeCopy.text("ui.static.enter your password", language: yhuAccountScreenLanguage, fallback: "Enter your password"),
                            text: $password
                        )
                        .textContentType(.password)
                    }
                }
                .focused($focusedField, equals: "password")
                .submitLabel(.go)
                .onSubmit(submitLogin)
                .accessibilityIdentifier(
                    "yhuLoginPassword"
                )

                Button(
                    showPassword ? "Hide" : "Show"
                ) {
                    showPassword.toggle()
                }
                .font(
                    .system(
                        size: 12,
                        weight: .semibold
                    )
                )
                .foregroundColor(YHUTheme.accent)
            }
            .modifier(YHULoginFieldStyle(focused: focusedField == "password"))

            Button(
                YHUNativeCopy.text("ui.static.forgot password?", language: yhuAccountScreenLanguage, fallback: "Forgot password?"),
                action: onForgotPassword
            )
            .font(.system(size: 13))
            .disabled(busy)
            .foregroundColor(YHUTheme.accent)
            .frame(
                maxWidth: .infinity,
                alignment: .trailing
            )

            Button(action: submitLogin) {
                HStack(spacing: 9) {
                    if busy {
                        ProgressView()
                            .tint(YHUTheme.accent)
                    }

                    Text(
                        busy
                        ? "Signing in..."
                        : "Sign In →"
                    )
                    .font(
                        .system(
                            size: 15,
                            weight: .bold
                        )
                    )
                }
                .foregroundColor(YHUTheme.text)
                .frame(
                    maxWidth: .infinity,
                    minHeight: 54
                )
                .yhuPrimarySurface(radius: 13)
            }
            .buttonStyle(YHUPressButtonStyle())
            .disabled(busy)
            .accessibilityIdentifier("yhuSignIn")

            HStack(spacing: 4) {
                YHUStaticText("No account yet?", key: "no account yet?")
                    .foregroundColor(YHUTheme.muted)

                Button(
                    YHUNativeCopy.text("ui.static.create your passport", language: yhuAccountScreenLanguage, fallback: "Create your passport"),
                    action: onCreateAccount
                )
                .foregroundColor(YHUTheme.accent)
                .font(.system(size: 13, weight: .bold))
                .disabled(busy)
            }
            .font(.system(size: 13))
            .frame(maxWidth: .infinity)
            .padding(.top, 6)
        }
    }

    private var otpContent: some View {
        VStack(spacing: 17) {
            Text(verificationEmail)
                .font(YHUFont.text(.footnote))
                .foregroundColor(YHUTheme.muted)

            TextField(
                YHUNativeCopy.text("ui.static.6-digit verification code", language: yhuAccountScreenLanguage, fallback: "6-digit verification code"),
                text: $verificationCode
            )
            .keyboardType(.numberPad)
            .focused($focusedField, equals: "otp")
            .textContentType(.oneTimeCode)
            .multilineTextAlignment(.center)
            .onChange(of: verificationCode) { value in
                verificationCode = String(
                    value.filter { "0123456789".contains($0) }.prefix(6)
                )
            }
            .modifier(YHULoginFieldStyle(focused: focusedField == "otp"))
            .accessibilityIdentifier(
                "yhuVerificationCode"
            )

            TimelineView(
                .periodic(from: .now, by: 1)
            ) { timeline in
                let remaining = max(
                    0,
                    Int(
                        otpExpiresAt.timeIntervalSince(
                            timeline.date
                        )
                    )
                )

                VStack(spacing: 14) {
                    Text(
                        String(
                            format: "%02d:%02d",
                            remaining / 60,
                            remaining % 60
                        )
                    )
                    .monospacedDigit()
                    .foregroundColor(
                        remaining > 0
                        ? YHUTheme.accent
                        : .red
                    )

                    YHUPrimaryButton(
                        title: busy
                            ? "Verifying..."
                            : "Verify & Enter Universe →"
                    ) {
                        verifyOTP()
                    }
                    .disabled(
                        busy ||
                        verificationCode.count != 6
                    )

                    Button(
                        remaining == 0
                        ? "Resend Code"
                        : "Resend in \(remaining)s"
                    ) {
                        resendOTP()
                    }
                    .disabled(busy || remaining > 0)
                    .foregroundColor(YHUTheme.accent)
                }
            }

            Button(YHUNativeCopy.text("ui.static.back to login", language: accountCopyLanguage, fallback: "Back to Login")) {
                verificationRequired = false
                verificationCode = ""
                notice = nil
                onVerificationBackToLogin?()
            }
            .foregroundColor(YHUTheme.muted)
            .disabled(busy)
        }
    }

    private func fieldLabel(
        _ title: String
    ) -> some View {
        Text(title)
            .font(
                .system(
                    size: 13,
                    weight: .semibold
                )
            )
            .foregroundColor(YHUTheme.text.opacity(0.9))
    }

    private func submitLogin() {
        guard !busy else {
            return
        }

        let raw = identifier
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        let normalized = raw
            .replacingOccurrences(
                of: "^@+",
                with: "",
                options: .regularExpression
            )
            .lowercased()

        guard !normalized.isEmpty,
              !password.isEmpty
        else {
            notice =
                "Please enter your email/username and password."
            return
        }

        busy = true
        notice = nil

        Task {
            defer {
                busy = false
            }

            do {
                let reply = try await YHUAPI.request(
                    "/api/login",
                    method: "POST",
                    json: [
                        "identifier": normalized,
                        "password": password
                    ]
                )

                try session.accept(reply)
                password = ""
                verificationCode = ""

            } catch let error as YHUAPIError {
                if error.status == 403 &&
                   error.reply?.verificationRequired == true {

                    let destination = (error.reply?.email ?? normalized)
                        .trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
                    guard destination.contains("@") else {
                        notice = error.localizedDescription
                        return
                    }
                    verificationEmail = destination

                    verificationCode = ""
                    otpExpiresAt = Date()
                        .addingTimeInterval(120)

                    verificationRequired = true

                } else if error.status == 410 ||
                          error.reply?.accountDeleted == true {

                    notice = error.localizedDescription

                } else {
                    notice = error.localizedDescription
                }

            } catch {
                notice = error.localizedDescription
            }
        }
    }

    private func verifyOTP() {
        guard !busy,
              verificationCode.count == 6
        else {
            return
        }

        busy = true
        notice = nil

        Task {
            defer {
                busy = false
            }

            do {
                let reply = try await YHUAPI.request(
                    "/api/verify-otp",
                    method: "POST",
                    json: [
                        "email": verificationEmail,
                        "otpCode": verificationCode
                    ]
                )

                try session.accept(reply)
                password = ""
                verificationCode = ""

            } catch let error as YHUAPIError {
                if error.reply?.otpExpired == true {
                    verificationCode = ""
                    otpExpiresAt = Date()
                }
                notice = error.localizedDescription
            } catch {
                notice = error.localizedDescription
            }
        }
    }

    private func resendOTP() {
        guard !busy,
              Date() >= otpExpiresAt,
              !verificationEmail.isEmpty
        else {
            return
        }

        busy = true
        notice = nil

        Task {
            defer {
                busy = false
            }

            do {
                _ = try await YHUAPI.request(
                    "/api/resend-otp",
                    method: "POST",
                    json: [
                        "email": verificationEmail
                    ]
                )

                verificationCode = ""
                otpExpiresAt = Date()
                    .addingTimeInterval(120)

            } catch {
                notice = error.localizedDescription
            }
        }
    }
}

private struct YHULoginFieldStyle: ViewModifier {
    var focused = false
    func body(content: Content) -> some View {
        content
            .font(.system(size: 15))
            .tint(YHUTheme.accent)
            .foregroundColor(YHUTheme.text)
            .padding(.horizontal, 15)
            .frame(minHeight: 54)
            .modifier(YHUInputSurface(focused: focused))
    }
}
