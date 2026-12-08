import SwiftUI
import Foundation
import UIKit

// Swift Playgrounds app targets can place asset catalogs in the main app or
// a resource bundle. Resolve an available bundle without evaluating
// Bundle.module, whose generated accessor can trap if the bundle is absent.
// This is only the native app's image lookup; no asset or API is replaced.
enum YHUAssets {
    static let bundle: Bundle = {
        let main = Bundle.main

        if UIImage(named: "YHULogo", in: main, compatibleWith: nil) != nil {
            return main
        }

        let roots = [
            main.resourceURL,
            main.bundleURL.appendingPathComponent("Frameworks", isDirectory: true)
        ].compactMap { $0 }

        for root in roots {
            let urls = (try? FileManager.default.contentsOfDirectory(
                at: root,
                includingPropertiesForKeys: nil,
                options: [.skipsHiddenFiles]
            )) ?? []

            for url in urls where url.pathExtension == "bundle" {
                if let candidate = Bundle(url: url),
                   UIImage(named: "YHULogo", in: candidate, compatibleWith: nil) != nil {
                    return candidate
                }
            }
        }

        // Never fail app launch just because an image resource is unavailable.
        return main
    }()
}

enum YHUAppearance: String, CaseIterable {
    case light, dark

    var title: String { self == .light ? "Light" : "Dark" }
    var colorScheme: ColorScheme { self == .light ? .light : .dark }
}

enum YHUTheme {
    static let background = adaptive(light: 0xfffdfa, dark: 0x020713)
    static let panel = adaptive(light: 0xf7f3ea, dark: 0x0a1b2f)
    static let surface = adaptive(light: 0xffffff, dark: 0x0b1d33)
    static let raised = adaptive(light: 0xf2e8d6, dark: 0x123d5c)
    static let text = adaptive(light: 0x201a12, dark: 0xffffff)
    static let muted = adaptive(light: 0x62594d, dark: 0xadcbe0)
    static let cyan = adaptive(light: 0x755613, dark: 0x67e8f9)
    static let blue = adaptive(light: 0x5f440d, dark: 0x168fff)
    static let onAccent = adaptive(light: 0xffffff, dark: 0x020713)
    static let warning = adaptive(light: 0x85430a, dark: 0xff9500)
    static let success = adaptive(light: 0x22633a, dark: 0x34c759)
    static let error = adaptive(light: 0xa12730, dark: 0xff949c)

    static let gold = rgb(0xFCD45C)
    static let goldSeam = rgb(0xAB823D).opacity(0.78)
    static let metallicGold = LinearGradient(
        stops: [
            .init(color: rgb(0xFFE694), location: 0),
            .init(color: gold, location: 0.24),
            .init(color: rgb(0xD6A94A), location: 0.54),
            .init(color: rgb(0x8F6930), location: 1)
        ],
        startPoint: .topLeading,
        endPoint: .bottomTrailing
    )

    static func adaptive(light: UInt32, dark: UInt32) -> Color {
        Color(uiColor: UIColor(dynamicProvider: { traits in
            let value = traits.userInterfaceStyle == .dark ? dark : light
            return UIColor(red: CGFloat((value >> 16) & 255) / 255,
                           green: CGFloat((value >> 8) & 255) / 255,
                           blue: CGFloat(value & 255) / 255, alpha: 1)
        }))
    }

    static func rgb(_ value: UInt32) -> Color {
        Color(red: Double((value >> 16) & 255) / 255,
              green: Double((value >> 8) & 255) / 255,
              blue: Double(value & 255) / 255)
    }
}

extension View {
    func yhuCardLining(cornerRadius: CGFloat, featured: Bool = true, neutral: Color = .clear) -> some View {
        overlay {
            Group {
                if featured {
                    RoundedRectangle(cornerRadius: cornerRadius)
                        .strokeBorder(YHUTheme.metallicGold, lineWidth: 1.5)
                } else {
                    RoundedRectangle(cornerRadius: cornerRadius)
                        .strokeBorder(neutral, lineWidth: 1)
                }
            }
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
    }
}

// A single padded row keeps one outline around the whole form card.
struct YHUFormCard<Content: View>: View {
    private let content: Content

