import SwiftUI

struct YHUWelcomeView: View {
    let onCreateAccount: () -> Void
    let onLogin: () -> Void

    var body: some View {
        GeometryReader { viewport in
            ScrollView {
                VStack(spacing: 22) {
                    welcomeHeader
                        .yhuEntrance(duration: 0.65)
                    divisions
                    welcomeActions
                        .yhuEntrance(delay: 0.28)
                    Text("ONE UNIVERSE · THREE DIVISIONS")
                        .font(.system(size: 10, weight: .bold))
                        .tracking(2)
                        .foregroundColor(YHUTheme.muted)
                        .multilineTextAlignment(.center)
                        .yhuEntrance(delay: 0.34)
                }
                .padding(.horizontal, 24)
                .padding(.vertical, 32)
                .frame(maxWidth: 610)
                .frame(maxWidth: .infinity)
                .frame(minHeight: viewport.size.height, alignment: .center)
            }
        }
    }

    private var welcomeHeader: some View {
        VStack(spacing: 18) {
            Image("YHULogo", bundle: YHUAssets.bundle)
                .resizable().scaledToFit()
                .frame(width: 96, height: 96)
                .shadow(color: YHUTheme.blue.opacity(0.25), radius: 18, x: 0, y: 10)
            Text("WELCOME TO YHU")
                .font(.system(size: 25, weight: .heavy))
                .foregroundColor(YHUTheme.text)
                .multilineTextAlignment(.center)
            Text("The Future of Global Networking")
                .font(.system(size: 15, weight: .medium))
                .foregroundColor(YHUTheme.cyan)
                .multilineTextAlignment(.center)
            Text("A global organization built for trusted access, verified connections, and real opportunities across borders.")
                .font(.system(size: 14))
                .foregroundColor(YHUTheme.muted)
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private var divisions: some View {
        VStack(spacing: 12) {
            division("Academy", icon: "graduationcap.fill",
                     description: "Build your roadmap, complete missions, discover opportunities, and grow with a like-minded community.")
                .yhuEntrance(delay: 0.10)
            division("Plazas", icon: "building.2.fill",
                     description: "Explore services, skills, talent, business opportunities, and professional connections.")
                .yhuEntrance(delay: 0.16)
            division("Federation", icon: "network",
                     description: "Access strategic relationships, high-value connections, and long-term opportunities.")
                .yhuEntrance(delay: 0.22)
        }
    }

    private var welcomeActions: some View {
        VStack(spacing: 12) {
            YHUPrimaryButton(title: "Create Account", action: onCreateAccount)
            Button(action: onLogin) {
                Text("Log In to Existing Account")
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundColor(YHUTheme.text)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 12)
                    .frame(maxWidth: .infinity, minHeight: 54)
                    .background(YHUTheme.background.opacity(0.65))
                    .clipShape(RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(YHUTheme.cyan.opacity(0.5)))
            }
            .buttonStyle(YHUPressButtonStyle())
        }
    }

    private func division(_ name: String, icon: String, description: String) -> some View {
        HStack(alignment: .top, spacing: 14) {
            Image(systemName: icon)
                .font(.system(size: 22))
                .foregroundColor(YHUTheme.cyan)
                .frame(width: 32)
            VStack(alignment: .leading, spacing: 5) {
                Text(name).font(.headline).foregroundColor(YHUTheme.text)
                Text(description)
                    .font(.system(size: 13))
                    .foregroundColor(YHUTheme.muted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(YHUTheme.surface.opacity(0.88))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(YHUTheme.cyan.opacity(0.18)))
    }
}
