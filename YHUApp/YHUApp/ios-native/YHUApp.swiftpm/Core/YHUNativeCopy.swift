import Foundation
import SwiftUI

// App-owned UI text only. Posts and replies never enter this table.
enum YHUNativeCopy {
    private static let values: [String: [String: String]] = {
        let resource = YHUAssets.bundle.url(forResource: "YHUNativeUiCopy", withExtension: "json")
            ?? Bundle.main.url(forResource: "YHUNativeUiCopy", withExtension: "json")
        guard let url = resource,
              let data = try? Data(contentsOf: url),
              let table = try? JSONDecoder().decode([String: [String: String]].self, from: data) else { return [:] }
        return table
    }()

    enum Action: String {
        case back = "Back"
        case cancel = "Cancel"
        case close = "Close"
        case continueFlow = "Continue"
        case done = "Done"
        case retry = "Retry"
        case save = "Save"
        case send = "Send"
    }

    static func action(_ action: Action, language: String) -> String {
        text("ui.static." + action.rawValue.lowercased(), language: language, fallback: action.rawValue)
    }

    static func text(_ key: String, language: String, fallback: String) -> String {
        values[language]?[key] ?? values["en"]?[key] ?? fallback
    }
}

// Literal, app-owned labels only; preserves the original fallback when a locale is missing.
struct YHUStaticText: View {
    @AppStorage("yhuContentLanguage") private var language = "en"
    private let value: String
    private let key: String

    private let tracking: CGFloat

    init(_ value: String, key: String, tracking: CGFloat = 0) {
        self.value = value
        self.key = key
        self.tracking = tracking
    }

    var body: some View {
        Text(verbatim: YHUNativeCopy.text("ui.static." + key, language: language, fallback: value))
            .tracking(tracking)
    }
}
