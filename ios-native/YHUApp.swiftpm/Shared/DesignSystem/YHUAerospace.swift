import SwiftUI
import Combine
import Foundation

// Exact vector polygons from YhuAerospaceCraft(), converted to native Paths.
// No WebView, downloaded animation library, or replacement stock icon.
enum YHUCraftRenderer {
    private static func polygon(_ points: [(CGFloat, CGFloat)]) -> Path {
        var result = Path()
        guard let first = points.first else { return result }
        result.move(to: CGPoint(x: first.0, y: first.1))
        for point in points.dropFirst() { result.addLine(to: CGPoint(x: point.0, y: point.1)) }
        result.closeSubpath()
        return result
    }

    static func draw(_ context: GraphicsContext, width: CGFloat) {
        var base = context
        base.addFilter(.shadow(color: YHUTheme.rgb(0x3ecaff).opacity(0.45), radius: 18))
        base.drawLayer { layer in
            layer.scaleBy(x: width / 360, y: width / 360)
            layer.translateBy(x: -180, y: -80)
            func part(_ points: [(CGFloat, CGFloat)], fill: UInt32, stroke: UInt32? = nil,
                      lineWidth: CGFloat = 2, opacity: Double = 1) {
                let shape = polygon(points)
                layer.fill(shape, with: .color(YHUTheme.rgb(fill).opacity(opacity)))
                if let outline = stroke {
                    layer.stroke(shape, with: .color(YHUTheme.rgb(outline)), lineWidth: lineWidth)
                }
            }
            part([(41,79),(91,63),(204,65),(348,80),(204,95),(91,97)], fill: 0x0a2445, stroke: 0x62dfff)
            part([(102,66),(171,16),(225,22),(207,73)], fill: 0x174977, stroke: 0x72dfff)
            part([(102,94),(171,144),(225,138),(207,87)], fill: 0x123a66, stroke: 0x72dfff)
            part([(95,74),(204,74),(319,80),(204,86),(95,86)], fill: 0x84dfff, opacity: 0.48)
            part([(190,52),(254,67),(291,80),(254,93),(190,108),(209,80)], fill: 0x315f91, stroke: 0xbaf5ff, lineWidth: 1.5)
            let cockpit = Path(ellipseIn: CGRect(x: 216, y: 70, width: 64, height: 20))
            layer.fill(cockpit, with: .color(YHUTheme.rgb(0x061a37)))
            layer.stroke(cockpit, with: .color(YHUTheme.rgb(0x73e5ff)), lineWidth: 2)
            var window = Path()
            window.move(to: CGPoint(x: 225, y: 80))
            window.addLine(to: CGPoint(x: 272, y: 80))
            layer.stroke(window, with: .color(YHUTheme.rgb(0xa4f8ff)), style: StrokeStyle(lineWidth: 2, lineCap: .round))
            part([(49,73),(88,73),(88,87),(49,87)], fill: 0x275e86, stroke: 0x72cfff, lineWidth: 1.5)
            part([(25,76),(48,69),(48,91),(25,84)], fill: 0x53d9ff, opacity: 0.9)
            part([(4,80),(41,77),(41,83)], fill: 0xa5f5ff, opacity: 0.75)
        }
    }
}

enum YHUAuthScreen: Equatable {
    case login
    case register
    case verify(String)
    case forgotPassword
}

struct YHUAerospaceFlight: Identifiable {
    let id = UUID()
    let started = Date()
    let outbound: Bool
}

// The only owner of visual Login/Register navigation. Authentication API calls
// remain in the original screens. A second tap cannot start a second flight.
@MainActor
final class YHUAuthNavigator: ObservableObject {
    @Published private(set) var screen: YHUAuthScreen = .login
    @Published private(set) var flight: YHUAerospaceFlight?
    @Published private(set) var opacity = 1.0
    @Published private(set) var offset: CGFloat = 0
    @Published private(set) var scale = 1.0
    private var pending: YHUAuthScreen?
    private var transitionTask: Task<Void, Never>?

    var isTransitioning: Bool { flight != nil }

