import Foundation

struct YHUUser: Decodable {
    let id: String?
    let uid: String?
    let fullName: String?
    let username: String?
    let email: String?
    let avatar: String?
}

struct YHUAPIReply: Decodable {
    let success: Bool?
    let message: String?
    let token: String?
    let user: YHUUser?
    let profile: YHUUser?
    let email: String?
    let verificationRequired: Bool?
    let accountDeleted: Bool?
    let code: String?
    let resetToken: String?
    let otpExpired: Bool?
    let sessionInvalidated: Bool?
    let logoutRequired: Bool?
}

struct YHUAPIError: LocalizedError {
    let status: Int
    let reply: YHUAPIReply?
    let detail: String

    var errorDescription: String? {
        reply?.message ?? detail
    }
}

private final class YHURedirectGuard: NSObject, URLSessionTaskDelegate {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        // Do not forward credentials or turn a login POST into a redirected GET.
        completionHandler(nil)
    }
}

enum YHUAPI {
    static let baseURL = URL(
        string: "https://www.younghustlersuniverse.com"
    )!

    private static let redirectGuard = YHURedirectGuard()
    // YHU_DASH_CONSOLIDATED_20261121_V1 — shared redirect-safe native API session.
    static let client: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.urlCache = nil
        configuration.requestCachePolicy = .reloadIgnoringLocalCacheData
        return URLSession(configuration: configuration, delegate: redirectGuard, delegateQueue: nil)
    }()

    static func request(
        _ route: String,
        method: String = "GET",
        json: [String: Any]? = nil,
        token: String? = nil
    ) async throws -> YHUAPIReply {
        guard route.hasPrefix("/api/"),
              let url = URL(
                string: route,
                relativeTo: baseURL
              )?.absoluteURL,
              url.scheme == "https", url.host == baseURL.host,
              url.path.hasPrefix("/api/"), url.user == nil, url.password == nil
        else {
            throw YHUAPIError(
                status: 0,
                reply: nil,
                detail: "Invalid API address."
            )
        }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.timeoutInterval = 25

        request.setValue(
            "application/json",
            forHTTPHeaderField: "Accept"
        )

        if let token, !token.isEmpty {
            request.setValue(
                "Bearer \(token)",
                forHTTPHeaderField: "Authorization"
            )
        }

        if let json {
            request.setValue(
                "application/json",
                forHTTPHeaderField: "Content-Type"
            )

            request.httpBody = try JSONSerialization
                .data(withJSONObject: json)
        }

        let (data, response) = try await client.data(
            for: request
        )

        guard let http = response as? HTTPURLResponse else {
            throw YHUAPIError(
                status: 0,
                reply: nil,
                detail: "Invalid server response."
            )
        }

        let reply = try? JSONDecoder()
            .decode(YHUAPIReply.self, from: data)

        guard (200...299).contains(http.statusCode),
              reply?.success == true
        else {
            throw YHUAPIError(
                status: http.statusCode,
                reply: reply,
                detail: "Request failed (\(http.statusCode))."
            )
        }

        guard let reply else {
            throw YHUAPIError(
                status: http.statusCode,
                reply: nil,
                detail: "Unexpected response from YHU server."
            )
        }

        return reply
    }
}
