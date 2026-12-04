import SwiftUI
import UIKit
import PhotosUI

private enum YHUProfileFields {
    static func object(_ item: Any?) -> [String: Any] {
        item as? [String: Any] ?? [:]
    }

    static func string(
        _ a: [String: Any],
        _ b: [String: Any],
        _ names: [String]
    ) -> String {
        for source in [a, b] {
            for name in names {
                if let value = source[name] as? String,
                   !value.isEmpty {
                    return value
                }
            }
        }
        return ""
    }

    static func array(
        _ a: [String: Any],
        _ b: [String: Any],
        _ names: [String]
    ) -> [String] {
        for source in [a, b] {
            for name in names {
                if let values = source[name] as? [String],
                   !values.isEmpty {
                    return values
                }
            }
        }
        return []
    }

    static func count(
        _ a: [String: Any],
        _ b: [String: Any],
        _ names: [String]
    ) -> Int {
        for source in [a, b] {
            for name in names {
                if let value = source[name] as? NSNumber {
                    return value.intValue
                }
            }
        }
        return 0
    }

    static func pieces(_ text: String) -> [String] {
        Array(
            text.split(separator: ",")
                .map {
                    $0.trimmingCharacters(
                        in: .whitespacesAndNewlines
                    )
                }
                .filter { !$0.isEmpty }
                .prefix(12)
        )
    }
}

private struct YHUProfileModel {
    var name = ""
    var username = ""
    var bio = ""
    var avatar = ""
    var cover = ""
    var role = ""
    var memberRole = ""
    var tags = [String]()
    var lookingFor = [String]()
    var canOffer = [String]()
    var availability = ""
    var workMode = ""
    var proofFocus = ""
    var marketplace = false
    var followers = 0
    var following = 0
    var friends = 0
    var posts = [[String: Any]]()

    func hasSameEditableFields(as other: Self) -> Bool {
        let text = [name, username, bio, role, availability, workMode, proofFocus]
        let otherText = [other.name, other.username, other.bio, other.role, other.availability, other.workMode, other.proofFocus]
        return text == otherText
            && [tags, lookingFor, canOffer] == [other.tags, other.lookingFor, other.canOffer]
            && marketplace == other.marketplace
    }

    init(
        academy a: [String: Any],
        universe b: [String: Any]
    ) {
        func v(_ keys: String...) -> String {
            YHUProfileFields.string(a, b, keys)
        }

        func ls(_ keys: String...) -> [String] {
            YHUProfileFields.array(a, b, keys)
        }

        name = v(
            "display_name", "displayName",
            "fullName", "full_name", "name", "username"
        )

        username = v("username").trimmingCharacters(
            in: CharacterSet(charactersIn: "@")
        )

        bio = v("bio")

        avatar = a["profile_avatar_removed"] as? Bool == true
            ? ""
            : v(
                "avatar", "avatar_url", "avatarUrl",
                "profile_photo", "profilePhoto", "photoURL"
              )

        cover = a["profile_cover_removed"] as? Bool == true
            ? ""
            : v(
                "cover_photo", "coverPhoto",
                "cover_url", "coverUrl"
              )

        role = v("role_track", "roleTrack")
        memberRole = v("role_label", "roleLabel", "trustTier")
        if memberRole.isEmpty { memberRole = "YH Universe Member" }
        tags = ls("search_tags", "searchTags")
        lookingFor = ls("looking_for", "lookingFor")
        canOffer = ls("can_offer", "canOffer")
        availability = v("availability")
        workMode = v("work_mode", "workMode")
        proofFocus = v("proof_focus", "proofFocus")

        marketplace =
            a["marketplace_ready"] as? Bool == true
            || b["marketplace_ready"] as? Bool == true
            || a["marketplaceReady"] as? Bool == true
            || b["marketplaceReady"] as? Bool == true

        followers = YHUProfileFields.count(
            a, b, ["followers_count", "followersCount"]
        )

        following = YHUProfileFields.count(
            a, b, ["following_count", "followingCount"]
        )

        friends = YHUProfileFields.count(
            a, b, [
                "friends_count",
                "friend_count",
                "friendsCount"
            ]
        )

        posts = [
            b["recent_posts"], b["recentPosts"],
            a["recent_posts"], a["recentPosts"]
        ]
        .compactMap { $0 as? [[String: Any]] }
        .first { !$0.isEmpty } ?? []
    }
}

