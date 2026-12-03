import SwiftUI

struct YHUPhase1SignedInView: View {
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
                        .foregroundColor(YHUTheme.cyan)

                    Text("Welcome to the Universe")
                        .font(.system(
                            size: 24,
                            weight: .bold
                        ))
                        .foregroundColor(.white)
                        .multilineTextAlignment(.center)

                    Text(
                        user.fullName ??
                        user.username ??
                        "YHU Member"
                    )
                    .font(.headline)
                    .foregroundColor(YHUTheme.cyan)

                    Text(
                        "Your existing YHU account is authenticated."
                    )
                    .foregroundColor(.white)
                    .multilineTextAlignment(.center)

                    Text(
                        "The complete native Dashboard will be integrated in Phase 2."
                    )
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                    Button("Log Out") {
                        session.logout()
                    }
                    .font(.system(
                        size: 15,
                        weight: .semibold
                    ))
                    .foregroundColor(YHUTheme.cyan)
                    .padding(.top, 12)
                }
                .padding(28)
                .frame(maxWidth: 460)
                .frame(maxWidth: .infinity)
            }
        }
        .preferredColorScheme(.dark)
    }
}

struct YHUPhase1UnavailableView: View {
    @EnvironmentObject private var session: YHUSession
    let message: String

    var body: some View {
        ZStack {
            YHUBackground()

            VStack(spacing: 20) {
                Image(systemName: "wifi.exclamationmark")
                    .font(.system(size: 42))
                    .foregroundColor(YHUTheme.cyan)

                Text("Session Check Unavailable")
                    .font(.title3.bold())
                    .foregroundColor(.white)

                Text(message)
                    .font(.footnote)
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)

                YHUPrimaryButton(
                    title: "Retry Connection"
                ) {
                    Task {
                        await session.restore()
                    }
                }

                Button("Sign Out on This Device") {
                    session.logout()
                }
                .foregroundColor(YHUTheme.cyan)
            }
            .padding(24)
            .frame(maxWidth: 440)
        }
    }
}