    func navigate(to target: YHUAuthScreen, reduceMotion: Bool) {
        guard flight == nil, target != screen else { return }
        let outbound = screen == .login && target == .register
        let inbound = screen == .register && target == .login
        guard (outbound || inbound) && !reduceMotion else {
            setImmediately(target)
            return
        }
        let activeFlight = YHUAerospaceFlight(outbound: outbound)
        flight = activeFlight
        pending = target
        withAnimation(.timingCurve(0.42, 0, 1, 1, duration: 0.32)) {
            opacity = 0
            offset = outbound ? -70 : 70
            scale = 0.98
        }
        transitionTask = Task { @MainActor [weak self] in
            do {
                try await Task.sleep(nanoseconds: 300_000_000)
                guard let self = self, !Task.isCancelled,
                      self.flight?.id == activeFlight.id else { return }
                self.withoutAnimation {
                    self.screen = target
                    self.opacity = 0
                    self.offset = outbound ? 75 : -75
                    self.scale = 0.98
                }
                // One render turn to establish the incoming card's start frame.
                try await Task.sleep(nanoseconds: 16_000_000)
                guard !Task.isCancelled, self.flight?.id == activeFlight.id else { return }
                withAnimation(.timingCurve(0.17, 0.8, 0.2, 1, duration: 0.61)) {
                    self.opacity = 1
                    self.offset = 0
                    self.scale = 1
                }
                try await Task.sleep(nanoseconds: 764_000_000)
                guard !Task.isCancelled, self.flight?.id == activeFlight.id else { return }
                self.completeFlight()
            } catch {
                // Cancellation is intentional on sign-in, backgrounding, or exit.
            }
        }
    }

    func settlePendingNavigation() {
        setImmediately(pending ?? screen)
    }

    func reset() { setImmediately(.login) }

    private func withoutAnimation(_ action: () -> Void) {
        var transaction = Transaction(animation: nil)
        transaction.disablesAnimations = true
        withTransaction(transaction, action)
    }

    private func setImmediately(_ target: YHUAuthScreen) {
        transitionTask?.cancel()
        transitionTask = nil
        withoutAnimation {
            screen = target
            pending = nil
            flight = nil
            opacity = 1
            offset = 0
            scale = 1
        }
    }

    private func completeFlight() {
        transitionTask = nil
        withoutAnimation {
            flight = nil
            pending = nil
            opacity = 1
            offset = 0
            scale = 1
        }
    }
}

struct YHUAerospaceOverlay: View {
    let flight: YHUAerospaceFlight
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 60.0,
                                paused: reduceMotion || scenePhase != .active)) { tick in
            Canvas { context, size in
                if !reduceMotion {
                    let time = max(0, tick.date.timeIntervalSince(flight.started))
                    let frame = YHUMotionMath.flightFrame(time: time,
                        width: Double(size.width), height: Double(size.height), outbound: flight.outbound)
                    drawBeam(context, size: size, frame: frame)
                    drawPortal(context, size: size, frame: frame)
                    var ship = context
                    ship.translateBy(x: CGFloat(frame.shipX), y: CGFloat(frame.shipY))
                    ship.scaleBy(x: CGFloat(frame.shipScale), y: CGFloat(frame.shipScale))
                    // Preserve the outbound SVG reflection in the supplied CSS.
                    if flight.outbound { ship.scaleBy(x: -1, y: 1) }
                    ship.opacity = frame.shipOpacity
                    YHUCraftRenderer.draw(ship, width: CGFloat(frame.shipWidth))
                }
            }
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .clipped()
    }

    private func drawBeam(_ context: GraphicsContext, size: CGSize, frame: YHUMotionMath.FlightFrame) {
        let width = size.width * CGFloat(frame.beamScale)
        let rect = CGRect(x: (size.width - width) / 2, y: size.height / 2 - 1, width: width, height: 2)
        var beam = context
        beam.opacity = frame.beamOpacity
        beam.addFilter(.shadow(color: YHUTheme.rgb(0x50dcff).opacity(0.5), radius: 20))
        beam.fill(Path(rect), with: .linearGradient(
            Gradient(colors: [.clear, YHUTheme.rgb(0x2ea0f5).opacity(0.05),
                              YHUTheme.rgb(0x82eeff).opacity(0.75), YHUTheme.rgb(0x38acff).opacity(0.07), .clear]),
            startPoint: CGPoint(x: rect.minX, y: rect.midY), endPoint: CGPoint(x: rect.maxX, y: rect.midY)
        ))
    }

    private func drawPortal(_ context: GraphicsContext, size: CGSize, frame: YHUMotionMath.FlightFrame) {
        let diameter = CGFloat(frame.portalDiameter * frame.portalScale)
        var ring = context
        ring.translateBy(x: size.width / 2, y: size.height / 2)
        ring.opacity = frame.portalOpacity
        ring.addFilter(.shadow(color: YHUTheme.rgb(0x3eacff).opacity(0.30), radius: 28))
        let bounds = CGRect(x: -diameter / 2, y: -diameter / 2, width: diameter, height: diameter)
        ring.stroke(Path(ellipseIn: bounds), with: .color(YHUTheme.rgb(0x70edff).opacity(0.65)), lineWidth: 2)
        ring.rotate(by: .degrees(frame.ringDegrees))
        ring.stroke(Path(ellipseIn: bounds.insetBy(dx: diameter * 0.12, dy: diameter * 0.12)),
                    with: .color(YHUTheme.rgb(0x74e0ff).opacity(0.55)),
                    style: StrokeStyle(lineWidth: 1, dash: [5, 5]))
    }
}
