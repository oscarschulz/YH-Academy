import SwiftUI
import UIKit
import CoreText

enum YHUFont {
    private static let inter = register("Inter-Variable")
    private static let serif = register("LiberationSerif-Bold")

    private static func register(_ file: String) -> String? {
        for bundle in [YHUAssets.bundle, Bundle.main] {
            guard let url = bundle.url(forResource: file, withExtension: "ttf"),
                  let provider = CGDataProvider(url: url as CFURL),
                  let face = CGFont(provider),
                  let postScriptName = face.postScriptName else { continue }
            CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
            let name = postScriptName as String
            if UIFont(name: name, size: 17) != nil { return name }
        }
        return nil
    }

    private static func points(_ style: Font.TextStyle) -> CGFloat {
        switch style {
        case .largeTitle: return 34
        case .title: return 28
        case .title2: return 22
        case .title3: return 20
        case .headline, .body: return 17
        case .callout: return 16
        case .subheadline: return 15
        case .footnote: return 13
        case .caption: return 12
        case .caption2: return 11
        @unknown default: return 17
        }
    }

    static func text(_ style: Font.TextStyle = .body) -> Font {
        guard let inter else { return .system(style) }
        let result = Font.custom(inter, size: points(style), relativeTo: style)
        return style == .headline ? result.weight(.semibold) : result
    }

    static func title(_ style: Font.TextStyle = .title2, size: CGFloat? = nil) -> Font {
        guard let serif else {
            if let size { return .system(size: size, weight: .bold, design: .serif) }
            return .system(style, design: .serif).bold()
        }
        return .custom(serif, size: size ?? points(style), relativeTo: style)
    }

    static func label(size: CGFloat, weight: Font.Weight = .regular) -> Font {
        guard let inter else { return .system(size: size, weight: weight) }
        return .custom(inter, size: size, relativeTo: .body).weight(weight)
    }
}
