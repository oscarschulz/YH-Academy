import Foundation

// YHU_DASH_CONSOLIDATED_20261121_V1 — reuse existing guarded YHUAPI session.

extension YHUAPI {
    static func requiresFreshLogin(_ error: Error) -> Bool {
        if let error = error as? YHUAPIError {
            return error.reply?.logoutRequired == true ||
                error.reply?.sessionInvalidated == true ||
                error.reply?.accountDeleted == true
        }
        let failure = error as NSError
        guard failure.domain == "YHU" else { return false }
        return ["logoutRequired", "sessionInvalidated", "accountDeleted"].contains {
            failure.userInfo[$0] as? Bool == true
        }
    }
    static func requestObject(
        _ route: String,
        method: String = "GET",
        json: [String: Any]? = nil,
        headers: [String: String] = [:],
        expectedToken: String? = nil,
        timeout: TimeInterval = 30
    ) async throws -> [String: Any] {
        let body = try json.map {
            try JSONSerialization.data(withJSONObject: $0)
        }

        return try await performObject(
            route,
            method: method,
            body: body,
            contentType: json == nil ? nil : "application/json",
            headers: headers,
            expectedToken: expectedToken,
            timeout: timeout
        )
    }

    static func postToAcademyCommunity(_ body: String, expectedToken: String? = nil) async throws {
        let result = try await requestObject("/api/academy/feed/posts", method: "POST", json: [
            "body": body, "mediaReceipt": "", "feedScope": "global",
            "nicheKey": "", "nicheLabel": "", "audience": "global"
        ], expectedToken: expectedToken)
        guard result["success"] as? Bool == true, let post = result["post"] as? [String: Any], !post.isEmpty else {
            throw NSError(domain: "YHU", code: 502, userInfo: [
                NSLocalizedDescriptionKey: "Could not confirm the post. Refresh Community before trying again."
            ])
        }
    }

    static func uploadProfileImage(
        _ bytes: Data,
        kind: String
    ) async throws -> String {
        guard ["avatar", "cover"].contains(kind),
              !bytes.isEmpty,
              bytes.count <= 10 * 1024 * 1024 else {
            throw NSError(
                domain: "YHU",
                code: 400,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Invalid profile image. Maximum 10MB."
                ]
            )
        }

        let result = try await performObject(
            "/api/academy/profile/uploads",
            method: "POST",
            body: bytes,
            contentType: "image/jpeg",
            headers: [
                "X-File-Name": "\(kind)-native.jpg",
                "X-File-Mime": "image/jpeg",
                "X-Asset-Kind": kind
            ]
        )

        let media = result["media"] as? [String: Any] ?? [:]

        guard let url = media["url"] as? String,
              !url.isEmpty else {
            throw NSError(
                domain: "YHU",
                code: 502,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Upload response did not include a media URL."
                ]
            )
        }

        return url
    }

    private static func performObject(
        _ route: String,
        method: String,
        body: Data?,
        contentType: String?,
        headers: [String: String],
        expectedToken: String? = nil,
        timeout: TimeInterval = 30
    ) async throws -> [String: Any] {
        guard let token = try? YHUKeychain.read(),
              !token.isEmpty else {
            throw NSError(
                domain: "YHU",
                code: 401,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Please log in again."
                ]
            )
        }

        guard expectedToken == nil || token == expectedToken else {
            throw NSError(domain: "YHU", code: 401, userInfo: [
                NSLocalizedDescriptionKey: "Your YHU account changed. Sign in to the original account before retrying."
            ])
        }

        guard route.hasPrefix("/api/"),
              let url = URL(
                string: route,
                relativeTo: baseURL
              )?.absoluteURL,
              url.scheme == "https",
              url.host == baseURL.host,
              url.path.hasPrefix("/api/"),
              url.user == nil,
              url.password == nil else {
            throw NSError(
                domain: "YHU",
                code: 400,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Invalid YHU API endpoint."
                ]
            )
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.httpBody = body
        request.timeoutInterval = min(120, max(1, timeout))
        request.cachePolicy = .reloadIgnoringLocalCacheData

        request.setValue(
            "Bearer \(token)",
            forHTTPHeaderField: "Authorization"
        )
        request.setValue(
            "application/json",
            forHTTPHeaderField: "Accept"
        )

        if let contentType {
            request.setValue(
                contentType,
                forHTTPHeaderField: "Content-Type"
            )
        }

        for (name, value) in headers {
            request.setValue(
                value,
                forHTTPHeaderField: name
            )
        }

        let (data, response) =
            try await YHUAPI.client.data(
                for: request
            )

        guard !Task.isCancelled else { throw CancellationError() }
        guard (try? YHUKeychain.read()) == token else {
            throw NSError(domain: "YHU", code: 401, userInfo: [NSLocalizedDescriptionKey: "Your YHU account changed. Reload the current workspace."])
        }

        guard let http = response as? HTTPURLResponse else {
            throw NSError(
                domain: "YHU",
                code: 0,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Invalid server response."
                ]
            )
        }

        let result = (
            try? JSONSerialization.jsonObject(with: data)
        ) as? [String: Any] ?? [:]

        if !(200...299).contains(http.statusCode)
            || result["success"] as? Bool == false {
            let message =
                (result["message"] as? String)
                ?? (result["error"] as? String)
                ?? "Server request failed (\(http.statusCode))."

            var failure: [String: Any] = [NSLocalizedDescriptionKey: message]
            if let code = result["code"] as? String, !code.isEmpty { failure["serverCode"] = code }
            for key in ["logoutRequired", "sessionInvalidated", "accountDeleted"] {
                if result[key] as? Bool == true {
                    failure[key] = true
                }
            }
            throw NSError(domain: "YHU", code: http.statusCode, userInfo: failure)
        }

        guard !result.isEmpty else {
            throw NSError(
                domain: "YHU",
                code: 502,
                userInfo: [
                    NSLocalizedDescriptionKey:
                        "Unexpected empty response from YHU."
                ]
            )
        }

        return result
    }
}