    init(@ViewBuilder content: () -> Content) {
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            content
        }
        .buttonStyle(.borderless)
        .yhuFormCardSurface()
    }
}

extension View {
    func yhuFormCardSurface() -> some View {
        self
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
            .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 12))
            .yhuCardLining(cornerRadius: 12)
            .listRowBackground(Color.clear)
    }
}

struct YHUGoldPrimaryButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.subheadline.weight(.semibold))
            .foregroundColor(isEnabled ? YHUTheme.rgb(0x201a12) : YHUTheme.muted)
            .padding(.horizontal, 16)
            .frame(minHeight: 44)
            .background(
                isEnabled ? YHUTheme.gold.opacity(configuration.isPressed ? 0.78 : 1) : Color.white.opacity(0.10),
                in: RoundedRectangle(cornerRadius: 10)
            )
            .contentShape(RoundedRectangle(cornerRadius: 10))
    }
}

private struct YHUFlightActiveKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var yhuFlightActive: Bool {
        get { self[YHUFlightActiveKey.self] }
        set { self[YHUFlightActiveKey.self] = newValue }
    }
}

// One persistent backdrop belongs to the authentication host. It is not
// recreated by every Login/Register route change or every text-field edit.
struct YHUBackground: View {
    var showsDockedCraft = false
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var origin = Date()

