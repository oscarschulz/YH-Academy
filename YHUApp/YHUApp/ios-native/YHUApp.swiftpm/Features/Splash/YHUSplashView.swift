import SwiftUI

struct YHUSplashView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    var body: some View {
        ZStack {
            YHUTheme.background.ignoresSafeArea()
            GeometryReader { viewport in
                ScrollView {
                    VStack(spacing: 18) {
                        Image("YHULogo", bundle: YHUAssets.bundle)
                            .resizable().scaledToFit()
                            .frame(width: 112, height: 112)
                            .shadow(color: YHUTheme.action.opacity(0.25), radius: 18, x: 0, y: 10)
                        Text("YOUNG HUSTLERS")
                            .font(YHUFont.title(.title2, size: 22))
                            .tracking(2).foregroundColor(YHUTheme.text)
                            .multilineTextAlignment(.center)
                        Text("UNIVERSE")
                            .font(YHUFont.label(size: 12, weight: .bold))
                            .tracking(5).foregroundColor(YHUTheme.accent)
                        YHUIndeterminateLoadingBar()
                            .frame(width: 220, height: 4)
                            .padding(.top, 26)
                        Text(YHUNativeCopy.text("ui.static.preparing your universe", language: yhuAccountScreenLanguage, fallback: "Preparing your universe"))
                            .font(YHUFont.text(.footnote)).foregroundColor(YHUTheme.muted)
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
private struct YHUIndeterminateLoadingBar: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountLabelLocale = "en"

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var origin = Date()

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0,
                                paused: reduceMotion || scenePhase != .active)) { tick in
            GeometryReader { geometry in
                ZStack(alignment: .leading) {
                    Capsule().fill(YHUTheme.edge)
                    Capsule().fill(YHUTheme.loadingFill)
                        .frame(width: geometry.size.width * (reduceMotion ? 1 : 0.40))
                        .offset(x: reduceMotion ? 0 : geometry.size.width * 0.60 * CGFloat(
                            YHUMotionMath.alternate(tick.date.timeIntervalSince(origin), duration: 1.25)))
                }
                .clipped()
            }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.preparing your universe", language: yhuAccountLabelLocale, fallback: "Preparing your universe")))
    }
}
