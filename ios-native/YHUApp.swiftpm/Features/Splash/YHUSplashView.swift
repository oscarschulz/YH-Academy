import SwiftUI

struct YHUSplashView: View {
    var body: some View {
        ZStack {
            YHUBackground()
            GeometryReader { viewport in
                ScrollView {
                    VStack(spacing: 18) {
                        Image("YHULogo", bundle: YHUAssets.bundle)
                            .resizable().scaledToFit()
                            .frame(width: 112, height: 112)
                            .shadow(color: YHUTheme.blue.opacity(0.25), radius: 18, x: 0, y: 10)
                        Text("YOUNG HUSTLERS")
                            .font(.system(size: 22, weight: .heavy))
                            .tracking(2).foregroundColor(.white)
                            .multilineTextAlignment(.center)
                        Text("UNIVERSE")
                            .font(.system(size: 12, weight: .bold))
                            .tracking(5).foregroundColor(YHUTheme.cyan)
                        YHUIndeterminateLoadingBar(status: "Preparing your universe")
                            .frame(width: 220, height: 4)
                            .padding(.top, 26)
                        Text("Preparing your universe")
                            .font(.footnote).foregroundColor(YHUTheme.muted)
                    }
                    .padding(24)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: viewport.size.height)
                }
            }
        }
    }
}

// This is an indeterminate activity bar, not a fabricated completion percentage.
// The root still leaves Splash as soon as the real session check finishes.
struct YHUIndeterminateLoadingBar: View {
    var tint: Color = YHUTheme.gold
    var status = "Loading"
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var origin = Date()

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0,
                                paused: reduceMotion || scenePhase != .active)) { tick in
            GeometryReader { geometry in
                let p = reduceMotion ? 0.5 : YHUMotionMath.cycle(tick.date.timeIntervalSince(origin), duration: 1.4)
                ZStack(alignment: .leading) {
                    Capsule().fill(tint.opacity(0.22))
                    Capsule().fill(tint)
                        .frame(width: geometry.size.width * 0.34)
                        .offset(x: geometry.size.width * CGFloat(-0.34 + 1.34 * p))
                }
                .clipped()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(status)
    }
}
