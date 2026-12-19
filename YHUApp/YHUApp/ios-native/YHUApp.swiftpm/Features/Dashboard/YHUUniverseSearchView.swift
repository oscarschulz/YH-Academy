import SwiftUI
import Foundation

private enum YHUSearchText {
    static func value(
        _ item: [String: Any],
        _ keys: String...
    ) -> String {
        for key in keys {
            if let text = item[key] as? String,
               !text.isEmpty {
                return text
            }
        }
        return ""
    }

    static func id(_ item: [String: Any]) -> String {
        value(item, "userId", "firebaseUid", "uid", "id")
    }

    static func number(
        _ item: [String: Any],
        _ keys: String...
    ) -> Int {
        for key in keys {
            if let number = item[key] as? NSNumber {
                return number.intValue
            }
            if let text = item[key] as? String,
               let number = Int(text) {
                return number
            }
        }
        return 0
    }

    static func encoded(_ input: String) -> String {
        let allowed = CharacterSet(
            charactersIn:
                "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~"
        )
        return input.addingPercentEncoding(
            withAllowedCharacters: allowed
        ) ?? ""
    }

    static func normalize(_ input: String) -> String {
        input.folding(
            options: [.diacriticInsensitive, .caseInsensitive],
            locale: .current
        )
        .trimmingCharacters(in: .whitespacesAndNewlines)
        .replacingOccurrences(
            of: "\\s+",
            with: " ",
            options: .regularExpression
        )
    }

    static func imageURL(_ input: String) -> URL? {
        guard !input.isEmpty,
              let url = URL(
                string: input,
                relativeTo: YHUAPI.baseURL
              )?.absoluteURL,
              url.scheme == "https" else {
            return nil
        }
        return url
    }
}

private struct YHUFoundMember: Identifiable {
    let id: String
    let displayName: String
    let username: String
    let avatar: String
    let roleLabel: String
    let divisionLabel: String
    let tags: [String]
    var followers: Int
    var followed: Bool
    var followingBusy = false

    init?(
        universe: [String: Any],
        academy: [String: Any] = [:]
    ) {
        let universeId = YHUSearchText.id(universe)
        let identifier = universeId.isEmpty
            ? YHUSearchText.id(academy)
            : universeId

        guard !identifier.isEmpty else {
            return nil
        }

        id = identifier

        let primary = YHUSearchText.value(
            universe,
            "name",
            "display_name",
            "displayName",
            "fullName",
            "full_name"
        )

        let secondary = YHUSearchText.value(
            academy,
            "display_name",
            "displayName",
            "fullName",
            "full_name"
        )

        let fallback = YHUSearchText.value(
            universe,
            "username"
        )

        displayName = !primary.isEmpty
            ? primary
            : !secondary.isEmpty
                ? secondary
                : fallback.isEmpty
                    ? "YH Member"
                    : fallback

        let user = YHUSearchText.value(
            universe,
            "username"
        )

        username = (
            user.isEmpty
                ? YHUSearchText.value(academy, "username")
                : user
        ).trimmingCharacters(
            in: CharacterSet(charactersIn: "@")
        )

        let image = YHUSearchText.value(
            universe,
            "avatar",
            "avatar_url",
            "avatarUrl",
            "photo_url",
            "photoURL",
            "profile_photo",
            "profilePhoto"
        )

        avatar = image.isEmpty
            ? YHUSearchText.value(
                academy,
                "avatar",
                "avatar_url",
                "avatarUrl",
                "photo_url",
                "photoURL",
                "profile_photo",
                "profilePhoto"
              )
            : image

        let role = YHUSearchText.value(
            universe,
            "role",
            "role_label",
            "roleLabel"
        )

        roleLabel = role.isEmpty
            ? YHUSearchText.value(
                academy,
                "role_label",
                "roleLabel",
                "role"
              )
            : role

        let division = YHUSearchText.value(
            universe,
            "divisionLabel",
            "division_label",
            "division"
        )

        let academyDivision = YHUSearchText.value(
            academy,
            "divisionLabel",
            "division_label",
            "division"
        )

        divisionLabel = !division.isEmpty
            ? division
            : !academyDivision.isEmpty
                ? academyDivision
                : "academy"

        let rawTags =
            universe["search_tags"] as? [String]
            ?? universe["searchTags"] as? [String]
            ?? academy["search_tags"] as? [String]
            ?? academy["searchTags"] as? [String]
            ?? []

        tags = Array(rawTags.prefix(3))
            .map {
                $0.trimmingCharacters(
                    in: CharacterSet(charactersIn: "#")
                )
            }
            .filter { !$0.isEmpty }

        followers = YHUSearchText.number(
            academy,
            "followers_count",
            "followersCount"
        )

        if academy["followers_count"] == nil &&
           academy["followersCount"] == nil {
            followers = YHUSearchText.number(
                universe,
                "followers_count",
                "followersCount"
            )
        }

        followed =
            academy["followed_by_me"] as? Bool == true
            || academy["followedByMe"] as? Bool == true
            || universe["followed_by_me"] as? Bool == true
            || universe["followedByMe"] as? Bool == true
    }
}

