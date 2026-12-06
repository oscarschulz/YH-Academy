import Foundation
import SwiftUI

/// Shared visual for waiting without a measurable completion percentage.
struct YHULoadingLogo: View {
    var message = "Loading"
    var size: CGFloat = 28
    var onLightSurface = false
    var animated = true

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        ZStack {
            if onLightSurface {
                Circle().fill(YHUTheme.background)
            }

            if animated && !reduceMotion && scenePhase == .active {
                TimelineView(.animation(minimumInterval: 1.0 / 24.0)) { tick in
                    let phase = YHUMotionMath.cycle(tick.date.timeIntervalSinceReferenceDate, duration: 1.6)
                    mark.opacity(0.82 + 0.18 * cos(2 * .pi * phase))
                }
            } else {
                mark
            }
        }
        .frame(width: size, height: size)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(Text(message))
    }

    private var mark: some View {
        Image("YHULogo", bundle: YHUAssets.bundle)
            .resizable()
            .scaledToFit()
            .frame(width: size * (onLightSurface ? 0.72 : 1), height: size * (onLightSurface ? 0.72 : 1))
    }
}
