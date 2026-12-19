import SwiftUI

struct YHUPhase1SignedInView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @EnvironmentObject private var session: YHUSession
    let user: YHUUser

    var body: some View {
        ZStack {
            YHUBackground()

            ScrollView {
                VStack(spacing: 22) {
                    Image("YHULogo", bundle: YHUAssets.bundle)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 92, height: 92)

                    Image(systemName: "checkmark.shield.fill")
                        .font(.system(size: 45))
                        .foregroundColor(YHUTheme.accent)

                    Text(YHUNativeCopy.text("ui.static.welcome to the universe", language: yhuAccountScreenLanguage, fallback: "Welcome to the Universe"))
                        .font(.system(
                            size: 24,
                            weight: .bold
                        ))
                        .foregroundColor(YHUTheme.text)
                        .multilineTextAlignment(.center)

                    Text(
                        user.fullName ??
                        user.username ??
                        "YHU Member"
                    )
                    .font(YHUFont.text(.headline))
                    .foregroundColor(YHUTheme.accent)

                    Text(
                        YHUNativeCopy.text("ui.static.your existing yhu account is authenticated.", language: yhuAccountScreenLanguage, fallback: "Your existing YHU account is authenticated.")
                    )
                    .foregroundColor(YHUTheme.text)
                    .multilineTextAlignment(.center)

                    Text(
                        YHUNativeCopy.text("ui.static.the complete native dashboard will be integrated in phase 2.", language: yhuAccountScreenLanguage, fallback: "The complete native Dashboard will be integrated in Phase 2.")
                    )
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                    Button(YHUNativeCopy.text("ui.static.log out", language: yhuAccountScreenLanguage, fallback: "Log Out")) {
                        session.logout()
                    }
                    .font(.system(
                        size: 15,
                        weight: .semibold
                    ))
                    .foregroundColor(YHUTheme.accent)
                    .padding(.top, 12)
                }
                .padding(28)
                .frame(maxWidth: 460)
                .frame(maxWidth: .infinity)
            }
        }
    }
}

struct YHUPhase1UnavailableView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @EnvironmentObject private var session: YHUSession
    let message: String

    var body: some View {
        ZStack {
            YHUBackground()

            VStack(spacing: 20) {
                Image(systemName: "wifi.exclamationmark")
                    .font(.system(size: 42))
                    .foregroundColor(YHUTheme.accent)

                Text(YHUNativeCopy.text("ui.static.session check unavailable", language: yhuAccountScreenLanguage, fallback: "Session Check Unavailable"))
                    .font(YHUFont.title(.title3).bold())
                    .foregroundColor(YHUTheme.text)

                Text(message)
                    .font(YHUFont.text(.footnote))
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                YHUPrimaryButton(
                    title: "Retry Connection"
                ) {
                    Task {
                        await session.restore()
                    }
                }

                Button(YHUNativeCopy.text("ui.static.sign out on this device", language: yhuAccountScreenLanguage, fallback: "Sign Out on This Device")) {
                    session.logout()
                }
                .foregroundColor(YHUTheme.accent)
            }
            .padding(24)
            .frame(maxWidth: 440)
        }
    }
}