    var body: some View {
        GeometryReader { geometry in
            ZStack {
                YHUTheme.background
                if colorScheme == .dark {
                    Image("YHUAuthBackground", bundle: YHUAssets.bundle)
                        .resizable()
                        .scaledToFill()
                        .frame(width: geometry.size.width, height: geometry.size.height)
                        .clipped()
                        .opacity(0.65)
                    LinearGradient(
                        colors: [YHUTheme.background.opacity(0.15), YHUTheme.background.opacity(0.65)],
                        startPoint: .top, endPoint: .bottom
                    )
                    TimelineView(.animation(minimumInterval: 1.0 / 30.0,
                                            paused: reduceMotion || scenePhase != .active)) { tick in
                        YHUAmbientCanvas(
                            time: reduceMotion ? 0 : max(0, tick.date.timeIntervalSince(origin)),
                            showsDockedCraft: showsDockedCraft && !reduceMotion
                        )
                    }
                } else {
                    RadialGradient(colors: [YHUTheme.raised.opacity(0.65), YHUTheme.background],
                                   center: .topLeading, startRadius: 0, endRadius: 680)
                }
            }
            .clipped()
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct YHUAmbientCanvas: View {
    let time: Double
    let showsDockedCraft: Bool

    var body: some View {
        Canvas { context, size in
            drawAuroras(context, size: size)
            drawOrbits(context, size: size)
            drawStars(context, size: size)
            if showsDockedCraft && size.width > 760 {
                drawDockedCraft(context, size: size)
            }
        }
    }

    private func drawAuroras(_ context: GraphicsContext, size: CGSize) {
        let a = YHUMotionMath.alternate(time, duration: YHUMotionMath.auroraADuration)
        let b = YHUMotionMath.alternate(time, duration: YHUMotionMath.auroraBDuration)
        // Scale the same two light fields to tall iPhone and wide iPad viewports.
        let diameter = min(1050, max(size.width * 1.1, size.height * 0.7))
        let first = CGPoint(x: size.width * 0.08 + diameter * 0.12 * CGFloat(a),
                            y: size.height * 0.04 + diameter * 0.12 * CGFloat(a))
        let second = CGPoint(x: size.width * 0.94 - diameter * 0.14 * CGFloat(b),
                             y: size.height * 0.90 - diameter * 0.10 * CGFloat(b))
        glow(context, center: first, radius: diameter * CGFloat(1 + a * 0.1) / 2,
             colors: [YHUTheme.rgb(0x0b74cc).opacity(0.20), YHUTheme.rgb(0x06396a).opacity(0.12), .clear])
        glow(context, center: second, radius: diameter * CGFloat(1 - b * 0.1) / 2,
             colors: [YHUTheme.rgb(0x00a6d2).opacity(0.13), YHUTheme.rgb(0x133b87).opacity(0.10), .clear])
    }

    private func glow(_ context: GraphicsContext, center: CGPoint, radius: CGFloat, colors: [Color]) {
        let bounds = CGRect(x: center.x - radius, y: center.y - radius,
                            width: radius * 2, height: radius * 2)
        context.fill(Path(ellipseIn: bounds), with: .radialGradient(
            Gradient(colors: colors), center: center, startRadius: 0, endRadius: radius
        ))
    }

    private func drawOrbits(_ context: GraphicsContext, size: CGSize) {
        let compact = size.width <= 620
        let first = compact ? size.width * 1.2 : min(size.height * 0.88, size.width * 0.85, 780)
        let second = compact ? size.width * 1.6 : min(size.height * 1.10, size.width * 1.05, 980)
        var inner = context
        inner.translateBy(x: size.width / 2, y: size.height / 2)
        inner.rotate(by: .degrees(YHUMotionMath.cycle(time, duration: YHUMotionMath.orbitDuration) * 360))
        inner.stroke(Path(ellipseIn: CGRect(x: -first / 2, y: -first / 2, width: first, height: first)),
                     with: .color(YHUTheme.rgb(0x67d7ff).opacity(0.11)), lineWidth: 1)
        var outer = context
        outer.translateBy(x: size.width / 2, y: size.height / 2)
        outer.rotate(by: .degrees(-YHUMotionMath.cycle(time, duration: YHUMotionMath.outerOrbitDuration) * 360))
        outer.stroke(Path(ellipseIn: CGRect(x: -second / 2, y: -second / 2, width: second, height: second)),
                     with: .color(YHUTheme.rgb(0x76b7ff).opacity(0.10)),
                     style: StrokeStyle(lineWidth: 1, dash: [4, 6]))
    }

    private func drawStars(_ context: GraphicsContext, size: CGSize) {
        let shimmer = YHUMotionMath.mix(0.26, 0.42, YHUMotionMath.alternate(time, duration: YHUMotionMath.twinkleDuration))
        starGrid(context, size: size, stepX: 173, stepY: 197, offsetX: 12, offsetY: 24,
                 radius: 0.9, color: YHUTheme.rgb(0xb6eaff).opacity(0.75 * shimmer))
        starGrid(context, size: size, stepX: 257, stepY: 239, offsetX: 110, offsetY: 85,
                 radius: 0.8, color: YHUTheme.rgb(0x44b9fa).opacity(0.60 * shimmer))
    }

    private func starGrid(_ context: GraphicsContext, size: CGSize, stepX: Double, stepY: Double,
                          offsetX: Double, offsetY: Double, radius: Double, color: Color) {
        var stars = Path()
        for x in stride(from: offsetX, through: Double(size.width) + stepX, by: stepX) {
            for y in stride(from: offsetY, through: Double(size.height) + stepY, by: stepY) {
                stars.addEllipse(in: CGRect(x: x - radius, y: y - radius,
                                            width: radius * 2, height: radius * 2))
            }
        }
        context.fill(stars, with: .color(color))
    }

    private func drawDockedCraft(_ context: GraphicsContext, size: CGSize) {
        let width = min(245, max(140, size.width * 0.17))
        let right = min(75, max(18, size.width * 0.04))
        let t = YHUMotionMath.alternate(time, duration: YHUMotionMath.idleDuration)
        var craft = context
        craft.translateBy(x: size.width - right - width / 2,
                          y: size.height * 0.19 + width * 160 / 360 / 2 + CGFloat(YHUMotionMath.mix(-9, 9, t)))
        craft.rotate(by: .degrees(YHUMotionMath.mix(-3, 2, t)))
        craft.opacity = 0.55
        YHUCraftRenderer.draw(craft, width: width)
    }
}

// An equal-size, scrollable auth card mirrors the web's 700 x 760 maximum
// frame. The keyboard and narrow Split View reduce the actual viewport.
struct YHUAuthCard<Content: View>: View {
    var registration: Bool
    let content: (CGFloat) -> Content

    init(registration: Bool = false, @ViewBuilder content: @escaping (CGFloat) -> Content) {
        self.registration = registration
        self.content = content
    }

    var body: some View {
        GeometryReader { geometry in
            let metrics = YHUMotionMath.cardMetrics(width: Double(geometry.size.width),
                                                  height: Double(geometry.size.height),
                                                  registration: registration)
            ScrollView {
                content(CGFloat(metrics.formWidth))
                    .frame(maxWidth: CGFloat(metrics.formWidth))
                    .padding(CGFloat(metrics.padding))
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: CGFloat(metrics.height), alignment: registration ? .top : .center)
            }
            .frame(width: CGFloat(metrics.width), height: CGFloat(metrics.height))
            .background(YHUAuthCardSurface(registration: registration))
            .clipShape(RoundedRectangle(cornerRadius: 26))
            .overlay(RoundedRectangle(cornerRadius: 26).stroke(YHUTheme.cyan.opacity(0.30), lineWidth: 1))
            .shadow(color: .black.opacity(0.40), radius: 28, x: 0, y: 18)
            .yhuEntrance(duration: registration ? 0.55 : 0.65)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
        }
    }
}

private struct YHUAuthCardSurface: View {
    let registration: Bool
    var body: some View {
        ZStack {
            LinearGradient(
                colors: registration
                    ? [YHUTheme.adaptive(light: 0xffffff, dark: 0x0d223e).opacity(0.94), YHUTheme.adaptive(light: 0xf7f3ea, dark: 0x030c1d).opacity(0.97)]
                    : [YHUTheme.adaptive(light: 0xffffff, dark: 0x091d37).opacity(0.90), YHUTheme.adaptive(light: 0xfffdfa, dark: 0x020d1f).opacity(0.92), YHUTheme.adaptive(light: 0xf7f3ea, dark: 0x05192d).opacity(0.92)],
                startPoint: .topLeading, endPoint: .bottomTrailing
            )
            YHUCardSweep()
        }
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct YHUCardSweep: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.scenePhase) private var scenePhase
    @State private var origin = Date()

    var body: some View {
        TimelineView(.animation(minimumInterval: 1.0 / 30.0,
                                paused: reduceMotion || scenePhase != .active)) { tick in
            let time = max(0, tick.date.timeIntervalSince(origin))
            Canvas { context, size in
                if !reduceMotion {
                    let displacement = CGFloat(YHUMotionMath.sweepOffset(time)) * size.width
                    let area = CGRect(x: displacement, y: 0, width: size.width, height: size.height)
                    context.fill(Path(area), with: .linearGradient(
                        Gradient(stops: [
                            .init(color: .clear, location: 0.15),
                            .init(color: YHUTheme.rgb(0x5cd2fc).opacity(0.075), location: 0.48),
                            .init(color: .clear, location: 0.75)
                        ]),
                        startPoint: CGPoint(x: displacement, y: 0),
                        endPoint: CGPoint(x: displacement + size.width, y: size.height * 0.36)
                    ))
                }
            }
        }
    }
}

private struct YHUEntranceModifier: ViewModifier {
    let delay: Double
    let duration: Double
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.yhuFlightActive) private var routeMotion
    @State private var visible = false

    private var shown: Bool { visible || reduceMotion || routeMotion }

    func body(content: Content) -> some View {
        content
            .opacity(shown ? 1 : 0)
            .offset(y: shown ? 0 : 22)
            .scaleEffect(shown ? 1 : 0.978)
            .task {
                guard !visible else { return }
                if reduceMotion || routeMotion { visible = true; return }
                do { try await Task.sleep(nanoseconds: UInt64((delay + 0.016) * 1_000_000_000)) }
                catch { return }
                guard !Task.isCancelled else { return }
                withAnimation(.timingCurve(0.2, 0.8, 0.2, 1, duration: duration)) { visible = true }
            }
            .onChange(of: reduceMotion) { reduced in
                if reduced { visible = true }
            }
    }
}

extension View {
    func yhuEntrance(delay: Double = 0, duration: Double = 0.55) -> some View {
        modifier(YHUEntranceModifier(delay: delay, duration: duration))
    }
}

struct YHUPressButtonStyle: ButtonStyle {
    @Environment(\.isEnabled) private var enabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var hovered = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .opacity(enabled ? 1 : 0.55)
            .scaleEffect(reduceMotion || !enabled ? 1 : (configuration.isPressed ? 0.98 : 1))
            .offset(y: !reduceMotion && enabled && hovered && !configuration.isPressed ? -2 : 0)
            .brightness(enabled && hovered ? 0.05 : 0)
            .shadow(color: YHUTheme.blue.opacity(enabled && hovered ? 0.27 : 0), radius: 18, x: 0, y: 12)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: configuration.isPressed)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: hovered)
            .onHover { hovered = $0 }
    }
}