private enum YHUPhotoTarget: String, Identifiable {
    case avatar, cover

    var id: String { rawValue }

    var size: CGSize {
        self == .avatar
            ? CGSize(width: 512, height: 512)
            : CGSize(width: 1600, height: 600)
    }
}

private struct YHUPhotoLibrary:
    UIViewControllerRepresentable {

    let onPick: (UIImage?) -> Void

    func makeUIViewController(
        context: Context
    ) -> PHPickerViewController {
        var config = PHPickerConfiguration(
            photoLibrary: .shared()
        )
        config.filter = .images
        config.selectionLimit = 1

        let picker = PHPickerViewController(
            configuration: config
        )
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(
        _ controller: PHPickerViewController,
        context: Context
    ) {}

    func makeCoordinator() -> Coordinator {
        Coordinator(onPick)
    }

    final class Coordinator:
        NSObject, PHPickerViewControllerDelegate {

        let onPick: (UIImage?) -> Void

        init(_ onPick: @escaping (UIImage?) -> Void) {
            self.onPick = onPick
        }

        func picker(
            _ picker: PHPickerViewController,
            didFinishPicking results: [PHPickerResult]
        ) {
            guard let item = results.first?.itemProvider,
                  item.canLoadObject(
                    ofClass: UIImage.self
                  ) else {
                DispatchQueue.main.async {
                    self.onPick(nil)
                }
                return
            }

            item.loadObject(
                ofClass: UIImage.self
            ) { result, _ in
                DispatchQueue.main.async {
                    self.onPick(result as? UIImage)
                }
            }
        }
    }
}

private struct YHUPhotoCropper: View {
    @Environment(\.dismiss) private var dismiss

    let kind: YHUPhotoTarget
    let done: (Data) -> Void

    @State private var picture: UIImage?
    @State private var zoom: CGFloat = 1
    @State private var translation: CGSize = .zero

    @GestureState private var pinch: CGFloat = 1
    @GestureState private var drag: CGSize = .zero

    private var viewport: CGSize {
        kind == .avatar
            ? CGSize(width: 280, height: 280)
            : CGSize(width: 280, height: 105)
    }

    private func limited(
        _ movement: CGSize,
        picture: UIImage,
        zoom: CGFloat
    ) -> CGSize {
        let fit = max(
            viewport.width / max(1, picture.size.width),
            viewport.height / max(1, picture.size.height)
        ) * zoom

        let maxX = max(
            0,
            (picture.size.width * fit - viewport.width) / 2
        )
        let maxY = max(
            0,
            (picture.size.height * fit - viewport.height) / 2
        )

        return CGSize(
            width: min(maxX, max(-maxX, movement.width)),
            height: min(maxY, max(-maxY, movement.height))
        )
    }

    var body: some View {
        NavigationView {
            Group {
                if let picture {
                    let currentZoom = min(
                        4,
                        max(1, zoom * pinch)
                    )

                    let movement = limited(
                        CGSize(
                            width: translation.width + drag.width,
                            height: translation.height + drag.height
                        ),
                        picture: picture,
                        zoom: currentZoom
                    )

                    VStack(spacing: 20) {
                        Text("Drag and pinch to adjust the crop.")
                            .font(.subheadline)
                            .foregroundColor(YHUTheme.muted)

                        Image(uiImage: picture)
                            .resizable()
                            .scaledToFill()
                            .frame(
                                width: viewport.width,
                                height: viewport.height
                            )
                            .scaleEffect(currentZoom)
                            .offset(movement)
                            .frame(
                                width: viewport.width,
                                height: viewport.height
                            )
                            .clipped()
                            .clipShape(
                                RoundedRectangle(
                                    cornerRadius:
                                        kind == .avatar ? 140 : 10
                                )
                            )
                            .overlay(
                                RoundedRectangle(
                                    cornerRadius:
                                        kind == .avatar ? 140 : 10
                                )
                                .stroke(YHUTheme.cyan, lineWidth: 2)
                            )
                            .simultaneousGesture(
                                DragGesture()
                                    .updating($drag) {
                                        event, state, _ in
                                        state = event.translation
                                    }
                                    .onEnded { value in
                                        translation = limited(
                                            CGSize(
                                                width:
                                                    translation.width
                                                    + value.translation.width,
                                                height:
                                                    translation.height
                                                    + value.translation.height
                                            ),
                                            picture: picture,
                                            zoom: zoom
                                        )
                                    }
                            )
                            .simultaneousGesture(
                                MagnificationGesture()
                                    .updating($pinch) {
                                        value, state, _ in
                                        state = value
                                    }
                                    .onEnded { value in
                                        zoom = min(
                                            4,
                                            max(1, zoom * value)
                                        )

                                        translation = limited(
                                            translation,
                                            picture: picture,
                                            zoom: zoom
                                        )
                                    }
                            )

                        HStack {
                            Button("Reset") {
                                zoom = 1
                                translation = .zero
                            }

                            Button("Apply Crop") {
                                guard let bytes = crop(picture)
                                else { return }

                                done(bytes)
                                dismiss()
                            }
                            .buttonStyle(.borderedProminent)
                        }

                        Spacer()
                    }
                    .padding()
                } else {
                    YHUPhotoLibrary { picked in
                        if let picked {
                            picture = picked
                        } else {
                            dismiss()
                        }
                    }
                }
            }
            .background(
                YHUTheme.background.ignoresSafeArea()
            )
            .navigationTitle(
                kind == .avatar
                    ? "Profile Photo"
                    : "Cover Photo"
            )
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
            }
        }
        .navigationViewStyle(.stack)
        .tint(YHUTheme.cyan)
        .preferredColorScheme(.dark)
    }

    private func crop(_ image: UIImage) -> Data? {
        let size = kind.size

        let fit = max(
            viewport.width / max(1, image.size.width),
            viewport.height / max(1, image.size.height)
        ) * zoom

        let factor = size.width / viewport.width
        let width = image.size.width * fit * factor
        let height = image.size.height * fit * factor

        let offset = limited(
            translation,
            picture: image,
            zoom: zoom
        )

        let offsetX = (
            (viewport.width - image.size.width * fit) / 2
            + offset.width
        ) * factor

        let offsetY = (
            (viewport.height - image.size.height * fit) / 2
            + offset.height
        ) * factor

        let rendered = UIGraphicsImageRenderer(
            size: size
        ).image { context in
            UIColor.black.setFill()

            context.cgContext.fill(
                CGRect(origin: .zero, size: size)
            )

            image.draw(
                in: CGRect(
                    x: offsetX,
                    y: offsetY,
                    width: width,
                    height: height
                )
            )
        }

        return rendered.jpegData(
            compressionQuality: 0.76
        )
    }
}

