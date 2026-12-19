import SwiftUI

@main
@MainActor
struct YHUApp: App {
    @StateObject private var session = YHUSession()
    @AppStorage("yhu.appearance.v1") private var appearance: YHUAppearance = .dark
    @AppStorage("yhuContentLanguage") private var language = "en"
    private static let rightToLeftLanguages: Set<String> = ["ar", "fa", "he", "ur"]

    var body: some Scene {
        WindowGroup {
            YHURootView()
                .environmentObject(session)
                .font(YHUFont.text())
                .tint(YHUTheme.accent)
                .environment(\.locale, Locale(identifier: language))
                .environment(\.layoutDirection, Self.rightToLeftLanguages.contains(language) ? .rightToLeft : .leftToRight)
                .preferredColorScheme(appearance.colorScheme)
        }
    }
}

@MainActor
struct YHURootView: View {
    @EnvironmentObject private var session: YHUSession
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage("yhu.welcome.completed.v1") private var welcomeCompleted = false
    @StateObject private var navigation = YHUAuthNavigator()

    private var isSignedOut: Bool {
        if case .signedOut = session.state { return true }
        return false
    }

    var body: some View {
        Group {
            switch session.state {
            case .checking:
                YHUSplashView()
            case .signedOut:
                signedOutContent
            case .signedIn(let user):
                YHUDashboardView(user: user)
            case .unavailable(let message):
                YHUPhase1UnavailableView(message: message)
            }
        }
        .task {
            if case .checking = session.state {
                await session.restore()
            }
        }
        .onChange(of: isSignedOut) { signedOut in
            if !signedOut { navigation.reset() }
        }
        .onChange(of: scenePhase) { phase in
            if phase == .active {
                Task { await session.revalidateIfNeeded() }
            } else {
                navigation.settlePendingNavigation()
            }
        }
        .onChange(of: reduceMotion) { reduced in
            if reduced { navigation.settlePendingNavigation() }
        }
        .onDisappear { navigation.reset() }
    }

    private var signedOutContent: some View {
        ZStack {
            YHUBackground(showsDockedCraft: welcomeCompleted)
            authContent
                .opacity(navigation.opacity)
                .offset(x: navigation.offset)
                .scaleEffect(navigation.scale)
                .environment(\.yhuFlightActive, navigation.isTransitioning)
                .allowsHitTesting(!navigation.isTransitioning)
                .accessibilityHidden(navigation.isTransitioning)
            if let flight = navigation.flight {
                YHUAerospaceOverlay(flight: flight)
                    .id(flight.id)
                    .zIndex(10)
            }
        }
    }

    @ViewBuilder
    private var authContent: some View {
        if !welcomeCompleted {
            YHUWelcomeView(
                onCreateAccount: { leaveWelcome(for: .register) },
                onLogin: { leaveWelcome(for: .login) }
            )
        } else {
            switch navigation.screen {
            case .login:
                YHUAccessTerminalView(
                    initialVerificationEmail: nil,
                    onCreateAccount: { navigate(.register) },
                    onForgotPassword: { navigate(.forgotPassword) },
                    onVerificationBackToLogin: nil
                )
            case .register:
                YHURegistrationView(
                    onBackToLogin: { navigate(.login) },
                    onRegistered: { email in navigate(.verify(email)) }
                )
            case .verify(let email):
                YHUAccessTerminalView(
                    initialVerificationEmail: email,
                    onCreateAccount: { navigate(.register) },
                    onForgotPassword: { navigate(.forgotPassword) },
                    onVerificationBackToLogin: { navigate(.login) }
                )
                .id("verify-\(email)")
            case .forgotPassword:
                YHUPasswordRecoveryView(onBackToLogin: { navigate(.login) })
            }
        }
    }

    private func navigate(_ screen: YHUAuthScreen) {
        navigation.navigate(to: screen, reduceMotion: reduceMotion)
    }

    private func leaveWelcome(for screen: YHUAuthScreen) {
        // One-time onboarding is not the website's marketing landing page.
        // Enter its chosen screen directly; the card supplies its entrance.
        navigation.navigate(to: screen, reduceMotion: true)
        welcomeCompleted = true
    }
}