struct YHUPrimaryButton: View {
    let title: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .font(.system(size: 16, weight: .bold))
                .foregroundColor(YHUTheme.onAccent)
                .multilineTextAlignment(.center)
                .padding(.horizontal, 12)
                .padding(.vertical, 12)
                .frame(maxWidth: .infinity, minHeight: 54)
                .background(LinearGradient(colors: [YHUTheme.blue, YHUTheme.cyan],
                                           startPoint: .leading, endPoint: .trailing))
                .clipShape(RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(YHUPressButtonStyle())
    }
}

struct YHUInputSurface: ViewModifier {
    let focused: Bool
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content
            .background(YHUTheme.adaptive(light: focused ? 0xfffdfa : 0xf7f3ea, dark: focused ? 0x06182e : 0x030e1f).opacity(0.96))
            .clipShape(RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14)
                .stroke(YHUTheme.cyan.opacity(focused ? 0.95 : 0.27), lineWidth: 1))
            .shadow(color: YHUTheme.cyan.opacity(focused ? 0.10 : 0), radius: 9)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.20), value: focused)
    }
}

// Only Light uses this track. Dark keeps the existing system ProgressView style.
private struct YHULightProgressStyle: ProgressViewStyle {
    func makeBody(configuration: Configuration) -> some View {
        if let value = configuration.fractionCompleted {
            let fraction = value.isFinite ? min(max(value, 0), 1) : 0
            VStack(alignment: .leading, spacing: 4) {
                configuration.label
                GeometryReader { proxy in
                    ZStack(alignment: .leading) {
                        Capsule()
                            .fill(YHUTheme.rgb(0xd7cbb7))
                            .overlay(Capsule().strokeBorder(YHUTheme.rgb(0x746957), lineWidth: 1))
                        if fraction > 0 {
                            Capsule()
                                .fill(YHUTheme.blue)
                                .frame(width: proxy.size.width * CGFloat(fraction))
                        }
                    }
                }
                .frame(height: 8)
                .accessibilityHidden(true)
                configuration.currentValueLabel
            }
            .accessibilityElement(children: .combine)
            .accessibilityValue(Text(fraction.formatted(.percent.precision(.fractionLength(0)))))
        } else {
            ProgressView()
                .progressViewStyle(CircularProgressViewStyle())
                .tint(YHUTheme.cyan)
        }
    }
}

private struct YHULightProgressModifier: ViewModifier {
    @Environment(\.colorScheme) private var colorScheme

    @ViewBuilder
    func body(content: Content) -> some View {
        if colorScheme == .light {
            content.progressViewStyle(YHULightProgressStyle())
        } else {
            content
        }
    }
}

private struct YHULightEditorModifier: ViewModifier {
    @Environment(\.colorScheme) private var colorScheme

    @ViewBuilder
    func body(content: Content) -> some View {
        if colorScheme == .light {
            if #available(iOS 16.0, *) {
                content
                    .foregroundColor(YHUTheme.text)
                    .tint(YHUTheme.cyan)
                    .scrollContentBackground(.hidden)
                    .background(YHUTheme.surface)
            } else {
                content
                    .foregroundColor(YHUTheme.text)
                    .tint(YHUTheme.cyan)
            }
        } else {
            content
        }
    }
}

extension View {
    func yhuProgressAppearance() -> some View { modifier(YHULightProgressModifier()) }
    func yhuLightEditorSurface() -> some View { modifier(YHULightEditorModifier()) }
}
