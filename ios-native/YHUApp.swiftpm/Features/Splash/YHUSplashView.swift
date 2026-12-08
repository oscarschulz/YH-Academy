import SwiftUI

struct YHUSplashView: View {
    var body: some View {
        ZStack {
            YHUBackground()
            GeometryReader { viewport in
                ScrollView {
                    VStack(spacing: 18) {
                        YHULoadingLogo(message: "Preparing your universe", size: 112)
                            .shadow(color: YHUTheme.gold.opacity(0.22), radius: 18, x: 0, y: 10)
                        Text("YOUNG HUSTLERS")
                            .font(.system(size: 22, weight: .heavy))
                            .tracking(2).foregroundColor(YHUTheme.text)
                            .multilineTextAlignment(.center)
                        Text("UNIVERSE")
                            .font(.system(size: 12, weight: .bold))
                            .tracking(5).foregroundColor(YHUTheme.cyan)
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: viewport.size.height)
                }
            }
        }
    }
}