struct YHUUniverseSearchView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    @Environment(\.dismiss) private var dismiss

    let currentUserId: String

    @State private var query = ""
    @State private var results: [YHUFoundMember] = []
    @State private var loading = false
    @State private var status =
        "Type at least 2 characters to search YH members."
    @State private var generation = 0
    @State private var searchTask: Task<Void, Never>?

    var body: some View {
        NavigationView {
            ZStack {
                YHUTheme.background.ignoresSafeArea()

                ScrollView {
                    VStack(
                        alignment: .leading,
                        spacing: 15
                    ) {
                        Text(YHUNativeCopy.text("ui.static.universe member search", language: yhuAccountScreenLanguage, fallback: "UNIVERSE MEMBER SEARCH"))
                            .font(YHUFont.text(.caption).bold())
                            .tracking(1.5)
                            .foregroundColor(YHUTheme.accent)

                        HStack {
                            Image(systemName: "magnifyingglass")
                                .foregroundColor(YHUTheme.accent)

                            TextField(
                                YHUNativeCopy.text("ui.static.search name, username or email", language: yhuAccountScreenLanguage, fallback: "Search name, username or email"),
                                text: $query
                            )
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .submitLabel(.search)
                            .onSubmit {
                                scheduleSearch(immediate: true)
                            }
                            .onChange(of: query) { _ in
                                scheduleSearch(immediate: false)
                            }

                            if !query.isEmpty {
                                Button {
                                    query = ""
                                } label: {
                                    Image(
                                        systemName: "xmark.circle.fill"
                                    )
                                }
                            }
                        }
                        .padding(13)
                        .background(YHUTheme.text.opacity(0.08))
                        .clipShape(
                            RoundedRectangle(cornerRadius: 12)
                        )

                        if loading {
                            ProgressView(
                                "Searching YH Universe..."
                            )
                            .tint(YHUTheme.accent)
                        }

                        if !status.isEmpty {
                            Text(status)
                                .font(YHUFont.text(.footnote))
                                .foregroundColor(YHUTheme.muted)
                        }

                        LazyVStack(spacing: 10) {
                            ForEach(results) { member in
                                memberRow(member)
                            }
                        }
                    }
                    .frame(maxWidth: 880)
                    .frame(maxWidth: .infinity)
                    .padding(16)
                }
            }
            .navigationTitle(YHUNativeCopy.text("ui.static.universe search", language: yhuAccountScreenLanguage, fallback: "Universe Search"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button(YHUNativeCopy.action(.done, language: commonActionLanguage)) {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.accent)
        .onDisappear {
            searchTask?.cancel()
            generation += 1
        }
    }

    private func memberRow(
        _ member: YHUFoundMember
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 10
        ) {
            NavigationLink(
                destination: member.id == currentUserId
                    ? AnyView(YHUProfileView())
                    : AnyView(
                        YHUVisitedMemberView(
                            memberId: member.id
                        )
                      )
            ) {
                HStack(spacing: 11) {
                    ZStack {
                        Circle()
                            .fill(
                                YHUTheme.action.opacity(0.2)
                            )

                        if let url = YHUSearchText.imageURL(
                            member.avatar
                        ) {
                            AsyncImage(url: url) { image in
                                image
                                    .resizable()
                                    .scaledToFill()
                            } placeholder: {
                                Image(systemName: "person.fill")
                            }
                        } else {
                            Text(
                                String(
                                    member.displayName.prefix(1)
                                ).uppercased()
                            )
                        }
                    }
                    .frame(width: 46, height: 46)
                    .clipShape(Circle())

                    VStack(
                        alignment: .leading,
                        spacing: 5
                    ) {
                        Text(member.displayName)
                            .font(YHUFont.text(.subheadline).bold())
                            .foregroundColor(YHUTheme.text)

                        Text(
                            [
                                member.username.isEmpty
                                    ? ""
                                    : "@" + member.username,
                                member.divisionLabel,
                                member.roleLabel
                            ]
                            .filter { !$0.isEmpty }
                            .joined(separator: " · ")
                        )
                        .font(YHUFont.text(.caption2))
                        .foregroundColor(YHUTheme.muted)

                        if !member.tags.isEmpty {
                            Text(
                                member.tags.map {
                                    "#" + $0
                                }.joined(separator: " · ")
                            )
                            .font(YHUFont.text(.caption2))
                            .foregroundColor(YHUTheme.accent)
                        }
                    }

                    Spacer(minLength: 0)

                    Image(systemName: "chevron.right")
                        .foregroundColor(YHUTheme.accent)
                }
            }
            .buttonStyle(.plain)

            HStack {
                Text("\(member.followers) followers")
                    .font(YHUFont.text(.caption2))
                    .foregroundColor(YHUTheme.muted)

                Spacer()

                if member.id != currentUserId {
                    Button(
                        member.followingBusy
                            ? "Updating..."
                            : member.followed
                                ? "Following"
                                : "Follow"
                    ) {
                        Task {
                            await toggleFollow(member)
                        }
                    }
                    .font(YHUFont.text(.caption).bold())
                    .buttonStyle(.bordered)
                    .disabled(member.followingBusy)
                }
            }
        }
        .padding(14)
        .background(
            YHUTheme.surface
        )
        .clipShape(
            RoundedRectangle(cornerRadius: 14)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 14)
                .stroke(YHUTheme.accent.opacity(0.16))
        )
    }

    private func scheduleSearch(
        immediate: Bool
    ) {
        generation += 1
        let current = generation

        searchTask?.cancel()

        let term = query.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        if term.count < 2 {
            loading = false
            results = []

            status = term.isEmpty
                ? "Type at least 2 characters to search YH members."
                : "Enter at least 2 characters."
            return
        }

        loading = true
        status = ""

        searchTask = Task {
            if !immediate {
                do {
                    try await Task.sleep(
                        nanoseconds: 120_000_000
                    )
                } catch {
                    return
                }
            }

            await performSearch(
                term,
                generation: current
            )
        }
    }

    @MainActor
    private func performSearch(
        _ term: String,
        generation searchGeneration: Int
    ) async {
        let encoded = YHUSearchText.encoded(term)

        let isEmail = term.range(
            of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#,
            options: .regularExpression
        ) != nil

        async let universe: [String: Any]? =
            try? YHUAPI.requestObject(
                "/api/plaza/business-members?q=\(encoded)&division=all&limit=24"
            )

        async let academy: [String: Any]? =
            isEmail
                ? nil
                : (try? await YHUAPI.requestObject(
                    "/api/academy/community/members?limit=24&query=\(encoded)"
                  ))

        let (u, a) = await (universe, academy)

        guard searchGeneration == generation,
              !Task.isCancelled else {
            return
        }

        loading = false

        if u == nil && a == nil {
            results = []
            status = "Failed to search YH members."
            return
        }

        let academyItems =
            a?["members"] as? [[String: Any]] ?? []

        let universeItems =
            u?["members"] as? [[String: Any]] ?? []

        let academyById = Dictionary(
            academyItems.compactMap {
                entry -> (String, [String: Any])? in

                let id = YHUSearchText.id(entry)

                return id.isEmpty
                    ? nil
                    : (id, entry)
            },
            uniquingKeysWith: {
                previous, _ in previous
            }
        )

        var merged: [String: YHUFoundMember] = [:]

        for raw in universeItems {
            let id = YHUSearchText.id(raw)

            guard !id.isEmpty,
                  let member = YHUFoundMember(
                    universe: raw,
                    academy: academyById[id] ?? [:]
                  ) else {
                continue
            }

            merged[id] = member
        }

        for raw in academyItems {
            let id = YHUSearchText.id(raw)

            guard !id.isEmpty,
                  merged[id] == nil,
                  let member = YHUFoundMember(
                    universe: [:],
                    academy: raw
                  ) else {
                continue
            }

            merged[id] = member
        }

        let needle = YHUSearchText.normalize(term)

        func rank(
            _ member: YHUFoundMember
        ) -> Int {
            let name = YHUSearchText.normalize(
                member.displayName
            )

            let username = YHUSearchText.normalize(
                member.username
            )

            if name == needle || username == needle {
                return 0
            }

            if name.hasPrefix(needle) ||
               username.hasPrefix(needle) {
                return 1
            }

            return 2
        }

        results = Array(merged.values)
            .filter {
                YHUSearchText.normalize(
                    $0.displayName
                ).contains(needle)
                ||
                YHUSearchText.normalize(
                    $0.username
                ).contains(needle)
            }
            .sorted { left, right in
                let order = rank(left) - rank(right)

                return order == 0
                    ? left.displayName.localizedCompare(
                        right.displayName
                      ) == .orderedAscending
                    : order < 0
            }
            .prefix(24)
            .map { $0 }

        status = results.isEmpty
            ? "No YH members found for \"\(term)\"."
            : ""
    }

    @MainActor
    private func toggleFollow(
        _ member: YHUFoundMember
    ) async {
        guard member.id != currentUserId,
              let index = results.firstIndex(
                where: {
                    $0.id == member.id
                }
              ),
              !results[index].followingBusy else {
            return
        }

        results[index].followingBusy = true
        let earlier = results[index].followed

        defer {
            if let currentIndex = results.firstIndex(
                where: {
                    $0.id == member.id
                }
            ) {
                results[currentIndex].followingBusy = false
            }
        }

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/academy/community/members/\(YHUSearchText.encoded(member.id))/follow",
                    method: "POST",
                    json: [
                        "following": !earlier
                    ]
                )

            if let updated = results.firstIndex(
                where: {
                    $0.id == member.id
                }
            ) {
                results[updated].followed =
                    response["following"] as? Bool
                    ?? !earlier

                results[updated].followers =
                    (response["followersCount"] as? NSNumber)?
                        .intValue
                    ?? (response["followers_count"] as? NSNumber)?
                        .intValue
                    ?? results[updated].followers
            }
        } catch {
            status = error.localizedDescription
        }
    }
}

