import Foundation

// Timing/keyframes ported from YHU_L10_CUSTOM_TERMINAL and
// YHU_L11_AEROSPACE_GATEWAY in the supplied LandingAuthPage CSS/JSX.
// Kept independent of SwiftUI so the geometry and timing can be tested.
enum YHUMotionMath {
    static let auroraADuration = 24.0
    static let auroraBDuration = 30.0
    static let orbitDuration = 44.0
    static let outerOrbitDuration = 68.0
    static let twinkleDuration = 9.0
    static let sweepDuration = 9.0
    static let sweepDelay = 1.3
    static let idleDuration = 7.0
    static let routeSwitchDelay = 0.300
    static let flightDuration = 1.080
    static let beamDuration = 1.020
    static let portalDuration = 1.060
    static let shipDuration = 1.050

    static func clamp(_ value: Double, _ lower: Double = 0, _ upper: Double = 1) -> Double {
        min(upper, max(lower, value))
    }

    static func mix(_ a: Double, _ b: Double, _ amount: Double) -> Double {
        a + (b - a) * amount
    }

    static func cycle(_ time: Double, duration: Double) -> Double {
        guard duration > 0 else { return 0 }
        return max(0, time).truncatingRemainder(dividingBy: duration) / duration
    }

    // Solve the cubic's x coordinate first, just as CSS timing functions do.
    static func bezier(_ progress: Double, _ x1: Double, _ y1: Double,
                       _ x2: Double, _ y2: Double) -> Double {
        let x = clamp(progress)
        if x == 0 || x == 1 { return x }
        func component(_ t: Double, _ a: Double, _ b: Double) -> Double {
            let r = 1 - t
            return 3 * r * r * t * a + 3 * r * t * t * b + t * t * t
        }
        var lo = 0.0
        var hi = 1.0
        for _ in 0..<18 {
            let mid = (lo + hi) / 2
            if component(mid, x1, x2) < x { lo = mid } else { hi = mid }
        }
        return component((lo + hi) / 2, y1, y2)
    }

    static func easeInOut(_ x: Double) -> Double { bezier(x, 0.42, 0, 0.58, 1) }

    static func alternate(_ time: Double, duration: Double) -> Double {
        let p = cycle(time, duration: duration * 2) * 2
        return easeInOut(p <= 1 ? p : 2 - p)
    }

    static func keyframes(_ progress: Double, _ frames: [(Double, Double)]) -> Double {
        guard let first = frames.first, let last = frames.last else { return 0 }
        let p = clamp(progress)
        if p <= first.0 { return first.1 }
        if p >= last.0 { return last.1 }
        for i in 1..<frames.count where p <= frames[i].0 {
            let a = frames[i - 1]
            let b = frames[i]
            let local = (p - a.0) / max(0.0001, b.0 - a.0)
            return mix(a.1, b.1, easeInOut(local))
        }
        return last.1
    }

    static func sweepOffset(_ time: Double) -> Double {
        guard time >= sweepDelay else { return -1.3 }
        let p = cycle(time - sweepDelay, duration: sweepDuration)
        return keyframes(p, [(0, -1.3), (0.55, -1.3), (0.70, 1.3), (1, -1.3)])
    }

    struct FlightFrame {
        let shipX: Double
        let shipY: Double
        let shipWidth: Double
        let shipScale: Double
        let shipOpacity: Double
        let beamScale: Double
        let beamOpacity: Double
        let portalDiameter: Double
        let portalScale: Double
        let portalOpacity: Double
        let ringDegrees: Double
    }

    static func flightFrame(time: Double, width: Double, height: Double,
                            outbound: Bool) -> FlightFrame {
        let w = max(1, width)
        let h = max(1, height)
        let compact = w <= 760
        let shipWidth = compact ? 180 : clamp(w * 0.26, 180, 330)
        let p = clamp(time / shipDuration)
        let travel = bezier(p, 0.2, 0.63, 0.31, 1)
        let startX = outbound ? -360 : w + 350
        let endX = outbound ? w + 350 : -360
        let opacity = keyframes(p, [(0, 0), (0.15, 1), (0.75, 1), (1, 0)])
        let beamP = clamp(time / beamDuration)
        let portalP = clamp(time / portalDuration)
        return FlightFrame(
            shipX: mix(startX, endX, travel) + shipWidth / 2,
            shipY: h / 2 - (compact ? 50 : 80) + shipWidth * 160 / 360 / 2,
            shipWidth: shipWidth,
            shipScale: mix(0.75, 1.12, travel),
            shipOpacity: opacity,
            beamScale: keyframes(beamP, [(0, 0.05), (0.38, 1), (0.73, 1), (1, 0.05)]),
            beamOpacity: keyframes(beamP, [(0, 0), (0.38, 0.85), (0.73, 0.85), (1, 0)]),
            portalDiameter: compact ? w * 0.88 : min(w * 0.68, 560),
            portalScale: keyframes(portalP, [(0, 0.2), (0.18, 0.2), (0.49, 0.88), (0.69, 1.18), (1, 0.2)]),
            portalOpacity: keyframes(portalP, [(0, 0), (0.18, 0), (0.49, 0.62), (0.69, 0.30), (1, 0)]),
            ringDegrees: clamp(time) * 180
        )
    }

    struct CardMetrics {
        let width: Double
        let height: Double
        let padding: Double
        let formWidth: Double
    }

    static func cardMetrics(width: Double, height: Double, registration: Bool) -> CardMetrics {
        let cardWidth = max(1, min(700, width - 36))
        let cardHeight = max(1, min(760, height - 32))
        let padding = cardWidth > 500 ? 32.0 : 20.0
        return CardMetrics(
            width: cardWidth,
            height: cardHeight,
            padding: padding,
            formWidth: max(1, min(registration ? 600 : 450, cardWidth - padding * 2))
        )
    }
}
