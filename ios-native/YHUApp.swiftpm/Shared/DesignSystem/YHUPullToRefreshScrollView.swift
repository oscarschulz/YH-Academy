import SwiftUI
import UIKit

/// Native pull-to-refresh for content screens without changing their scroll layout.
struct YHUPullToRefreshScrollView<Content: View>: View {
    private let action: @MainActor () async -> Void
    private let content: Content

    init(
        action: @escaping @MainActor () async -> Void,
        @ViewBuilder content: () -> Content
    ) {
        self.action = action
        self.content = content()
    }

    var body: some View {
        if #available(iOS 16.4, *) {
            ScrollView { content }
                .scrollBounceBehavior(.always, axes: .vertical)
                .refreshable { await action() }
        } else if #available(iOS 16.0, *) {
            ScrollView { content }
                .refreshable { await action() }
        } else {
            ScrollView {
                content.background {
                    YHULegacyRefreshAnchor(action: action)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
            }
        }
    }
}

// On iOS 15 SwiftUI List supports refreshable, but ScrollView needs
// a UIKit refresh control installed on its own underlying scroll view.
private struct YHULegacyRefreshAnchor: UIViewRepresentable {
    let action: @MainActor () async -> Void

    func makeUIView(context: Context) -> Anchor {
        let view = Anchor()
        view.action = action
        return view
    }

    func updateUIView(_ view: Anchor, context: Context) {
        view.action = action
        view.installIfNeeded()
    }

    static func dismantleUIView(_ view: Anchor, coordinator: ()) {
        view.detach()
    }

    final class Anchor: UIView {
        var action: (@MainActor () async -> Void)?
        private let control = UIRefreshControl()
        private weak var scrollView: UIScrollView?
        private var originalBounce = false
        private var refreshTask: Task<Void, Never>?

        override func didMoveToWindow() {
            super.didMoveToWindow()
            if window == nil {
                detach()
            } else {
                installIfNeeded()
            }
        }

        override func layoutSubviews() {
            super.layoutSubviews()
            installIfNeeded()
        }

        func installIfNeeded() {
            guard window != nil else { return }
            var ancestor = superview
            while let view = ancestor, !(view is UIScrollView) {
                ancestor = view.superview
            }
            guard let scroll = ancestor as? UIScrollView, scroll !== scrollView else { return }
            detach()
            // Never replace a control already owned by another view.
            guard scroll.refreshControl == nil else { return }
            originalBounce = scroll.alwaysBounceVertical
            scroll.alwaysBounceVertical = true
            control.tintColor = UIColor(YHUTheme.gold)
            control.addTarget(self, action: #selector(pulled), for: .valueChanged)
            scroll.refreshControl = control
            scrollView = scroll
        }

        func detach() {
            refreshTask?.cancel()
            refreshTask = nil
            control.endRefreshing()
            control.removeTarget(self, action: #selector(pulled), for: .valueChanged)
            if let scrollView, scrollView.refreshControl === control {
                scrollView.refreshControl = nil
                scrollView.alwaysBounceVertical = originalBounce
            }
            scrollView = nil
        }

        @objc private func pulled() {
            guard refreshTask == nil else { return }
            guard let action else { control.endRefreshing(); return }
            refreshTask = Task { @MainActor [weak self] in
                await action()
                guard !Task.isCancelled, let self else { return }
                self.control.endRefreshing()
                self.refreshTask = nil
            }
        }
    }
}
