import Foundation

// YHU_P2_SOCKET_PLAIN_20261120
// Socket.IO v4 over native URLSessionWebSocketTask.

@MainActor
final class YHUMessageSocket {
    enum SocketError: LocalizedError {
        case offline, timeout, rejected(String)

        var errorDescription: String? {
            switch self {
            case .offline:
                return "Messaging connection unavailable."
            case .timeout:
                return "Message timed out. Retry sending."
            case .rejected(let message):
                return message
            }
        }
    }

    var onEvent: ((String, [String: Any]) -> Void)?
    var onReady: ((Bool) -> Void)?

    private(set) var ready = false
    private var token = ""
    private var active = false
    private var revision = 0
    private var nextAck = 0

    private var ws: URLSessionWebSocketTask?
    private var reader: Task<Void, Never>?
    private var retry: Task<Void, Never>?

    private var waiting: [
        Int: CheckedContinuation<[String: Any], Error>
    ] = [:]

    private let session = URLSession(
        configuration: .ephemeral
    )

    func start(_ credential: String) {
        guard !credential.isEmpty else { return }
        if active && token == credential { return }

        stop()
        active = true
        token = credential
        open()
    }

    func stop() {
        active = false
        revision += 1

        retry?.cancel()
        retry = nil

        reader?.cancel()
        reader = nil

        ws?.cancel(with: .goingAway, reason: nil)
        ws = nil

        ready = false
        onReady?(false)

        let callbacks = waiting
        waiting.removeAll()

        for callback in callbacks.values {
            callback.resume(
                throwing: SocketError.offline
            )
        }
    }

    private func open() {
        guard active,
              var components = URLComponents(
                url: YHUAPI.baseURL,
                resolvingAgainstBaseURL: false
              ) else { return }

        components.scheme = "wss"
        components.path = "/socket.io/"
        components.queryItems = [
            URLQueryItem(name: "EIO", value: "4"),
            URLQueryItem(
                name: "transport",
                value: "websocket"
            )
        ]

        guard let url = components.url else { return }

        revision += 1
        let current = revision

        let socket = session.webSocketTask(with: url)
        ws = socket
        socket.resume()

        reader = Task { [weak self] in
            guard let self else { return }

            while self.active &&
                  self.revision == current &&
                  !Task.isCancelled {
                do {
                    let message = try await socket.receive()

                    guard self.active,
                          self.revision == current else {
                        break
                    }

                    switch message {
                    case .string(let text):
                        await self.handle(text, on: socket)

                    case .data(let bytes):
                        if let text = String(
                            data: bytes,
                            encoding: .utf8
                        ) {
                            await self.handle(
                                text,
                                on: socket
                            )
                        }

                    @unknown default:
                        break
                    }

                } catch {
                    break
                }
            }

            guard self.active,
                  self.revision == current else {
                return
            }

            self.ready = false
            self.onReady?(false)

            let callbacks = self.waiting
            self.waiting.removeAll()

            for callback in callbacks.values {
                callback.resume(
                    throwing: SocketError.offline
                )
            }

            self.retry = Task { [weak self] in
                try? await Task.sleep(
                    nanoseconds: 2_000_000_000
                )

                guard let self,
                      !Task.isCancelled,
                      self.active,
                      self.revision == current else {
                    return
                }

                self.open()
            }
        }
    }

    private func handle(
        _ frame: String,
        on socket: URLSessionWebSocketTask
    ) async {
        if frame.hasPrefix("0") {
            guard let bytes = try? JSONSerialization.data(
                withJSONObject: ["token": token]
            ),
            let json = String(
                data: bytes,
                encoding: .utf8
            ) else { return }

            try? await socket.send(
                .string("40" + json)
            )

        } else if frame == "2" {
            try? await socket.send(.string("3"))

        } else if frame.hasPrefix("44") {
            let object = (
                try? JSONSerialization.jsonObject(
                    with: Data(frame.dropFirst(2).utf8)
                )
            ) as? [String: Any] ?? [:]

            onEvent?("socketAuthError", object)
            stop()

        } else if frame.hasPrefix("40") {
            ready = true
            onReady?(true)

        } else if frame == "41" {
            ready = false
            onReady?(false)

        } else if frame.hasPrefix("42") {
            let object = (
                try? JSONSerialization.jsonObject(
                    with: Data(frame.dropFirst(2).utf8)
                )
            ) as? [Any] ?? []

            if let event = object.first as? String {
                let payload = object.count > 1
                    ? object[1] as? [String: Any] ?? [:]
                    : [:]

                onEvent?(event, payload)
            }

        } else if frame.hasPrefix("43") {
            let content = String(frame.dropFirst(2))

            let digits = String(
                content.prefix(
                    while: { $0.isNumber }
                )
            )

            guard let id = Int(digits) else { return }

            let object = (
                try? JSONSerialization.jsonObject(
                    with: Data(
                        content.dropFirst(digits.count).utf8
                    )
                )
            ) as? [Any] ?? []

            let value = object.first
                as? [String: Any] ?? [:]

            waiting.removeValue(forKey: id)?
                .resume(returning: value)
        }
    }

    func emit(
        _ event: String,
        _ data: [String: Any]
    ) {
        guard ready,
              let socket = ws,
              let bytes = try? JSONSerialization.data(
                withJSONObject: [event, data]
              ),
              let payload = String(
                data: bytes,
                encoding: .utf8
              ) else { return }

        Task {
            try? await socket.send(
                .string("42" + payload)
            )
        }
    }

    func sendWithAck(
        _ event: String,
        _ data: [String: Any]
    ) async throws -> [String: Any] {
        guard ready, let socket = ws else {
            throw SocketError.offline
        }

        let bytes = try JSONSerialization.data(
            withJSONObject: [event, data]
        )

        guard let json = String(
            data: bytes,
            encoding: .utf8
        ) else {
            throw SocketError.offline
        }

        nextAck += 1
        let id = nextAck

        let response: [String: Any] =
            try await withCheckedThrowingContinuation {
                continuation in

                waiting[id] = continuation

                Task {
                    do {
                        try await socket.send(
                            .string("42\(id)" + json)
                        )
                    } catch {
                        waiting.removeValue(forKey: id)?
                            .resume(throwing: error)
                    }
                }

                Task {
                    try? await Task.sleep(
                        nanoseconds: 12_000_000_000
                    )

                    waiting.removeValue(forKey: id)?
                        .resume(throwing: SocketError.timeout)
                }
            }

        guard response["success"] as? Bool == true else {
            throw SocketError.rejected(
                response["message"] as? String
                    ?? "YHU did not confirm message delivery. Retry sending."
            )
        }

        return response
    }
}
