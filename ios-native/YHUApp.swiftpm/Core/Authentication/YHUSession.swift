import Foundation
import Combine

@MainActor
final class YHUSession: ObservableObject {
    enum State {
        case checking, signedOut, signedIn(YHUUser), unavailable(String)
    }
    @Published private(set) var state: State = .checking
    @Published private(set) var refreshError: String?
    private var generation: UInt64 = 0
    private var restoring = false

    private func prepareInstall() throws {
        let marker = "yhu.install.initialized.v1"
        if !UserDefaults.standard.bool(forKey: marker) {
            try YHUKeychain.remove()
            UserDefaults.standard.set(true, forKey: marker)
        }
    }
    private func valid(_ user: YHUUser) -> Bool {
        [user.id, user.uid].contains {
            !($0 ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
    }
    func restore() async {
        guard !restoring else { return }
        restoring = true
        generation &+= 1
        let requestGeneration = generation
        defer { if generation == requestGeneration { restoring = false } }
        // Keep the Dashboard mounted while an active session revalidates.
        switch state {
        case .signedIn:
            break
        default:
            refreshError = nil
            state = .checking
        }
        do {
            try prepareInstall()
            guard let token = try YHUKeychain.read() else {
                refreshError = nil
                state = .signedOut
                return
            }
            let reply = try await YHUAPI.request("/api/universe/profile", token: token)
            guard generation == requestGeneration else { return }
            guard reply.success == true, let user = reply.profile ?? reply.user, valid(user) else {
                reportRestoreFailure("YHU did not return a valid account profile. Please retry.")
                return
            }
            refreshError = nil
            state = .signedIn(user)
        } catch {
            guard generation == requestGeneration else { return }
            if let apiError = error as? YHUAPIError,
               [401, 410].contains(apiError.status) || apiError.reply?.accountDeleted == true {
                refreshError = nil
                do { try YHUKeychain.remove(); state = .signedOut }
                catch { state = .unavailable(error.localizedDescription) }
            } else if !Task.isCancelled {
                // A transient failure cannot discard a mounted Dashboard or its sheets.
                reportRestoreFailure(error.localizedDescription)
            } else if case .checking = state {
                // A cancelled startup must not leave the splash screen stuck.
                state = .unavailable("Session check was interrupted. Please retry.")
            }
        }
    }
    private func reportRestoreFailure(_ message: String) {
        if case .signedIn = state {
            refreshError = message
        } else {
            state = .unavailable(message)
        }
    }

    func revalidateIfNeeded() async {
        if case .signedIn = state { await restore() }
    }
    func accept(_ reply: YHUAPIReply) throws {
        guard reply.success == true, let token = reply.token, !token.isEmpty,
              let user = reply.user, valid(user) else {
            throw YHUAPIError(status: 0, reply: nil, detail: "YHU did not return a valid authenticated account.")
        }
        try prepareInstall()
        try YHUKeychain.save(token)
        generation &+= 1
        restoring = false
        refreshError = nil
        state = .signedIn(user)
    }
    func logout() {
        generation &+= 1
        restoring = false
        refreshError = nil
        let token = try? YHUKeychain.read()
        do { try YHUKeychain.remove(); state = .signedOut }
        catch { state = .unavailable(error.localizedDescription); return }
        Task {
            _ = try? await YHUAPI.request("/api/logout", method: "POST", token: token)
        }
    }
}