private struct YHUProfileDMRoute: Identifiable {
    let id: String
}

struct YHUVisitedMemberView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    @AppStorage("yhuContentLanguage") private var commonActionLanguage = "en"
    // YHU_DASHBOARD_P4_MEMBER_PARITY_20261120
    @EnvironmentObject private var session: YHUSession
    let memberId: String

    @State private var profile: [String: Any] = [:]
    @State private var account: [String: Any] = [:]

    @State private var errorText = ""
    @State private var message = ""
    @State private var loading = true
    @State private var busy = false
    @State private var messageBusy = false
    @State private var openedDM: YHUProfileDMRoute?

    @State private var followed = false
    @State private var followers = 0
    @State private var isFriend = false
    @State private var requestPending = false
    @State private var incomingId = ""

    private var signedInID: String {
        if case .signedIn(let user) = session.state {
            return user.id ?? user.uid ?? ""
        }
        return ""
    }

    private var cover: String {
        if account["profile_cover_removed"] as? Bool == true {
            return ""
        }
        let main = YHUSearchText.value(
            account, "cover_photo", "coverPhoto", "cover_url", "coverUrl"
        )
        return main.isEmpty
            ? YHUSearchText.value(
                profile, "cover_photo", "coverPhoto", "cover_url", "coverUrl"
              ) : main
    }

    private var name: String {
        let academy = YHUSearchText.value(
            account,
            "display_name",
            "displayName",
            "fullName",
            "username"
        )

        let universe = YHUSearchText.value(
            profile,
            "display_name",
            "displayName",
            "fullName",
            "name",
            "username"
        )

        return !academy.isEmpty
            ? academy
            : !universe.isEmpty
                ? universe
                : "YH Member"
    }

    private var photo: String {
        let academy = YHUSearchText.value(
            account,
            "avatar",
            "avatar_url",
            "avatarUrl",
            "profile_photo"
        )

        let universe = YHUSearchText.value(
            profile,
            "avatar",
            "avatar_url",
            "avatarUrl",
            "profile_photo"
        )

        return !academy.isEmpty
            ? academy
            : universe
    }

    private var bio: String {
        let academy = YHUSearchText.value(
            account,
            "bio"
        )

        return !academy.isEmpty
            ? academy
            : YHUSearchText.value(
                profile,
                "bio"
              )
    }

    var body: some View {
        ScrollView {
            VStack(
                alignment: .leading,
                spacing: 16
            ) {
                if loading {
                    ProgressView(
                        "Checking profile access..."
                    )
                    .tint(YHUTheme.accent)
                }

                if !errorText.isEmpty {
                    Text(errorText)
                        .font(YHUFont.text(.footnote))
                        .foregroundColor(YHUTheme.warning)

                    Button(YHUNativeCopy.action(.retry, language: commonActionLanguage)) {
                        Task {
                            await load()
                        }
                    }
                    .buttonStyle(.bordered)
                }

                if !loading && errorText.isEmpty {
                    ZStack {
                        LinearGradient(
                            colors: [YHUTheme.action.opacity(0.45), YHUTheme.background],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )
                        if let address = YHUSearchText.imageURL(cover) {
                            AsyncImage(url: address) { image in
                                image.resizable().scaledToFill()
                            } placeholder: { Color.clear }
                        }
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 155)
                    .clipped()
                    .clipShape(RoundedRectangle(cornerRadius: 14))

                    HStack(spacing: 13) {
                        ZStack {
                            Circle()
                                .fill(
                                    YHUTheme.action.opacity(0.2)
                                )

                            if let url = YHUSearchText.imageURL(
                                photo
                            ) {
                                AsyncImage(url: url) { image in
                                    image
                                        .resizable()
                                        .scaledToFill()
                                } placeholder: {
                                    Image(systemName: "person.fill")
                                }
                            } else {
                                Text(String(name.prefix(1)))
                                    .font(YHUFont.title(.title).bold())
                            }
                        }
                        .frame(width: 78, height: 78)
                        .clipShape(Circle())

                        VStack(
                            alignment: .leading,
                            spacing: 5
                        ) {
                            Text(name)
                                .font(YHUFont.title(.title2).bold())
                                .foregroundColor(YHUTheme.text)

                            Text(
                                "@" + YHUSearchText.value(
                                    account,
                                    "username"
                                )
                            )
                            .font(YHUFont.text(.caption))
                            .foregroundColor(YHUTheme.muted)
                        }
                    }

                    HStack(spacing: 16) {
                        Text("\(followers) Followers")
                        Spacer(minLength: 4)
                        Text("\(YHUSearchText.number(account, "following_count", "followingCount")) Following")
                        Spacer(minLength: 4)
                        Text("\(YHUSearchText.number(account, "friends_count", "friend_count", "friendsCount")) Friends")
                    }
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.muted)

                    YHUStaticText("ABOUT", key: "about")
                        .font(YHUFont.text(.caption).bold())
                        .foregroundColor(YHUTheme.accent)

                    Text(
                        bio.isEmpty
                            ? "No profile bio yet."
                            : bio
                    )
                    .font(YHUFont.text(.subheadline))
                    .foregroundColor(YHUTheme.text)

                    let tags =
                        account["search_tags"] as? [String]
                        ?? account["searchTags"] as? [String]
                        ?? []

                    if !tags.isEmpty {
                        Text(
                            tags.map {
                                "#" + $0
                            }.joined(separator: " · ")
                        )
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.accent)
                    }

                    collaborationPanel

                    HStack {
                        Button(
                            followed ? "Following" : "Follow"
                        ) {
                            Task {
                                await follow()
                            }
                        }
                        .buttonStyle(YHUWebPrimaryButtonStyle())
                        .disabled(busy)

                        if !isFriend {
                            Button(
                                incomingId.isEmpty
                                    ? requestPending
                                        ? "Request Sent"
                                        : "Add Friend"
                                    : "Accept Request"
                            ) {
                                Task {
                                    await friendRequest()
                                }
                            }
                            .buttonStyle(.bordered)
                            .disabled(
                                busy ||
                                (requestPending && incomingId.isEmpty)
                            )
                        } else {
                            Label(
                                YHUNativeCopy.text("ui.static.friends", language: yhuAccountScreenLanguage, fallback: "Friends"),
                                systemImage: "checkmark.circle"
                            )
                            .foregroundColor(YHUTheme.success)
                            .font(YHUFont.text(.caption))
                        }

                        if !signedInID.isEmpty && signedInID != memberId {
                            Button(messageBusy ? "Opening..." : "Message") {
                                Task { await openDirectMessage() }
                            }
                            .buttonStyle(.bordered)
                            .disabled(messageBusy || busy)
                        }
                    }

                    if !message.isEmpty {
                        Text(message)
                            .font(YHUFont.text(.footnote))
                            .foregroundColor(YHUTheme.accent)
                    }

                    let posts =
                        account["recent_posts"] as? [[String: Any]]
                        ?? account["recentPosts"] as? [[String: Any]]
                        ?? profile["recent_posts"] as? [[String: Any]]
                        ?? profile["recentPosts"] as? [[String: Any]]
                        ?? []

                    if !posts.isEmpty {
                        YHUStaticText("RECENT POSTS", key: "recent posts")
                            .font(YHUFont.text(.caption).bold())
                            .foregroundColor(YHUTheme.accent)

                        ForEach(posts.indices, id: \.self) { index in
                            let post = posts[index]
                            VStack(alignment: .leading, spacing: 9) {
                                Text(YHUSearchText.value(
                                    post, "body", "text", "content"
                                ))
                                .font(YHUFont.text(.subheadline))
                                .foregroundColor(YHUTheme.text)

                                HStack(spacing: 16) {
                                    Label("\(YHUSearchText.number(post, "like_count", "likeCount")) likes", systemImage: "heart")
                                    Label("\(YHUSearchText.number(post, "comment_count", "commentCount")) comments", systemImage: "bubble.left")
                                }
                                .font(YHUFont.text(.caption))
                                .foregroundColor(YHUTheme.muted)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(YHUTheme.text.opacity(0.05))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }
                }
            }
            .frame(maxWidth: 840)
            .frame(maxWidth: .infinity)
            .padding(16)
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle(YHUNativeCopy.text("ui.static.member profile", language: yhuAccountScreenLanguage, fallback: "Member Profile"))
        .navigationBarTitleDisplayMode(.inline)
        .tint(YHUTheme.accent)
        .task {
            await load()
        }
        .refreshable {
            await load()
        }
        .sheet(item: $openedDM) { route in
            YHUMessagesView(
                currentUserId: signedInID,
                initialRoomId: route.id,
                scope: .universal
            )
        }
    }

    private var collaborationPanel: some View {
        let role = YHUSearchText.value(
            account, "role_label", "roleLabel", "trustTier"
        )
        let track = YHUSearchText.value(
            account, "role_track", "roleTrack"
        )
        let tags = [
            ("Looking For", account["looking_for"] as? [String] ?? []),
            ("Can Offer", account["can_offer"] as? [String] ?? [])
        ]
        let signals = [
            ("Availability", YHUSearchText.value(account, "availability")),
            ("Work Mode", YHUSearchText.value(account, "work_mode", "workMode")),
            ("Proof Focus", YHUSearchText.value(account, "proof_focus", "proofFocus"))
        ]
        let marketplace = account["marketplace_ready"] as? Bool == true
            || profile["marketplace_ready"] as? Bool == true

        return VStack(alignment: .leading, spacing: 9) {
            YHUStaticText("MEMBERSHIP & PROFILE", key: "membership & profile")
                .font(YHUFont.text(.caption).bold())
                .foregroundColor(YHUTheme.accent)
            Text(role.isEmpty ? "YH Universe Member" : role)
                .font(YHUFont.text(.subheadline).bold())
                .foregroundColor(YHUTheme.text)
            if !track.isEmpty {
                Text("Role Track: " + track)
                    .font(YHUFont.text(.caption))
                    .foregroundColor(YHUTheme.muted)
            }
            if marketplace {
                Label(YHUNativeCopy.text("ui.static.marketplace ready", language: yhuAccountScreenLanguage, fallback: "Marketplace Ready"), systemImage: "checkmark.seal")
                    .font(YHUFont.text(.caption)).foregroundColor(YHUTheme.success)
            }
            ForEach(tags.indices, id: \.self) { index in
                if !tags[index].1.isEmpty {
                    Text(tags[index].0 + ": " + tags[index].1.joined(separator: ", "))
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)
                }
            }
            ForEach(signals.indices, id: \.self) { index in
                if !signals[index].1.isEmpty {
                    Text(signals[index].0 + ": " + signals[index].1)
                        .font(YHUFont.text(.caption))
                        .foregroundColor(YHUTheme.muted)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(14)
        .background(YHUTheme.text.opacity(0.05))
        .clipShape(RoundedRectangle(cornerRadius: 13))
    }

    @MainActor
    private func openDirectMessage() async {
        guard !busy, !messageBusy else { return }
        guard !signedInID.isEmpty && signedInID != memberId else {
            message = "Sign in to message another member."
            return
        }
        messageBusy = true
        defer { messageBusy = false }
        do {
            let result = try await YHUAPI.requestObject(
                "/api/realtime/rooms",
                method: "POST",
                json: ["roomScope": "universal", "roomType": "dm", "targetUserId": memberId]
            )
            let room = result["room"] as? [String: Any] ?? [:]
            let id = YHUSearchText.value(room, "id", "roomId", "room_id")
            guard !id.isEmpty, YHUMessageScope.universal.acceptsRoom(room) else {
                throw NSError(
                    domain: "YHU", code: 502,
                    userInfo: [NSLocalizedDescriptionKey:
                        "The server did not confirm the direct message room."]
                )
            }
            openedDM = YHUProfileDMRoute(id: id)
        } catch {
            message = error.localizedDescription
        }
    }

    @MainActor
    private func load() async {
        guard !memberId.isEmpty else {
            errorText = "Missing member ID."
            loading = false
            return
        }

        loading = true
        errorText = ""
        profile = [:]
        account = [:]

        defer {
            loading = false
        }

        let id = YHUSearchText.encoded(memberId)

        do {
            // Preserve backend privacy and block decisions.
            _ = try await YHUAPI.requestObject(
                "/api/realtime/profile-access/\(id)"
            )

            async let academy: [String: Any]? =
                try? YHUAPI.requestObject(
                    "/api/academy/community/members/\(id)/profile"
                )

            async let universe: [String: Any]? =
                try? YHUAPI.requestObject(
                    "/api/universe/profile/\(id)"
                )

            let (a, u) = await (academy, universe)

            let academyProfile =
                a?["profile"] as? [String: Any] ?? [:]

            let universeProfile =
                u?["profile"] as? [String: Any] ?? [:]

            guard !academyProfile.isEmpty ||
                  !universeProfile.isEmpty else {
                errorText = YHUNativeCopy.text("ui.static.profile not found.", language: commonActionLanguage, fallback: "Profile not found.")
                return
            }

            account = academyProfile
            profile = universeProfile

            followed =
                account["followed_by_me"] as? Bool == true
                || account["followedByMe"] as? Bool == true
                || profile["followed_by_me"] as? Bool == true

            followers = YHUSearchText.number(
                account,
                "followers_count",
                "followersCount"
            )

            if account["followers_count"] == nil &&
               account["followersCount"] == nil {
                followers = YHUSearchText.number(
                    profile,
                    "followers_count",
                    "followersCount"
                )
            }

            isFriend =
                account["is_friend"] as? Bool == true
                || account["isFriend"] as? Bool == true

            requestPending =
                account["outgoing_friend_request_pending"]
                    as? Bool == true

            incomingId = YHUSearchText.value(
                account,
                "incoming_friend_request_id",
                "incomingFriendRequestId"
            )
        } catch {
            errorText = error.localizedDescription
        }
    }

    @MainActor
    private func follow() async {
        guard !busy else {
            return
        }

        busy = true

        defer {
            busy = false
        }

        do {
            let response =
                try await YHUAPI.requestObject(
                    "/api/academy/community/members/\(YHUSearchText.encoded(memberId))/follow",
                    method: "POST",
                    json: [
                        "following": !followed
                    ]
                )

            followed =
                response["following"] as? Bool
                ?? !followed

            followers =
                (response["followersCount"] as? NSNumber)?
                    .intValue
                ?? (response["followers_count"] as? NSNumber)?
                    .intValue
                ?? followers

            message = followed
                ? "Member followed."
                : "Member unfollowed."
        } catch {
            message = error.localizedDescription
        }
    }

    @MainActor
    private func friendRequest() async {
        guard !busy else {
            return
        }

        busy = true

        defer {
            busy = false
        }

        do {
            if !incomingId.isEmpty {
                _ = try await YHUAPI.requestObject(
                    "/api/academy/feed/friend-requests/\(YHUSearchText.encoded(incomingId))/respond",
                    method: "POST",
                    json: [
                        "action": "accept"
                    ]
                )

                message = "Friend request accepted."
                isFriend = true
                incomingId = ""
                requestPending = false
            } else {
                _ = try await YHUAPI.requestObject(
                    "/api/academy/feed/friend-requests",
                    method: "POST",
                    json: [
                        "receiverId": memberId
                    ]
                )

                requestPending = true
                message = "Friend request sent."
            }
        } catch {
            message = error.localizedDescription
        }
    }
}