// YHU_UI_SINGLE_PASS_20261121_V2
struct YHUProfileView: View {
    // YHU_DASHBOARD_P4_PROFILE_PARITY_20261120
    @Environment(\.horizontalSizeClass) private var sizeClass
    @State private var profile: YHUProfileModel?
    @State private var draft: YHUProfileModel?
    @State private var draftBaseline: YHUProfileModel?
    @State private var showDiscardProfile = false
    @State private var showDiscardPost = false

    @State private var avatarData: Data?
    @State private var coverData: Data?

    @State private var removeAvatar = false
    @State private var removeCover = false

    @State private var photoTarget: YHUPhotoTarget?

    @State private var editing = false
    @State private var loading = false
    @State private var saving = false
    @State private var postBusy = false

    @State private var postText = ""
    @State private var errorText = ""
    @State private var message = ""

    @Environment(\.dismiss) private var dismissFromDivision
    var onClose: (() -> Void)? = nil
    var protectsNavigationDraft = false

    private var hasUnsentPost: Bool {
        !postText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func requestCloseProfile() {
        if hasUnsentPost { showDiscardPost = true }
        else { closeProfile() }
    }

    private func closeProfile() {
        if let onClose { onClose() }
        else if protectsNavigationDraft { dismissFromDivision() }
    }

    private var hasProfileDraft: Bool {
        if avatarData != nil || coverData != nil || removeAvatar || removeCover { return true }
        guard let draft, let draftBaseline else { return false }
        return !draft.hasSameEditableFields(as: draftBaseline)
    }

    var body: some View {
        ScrollView {
            VStack(
                alignment: .leading,
                spacing: 14
            ) {
                if loading {
                    ProgressView("Loading YHU profile...")
                        .tint(YHUTheme.cyan)
                }

                if !errorText.isEmpty {
                    Text(errorText)
                        .foregroundColor(.orange)
                }

                if !message.isEmpty {
                    Text(message)
                        .foregroundColor(YHUTheme.cyan)
                }

                if let profile {
                    profileSection(featured: true) {
                        profilePanel(profile)
                        Divider().overlay(YHUTheme.goldSeam)
                        if sizeClass == .regular {
                            HStack(alignment: .top, spacing: 20) {
                                infoPanel(profile)
                                membershipPanel(profile)
                            }
                        } else {
                            infoPanel(profile)
                            Divider()
                            membershipPanel(profile)
                        }
                    }

                    profileSection(featured: true) {
                        postComposer
                    }
                    profileSection(featured: true) {
                        postsPanel(profile)
                    }
                }
            }
            .frame(maxWidth: 1180)
            .frame(maxWidth: .infinity)
            .padding(16)
        }
        .background(
            YHUTheme.background.ignoresSafeArea()
        )
        .navigationTitle("My Profile")
        .navigationBarTitleDisplayMode(.inline)
        .tint(YHUTheme.cyan)
        .preferredColorScheme(.dark)
        .refreshable {
            await reload()
        }
        .task {
            await reload()
        }
        .toolbar {
            ToolbarItem(placement: .navigationBarTrailing) {
                if onClose != nil || (protectsNavigationDraft && hasUnsentPost) {
                    Button(protectsNavigationDraft ? "Back" : "Done", action: requestCloseProfile)
                    .disabled(postBusy)
                }
            }
        }
        .navigationBarBackButtonHidden(protectsNavigationDraft && hasUnsentPost)
        .confirmationDialog("Discard your unsent post?", isPresented: $showDiscardPost, titleVisibility: .visible) {
            Button("Discard Post", role: .destructive) { closeProfile() }
            Button("Keep Editing", role: .cancel) {}
        }
        .sheet(isPresented: $editing, onDismiss: clearProfileDraft) {
            editSheet
        }
    }

    private func panel<Content: View>(
        @ViewBuilder _ content: () -> Content
    ) -> some View {
        content()
            .frame(
                maxWidth: .infinity,
                alignment: .leading
            )
            .padding(.vertical, 5)
    }

    private func url(_ text: String) -> URL? {
        guard !text.isEmpty,
              let url = URL(
                string: text,
                relativeTo: YHUAPI.baseURL
              )?.absoluteURL,
              url.scheme == "https" else {
            return nil
        }

        return url
    }

    private func profilePanel(
        _ p: YHUProfileModel
    ) -> some View {
        panel {
            VStack(
                alignment: .leading,
                spacing: 11
            ) {
                ZStack(alignment: .bottomLeading) {
                    ZStack {
                        LinearGradient(
                            colors: [
                                .blue.opacity(0.5),
                                .black
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        )

                        if let imageURL = url(p.cover) {
                            AsyncImage(url: imageURL) { image in
                                image
                                    .resizable()
                                    .scaledToFill()
                            } placeholder: {
                                Color.clear
                            }
                        }
                    }
                    .frame(height: 145)
                    .frame(maxWidth: .infinity)
                    .clipped()
                    .clipShape(
                        RoundedRectangle(cornerRadius: 12)
                    )

                    ZStack {
                        Circle()
                            .fill(
                                Color(
                                    red: 0.07,
                                    green: 0.24,
                                    blue: 0.36
                                )
                            )

                        if let imageURL = url(p.avatar) {
                            AsyncImage(url: imageURL) { image in
                                image
                                    .resizable()
                                    .scaledToFill()
                            } placeholder: {
                                Text(String(p.name.prefix(1)))
                            }
                        } else {
                            Text(String(p.name.prefix(1)))
                        }
                    }
                    .frame(width: 85, height: 85)
                    .clipShape(Circle())
                    .overlay(
                        Circle()
                            .stroke(
                                YHUTheme.cyan,
                                lineWidth: 2
                            )
                    )
                    .offset(x: 14, y: 32)
                }
                .padding(.bottom, 27)

                Text(
                    p.name.isEmpty
                        ? "YH Member"
                        : p.name
                )
                .font(.title2.bold())
                .foregroundColor(.white)

                Text(
                    "@" + (
                        p.username.isEmpty
                            ? "yh-member"
                            : p.username
                    )
                )
                .foregroundColor(YHUTheme.muted)

                HStack(spacing: 18) {
                    stat("Followers", p.followers)
                    stat("Following", p.following)
                    stat("Friends", p.friends)
                }

                Button("Edit Profile") {
                    draft = p
                    draftBaseline = p
                    avatarData = nil
                    coverData = nil
                    removeAvatar = false
                    removeCover = false
                    message = ""
                    editing = true
                }
                .buttonStyle(.borderedProminent)
            }
        }
    }

    private func stat(
        _ name: String,
        _ count: Int
    ) -> some View {
        VStack(alignment: .leading) {
            Text(String(count))
                .font(.headline)
                .foregroundColor(.white)

            Text(name)
                .font(.caption2)
                .foregroundColor(YHUTheme.muted)
        }
    }

    private func infoPanel(
        _ p: YHUProfileModel
    ) -> some View {
        panel {
            VStack(
                alignment: .leading,
                spacing: 10
            ) {
                Text("ABOUT ME")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                Text(
                    p.bio.isEmpty
                        ? "No bio added yet."
                        : p.bio
                )
                .foregroundColor(.white)

                if !p.role.isEmpty {
                    Text("Role Track: " + p.role)
                }

                if !p.tags.isEmpty {
                    Text(
                        p.tags.map { "#" + $0 }
                            .joined(separator: "  ")
                    )
                }

                if !p.lookingFor.isEmpty {
                    Text(
                        "Looking For: "
                        + p.lookingFor.joined(separator: ", ")
                    )
                }

                if !p.canOffer.isEmpty {
                    Text(
                        "Can Offer: "
                        + p.canOffer.joined(separator: ", ")
                    )
                }

                if !p.availability.isEmpty {
                    Text(
                        "Availability: " + p.availability
                    )
                }

                if !p.workMode.isEmpty {
                    Text("Work Mode: " + p.workMode)
                }

                if !p.proofFocus.isEmpty {
                    Text("Proof Focus: " + p.proofFocus)
                }

                if p.marketplace {
                    Label(
                        "Marketplace Ready",
                        systemImage: "checkmark.seal"
                    )
                }
            }
            .font(.subheadline)
            .foregroundColor(YHUTheme.muted)
        }
    }

    private func profileSection<Content: View>(featured: Bool = false, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14, content: content)
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(YHUDash.panel, in: RoundedRectangle(cornerRadius: 18))
            .yhuCardLining(cornerRadius: 18, featured: featured, neutral: YHUDash.line)
    }

    private var postComposer: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("CREATE A POST")
                .font(.caption.bold())
                .foregroundColor(YHUTheme.cyan)
            TextEditor(text: $postText)
                .frame(minHeight: 84)
                .accessibilityLabel("Write a post")
                .padding(5)
                .background(
                    Color.white.opacity(0.06)
                )

            Button(
                postBusy
                    ? "Posting..."
                    : "Post to Global Community"
            ) {
                Task {
                    await publish()
                }
            }
            .buttonStyle(YHUGoldPrimaryButtonStyle())
            .disabled(
                postBusy
                || postText.trimmingCharacters(
                    in: .whitespacesAndNewlines
                ).isEmpty
            )
        }
    }

    private func postsPanel(
        _ p: YHUProfileModel
    ) -> some View {
        panel {
            VStack(
                alignment: .leading,
                spacing: 12
            ) {
                Text("RECENT POSTS")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                if p.posts.isEmpty {
                    Text("You have not shared any posts yet.")
                        .foregroundColor(YHUTheme.muted)
                } else {
                    ForEach(
                        Array(p.posts.enumerated()),
                        id: \.offset
                    ) { entry in
                        let post = entry.element
                        let date = YHUProfileFields.string(
                            post, [:], ["created_at", "createdAt"]
                        )
                        let likes = YHUProfileFields.count(
                            post, [:], ["like_count", "likeCount"]
                        )
                        let comments = YHUProfileFields.count(
                            post, [:], ["comment_count", "commentCount"]
                        )

                        VStack(alignment: .leading, spacing: 10) {
                            HStack {
                                Image(systemName: "person.crop.circle.fill")
                                    .foregroundColor(YHUTheme.cyan)
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(p.name.isEmpty ? "YH Member" : p.name)
                                        .font(.subheadline.bold())
                                        .foregroundColor(.white)
                                    Text(post["share"] as? Bool == true
                                         ? "Shared post" : "Post")
                                        .font(.caption2)
                                        .foregroundColor(YHUTheme.muted)
                                }
                                Spacer(minLength: 8)
                                if !date.isEmpty {
                                    Text(String(date.prefix(10)))
                                        .font(.caption2)
                                        .foregroundColor(YHUTheme.muted)
                                }
                            }

                            Text(YHUProfileFields.string(
                                post, [:], ["body", "text", "content"]
                            ))
                            .font(.subheadline)
                            .foregroundColor(.white)

                            HStack(spacing: 18) {
                                Label("\(max(0, likes)) likes", systemImage: "heart")
                                Label("\(max(0, comments)) comments", systemImage: "bubble.left")
                            }
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        }
                        .padding(12)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color.white.opacity(0.05))
                        .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                }
            }
        }
    }

    private func membershipPanel(_ p: YHUProfileModel) -> some View {
        panel {
            VStack(alignment: .leading, spacing: 11) {
                Text("MEMBERSHIP & PROFILE")
                    .font(.caption.bold())
                    .foregroundColor(YHUTheme.cyan)

                HStack {
                    VStack(alignment: .leading, spacing: 4) {
                        Text("Member Role")
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        Text(p.memberRole)
                            .font(.subheadline.bold())
                            .foregroundColor(.white)
                    }
                    Spacer()
                    VStack(alignment: .trailing, spacing: 4) {
                        Text("Profile Type")
                            .font(.caption)
                            .foregroundColor(YHUTheme.muted)
                        Text("Unified profile")
                            .font(.subheadline.bold())
                            .foregroundColor(.white)
                    }
                }

                if p.marketplace {
                    Label("Marketplace Ready", systemImage: "checkmark.seal.fill")
                        .font(.caption.bold())
                        .foregroundColor(.green)
                }
            }
        }
    }

    private var editSheet: some View {
        NavigationView {
            ScrollView {
                if let binding = Binding($draft) {
                    VStack(
                        alignment: .leading,
                        spacing: 12
                    ) {
                        field(
                            "Display Name",
                            text: binding.name
                        )

                        field(
                            "Username",
                            text: binding.username
                        )

                        field(
                            "Bio",
                            text: binding.bio,
                            multiline: true
                        )

                        field(
                            "Role Track",
                            text: binding.role
                        )

                        photoActions(
                            "Profile Photo",
                            kind: .avatar
                        )

                        photoActions(
                            "Cover Photo",
                            kind: .cover
                        )

                        field(
                            "Search Tags",
                            text: Binding(
                                get: {
                                    binding.wrappedValue.tags
                                        .joined(separator: ", ")
                                },
                                set: {
                                    binding.wrappedValue.tags =
                                        YHUProfileFields.pieces($0)
                                }
                            )
                        )

                        field(
                            "Looking For",
                            text: Binding(
                                get: {
                                    binding.wrappedValue.lookingFor
                                        .joined(separator: ", ")
                                },
                                set: {
                                    binding.wrappedValue.lookingFor =
                                        YHUProfileFields.pieces($0)
                                }
                            )
                        )

                        field(
                            "Can Offer",
                            text: Binding(
                                get: {
                                    binding.wrappedValue.canOffer
                                        .joined(separator: ", ")
                                },
                                set: {
                                    binding.wrappedValue.canOffer =
                                        YHUProfileFields.pieces($0)
                                }
                            )
                        )

                        field(
                            "Availability",
                            text: binding.availability
                        )

                        field(
                            "Work Mode",
                            text: binding.workMode
                        )

                        field(
                            "Proof Focus",
                            text: binding.proofFocus
                        )

                        Toggle(
                            "Marketplace Ready",
                            isOn: binding.marketplace
                        )

                        if !message.isEmpty {
                            Text(message)
                                .foregroundColor(.orange)
                        }

                        if saving {
                            ProgressView("Saving to YHU...")
                                .tint(YHUTheme.cyan)
                        }

                        Button("Save Changes") {
                            Task {
                                await save()
                            }
                        }
                        .buttonStyle(.borderedProminent)
                        .disabled(saving)
                    }
                    .padding(16)
                }
            }
            .background(
                YHUTheme.background.ignoresSafeArea()
            )
            .navigationTitle("Edit Profile")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(
                    placement: .navigationBarTrailing
                ) {
                    Button("Cancel") {
                        if hasProfileDraft {
                            showDiscardProfile = true
                        } else {
                            editing = false
                        }
                    }
                    .disabled(saving)
                }
            }
        }
        .navigationViewStyle(.stack)
        .preferredColorScheme(.dark)
        .tint(YHUTheme.cyan)
        .interactiveDismissDisabled(hasProfileDraft || saving)
        .confirmationDialog("Discard your profile changes?", isPresented: $showDiscardProfile, titleVisibility: .visible) {
            Button("Discard Changes", role: .destructive) { editing = false }
            Button("Keep Editing", role: .cancel) {}
        }
        .sheet(item: $photoTarget) { kind in
            YHUPhotoCropper(kind: kind) { jpeg in
                if kind == .avatar {
                    avatarData = jpeg
                    removeAvatar = false
                } else {
                    coverData = jpeg
                    removeCover = false
                }
            }
        }
    }

    private func clearProfileDraft() {
        draft = nil
        draftBaseline = nil
        avatarData = nil
        coverData = nil
        removeAvatar = false
        removeCover = false
    }

    private func field(
        _ name: String,
        text: Binding<String>,
        multiline: Bool = false
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 6
        ) {
            Text(name)
                .font(.caption)
                .foregroundColor(YHUTheme.muted)

            if multiline {
                TextEditor(text: text)
                    .frame(height: 90)
                    .padding(5)
            } else {
                TextField(name, text: text)
                    .padding(12)
                    .background(
                        Color.white.opacity(0.06)
                    )
                    .textInputAutocapitalization(.never)
            }
        }
    }

    private func photoActions(
        _ title: String,
        kind: YHUPhotoTarget
    ) -> some View {
        VStack(
            alignment: .leading,
            spacing: 7
        ) {
            Text(title)
                .font(.subheadline.bold())

            if let bytes = kind == .avatar
                ? avatarData
                : coverData,
               let image = UIImage(data: bytes) {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFit()
                    .frame(maxHeight: 120)
            }

            HStack {
                Button("Choose & Crop") {
                    photoTarget = kind
                }
                .buttonStyle(.bordered)

                Button("Remove") {
                    if kind == .avatar {
                        removeAvatar = true
                        avatarData = nil
                    } else {
                        removeCover = true
                        coverData = nil
                    }
                }
                .buttonStyle(.bordered)
            }
        }
    }

    @MainActor
    private func reload() async {
        guard !loading else { return }

        loading = true
        errorText = ""

        defer {
            loading = false
        }

        async let academy =
            try? YHUAPI.requestObject(
                "/api/academy/profile"
            )

        async let universe =
            try? YHUAPI.requestObject(
                "/api/universe/profile"
            )

        let (a, b) = await (academy, universe)

        let account = YHUProfileFields.object(
            a?["profile"]
        )

        let member = YHUProfileFields.object(
            b?["profile"] ?? b?["user"]
        )

        guard !account.isEmpty || !member.isEmpty else {
            errorText =
                "Unable to load YHU profile from the shared backend."
            return
        }

        profile = YHUProfileModel(
            academy: account,
            universe: member
        )
    }

    @MainActor
    private func save() async {
        guard let p = draft,
              !saving else { return }

        let name = p.name.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        let username = p.username
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            .trimmingCharacters(
                in: CharacterSet(charactersIn: "@")
            )

        guard !name.isEmpty,
              !username.isEmpty else {
            message =
                "Display name and username are required."
            return
        }

        saving = true
        message = ""

        defer {
            saving = false
        }

        do {
            var json: [String: Any] = [
                "display_name": name,
                "username": username,
                "bio": p.bio,
                "search_tags": p.tags,
                "role_track": p.role,
                "looking_for": p.lookingFor,
                "can_offer": p.canOffer,
                "availability": p.availability,
                "work_mode": p.workMode,
                "proof_focus": p.proofFocus,
                "marketplace_ready": p.marketplace
            ]

            if removeAvatar {
                json["remove_avatar"] = true
            }

            if removeCover {
                json["remove_cover_photo"] = true
            }

            if let bytes = avatarData {
                json["avatar"] =
                    try await YHUAPI.uploadProfileImage(
                        bytes,
                        kind: "avatar"
                    )
            }

            if let bytes = coverData {
                json["cover_photo"] =
                    try await YHUAPI.uploadProfileImage(
                        bytes,
                        kind: "cover"
                    )
            }

            let response =
                try await YHUAPI.requestObject(
                    "/api/academy/profile",
                    method: "PATCH",
                    json: json
                )

            guard !YHUProfileFields.object(
                response["profile"]
            ).isEmpty else {
                throw NSError(
                    domain: "YHU",
                    code: 502,
                    userInfo: [
                        NSLocalizedDescriptionKey:
                            "Profile was not confirmed by backend."
                    ]
                )
            }

            editing = false
            message = "Profile saved."

            await reload()
        } catch {
            message = error.localizedDescription
        }
    }

    @MainActor
    private func publish() async {
        let text = postText.trimmingCharacters(
            in: .whitespacesAndNewlines
        )

        guard !text.isEmpty,
              !postBusy else {
            return
        }

        postBusy = true

        defer {
            postBusy = false
        }

        do {
            try await YHUAPI.postToAcademyCommunity(text)

            postText = ""
            message = "Posted to Global Community."

            await reload()
        } catch {
            message = error.localizedDescription
        }
    }
}
