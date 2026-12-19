import SwiftUI
import PhotosUI
import UIKit

struct YHURegistrationView: View {
    @AppStorage("yhuContentLanguage") private var yhuAccountScreenLanguage = "en"

    let onBackToLogin: () -> Void
    let onRegistered: (String) -> Void

    @State private var fullName = ""
    @State private var email = ""
    @State private var username = ""
    @State private var city = ""
    @State private var country = ""
    @State private var referralCode = ""
    @State private var password = ""
    @State private var confirmation = ""
    @State private var showPassword = false

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @FocusState private var focusedField: String?

    @State private var showingPhotoPicker = false
    @State private var pendingCrop = false
    @State private var sourcePhoto: UIImage?
    @State private var croppedPhoto: UIImage?
    @State private var photoDataURL = ""
    @State private var showingCrop = false

    @State private var busy = false
    @State private var errorMessage: String?

    var body: some View {
        YHUAuthCard(registration: true) { width in
            VStack(alignment: .leading, spacing: 16) {
                registrationHeader
                registrationIdentityFields(width: width)
                    .disabled(busy)
                photoSelector
                    .disabled(busy)
                registrationCredentialFields
                    .disabled(busy)
                registrationActions
            }
            .overlay(alignment: .topLeading) {
                Button(action: onBackToLogin) {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 16, weight: .semibold))
                        .foregroundColor(YHUTheme.text)
                        .frame(width: 44, height: 44)
                        .background(YHUTheme.background.opacity(0.75))
                        .clipShape(Circle())
                        .overlay(Circle().stroke(YHUTheme.accent.opacity(0.28)))
                }
                .buttonStyle(YHUPressButtonStyle())
                .disabled(busy)
                .accessibilityLabel(Text(verbatim: YHUNativeCopy.text("ui.static.back to login", language: yhuAccountScreenLanguage, fallback: "Back to Login")))
            }
        }
        .sheet(isPresented: $showingPhotoPicker, onDismiss: {
            if pendingCrop {
                pendingCrop = false
                showingCrop = true
            }
        }) {
            YHUSystemPhotoPicker(
                onSelect: { selected in
                    sourcePhoto = selected
                    pendingCrop = true
                    showingPhotoPicker = false
                },
                onCancel: {
                    showingPhotoPicker = false
                }
            )
        }
        .sheet(isPresented: $showingCrop) {
            if let sourcePhoto {
                YHUPhotoCropView(
                    image: sourcePhoto,
                    onCancel: {
                        showingCrop = false
                    },
                    onApply: { image, dataURL in
                        croppedPhoto = image
                        photoDataURL = dataURL
                        showingCrop = false
                    }
                )
            }
        }
    }

    private var registrationHeader: some View {
        VStack(alignment: .leading, spacing: 16) {
                    Image("YHULogo", bundle: YHUAssets.bundle)
                        .resizable()
                        .scaledToFit()
                        .frame(width: 76, height: 76)
                        .frame(maxWidth: .infinity)

                    Text("YOUNG HUSTLERS UNIVERSE")
                        .font(
                            .system(
                                size: 22,
                                weight: .heavy
                            )
                        )
                        .foregroundColor(YHUTheme.text)
                        .multilineTextAlignment(.center)
                        .frame(maxWidth: .infinity)

                    Text(
                        YHUNativeCopy.text("ui.static.create your passport to access all divisions.", language: yhuAccountScreenLanguage, fallback: "Create your passport to access all divisions.")
                    )
                    .font(.system(size: 13))
                    .foregroundColor(YHUTheme.muted)
                    .multilineTextAlignment(.center)
                    .frame(maxWidth: .infinity)
                    .padding(.bottom, 9)

                    if let errorMessage {
                        Text(errorMessage)
                            .font(YHUFont.text(.footnote))
                            .foregroundColor(YHUTheme.error)
                            .accessibilityIdentifier(
                                "yhuRegistrationError"
                            )
                    }
        }
    }

    private func registrationIdentityFields(width: CGFloat) -> some View {
                    LazyVGrid(
                        columns: width >= 520 && !dynamicTypeSize.isAccessibilitySize
                            ? [
                                GridItem(.flexible(), spacing: 14),
                                GridItem(.flexible(), spacing: 14)
                              ]
                            : [GridItem(.flexible())],
                        spacing: 14
                    ) {
                    formField(
                        "Full Name",
                        icon: "person"
                    ) {
                        TextField(
                            YHUNativeCopy.text("ui.static.e.g. john doe", language: yhuAccountScreenLanguage, fallback: "e.g. John Doe"),
                            text: $fullName
                        )
                        .textContentType(.name)
                        .accessibilityIdentifier(
                            "yhuRegisterFullName"
                        )
                    }

                    formField(
                        "Email Address",
                        icon: "envelope"
                    ) {
                        TextField(
                            "you@example.com",
                            text: $email
                        )
                        .keyboardType(.emailAddress)
                        .textContentType(.emailAddress)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier(
                            "yhuRegisterEmail"
                        )
                    }

                    formField(
                        "Username",
                        icon: "at"
                    ) {
                        TextField(
                            YHUNativeCopy.text("ui.static.choose a username", language: yhuAccountScreenLanguage, fallback: "Choose a username"),
                            text: $username
                        )
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier(
                            "yhuRegisterUsername"
                        )
                    }

                    formField(
                        "City",
                        icon: "mappin"
                    ) {
                        TextField(
                            YHUNativeCopy.text("ui.static.your city", language: yhuAccountScreenLanguage, fallback: "Your city"),
                            text: $city
                        )
                        .textContentType(.addressCity)
                        .accessibilityIdentifier(
                            "yhuRegisterCity"
                        )
                    }

                    formField(
                        "Country",
                        icon: "globe"
                    ) {
                        TextField(
                            YHUNativeCopy.text("ui.static.your country", language: yhuAccountScreenLanguage, fallback: "Your country"),
                            text: $country
                        )
                        .textContentType(.countryName)
                        .accessibilityIdentifier(
                            "yhuRegisterCountry"
                        )
                    }

                    }
    }

    private var registrationCredentialFields: some View {
        VStack(alignment: .leading, spacing: 16) {
                    formField(
                        "Referral Code (optional)",
                        icon: "link"
                    ) {
                        TextField(
                            YHUNativeCopy.text("ui.static.referral code", language: yhuAccountScreenLanguage, fallback: "Referral code"),
                            text: $referralCode
                        )
                        .textInputAutocapitalization(.characters)
                        .autocorrectionDisabled()
                        .accessibilityIdentifier(
                            "yhuRegisterReferral"
                        )
                    }

                    formField(
                        "Create Password",
                        icon: "lock"
                    ) {
                        passwordField(
                            $password,
                            placeholder: "At least 8 characters"
                        )
                    }

                    formField(
                        "Confirm Password",
                        icon: "lock.shield"
                    ) {
                        passwordField(
                            $confirmation,
                            placeholder: "Confirm your password"
                        )
                    }

                    Button {
                        showPassword.toggle()
                    } label: {
                        Label(
                            showPassword
                                ? "Hide passwords"
                                : "Show passwords",
                            systemImage: showPassword
                                ? "eye.slash"
                                : "eye"
                        )
                        .font(.system(size: 13))
                        .foregroundColor(YHUTheme.accent)
                    }
                    .accessibilityIdentifier(
                        "yhuRegisterPasswordVisibility"
                    )
        }
    }

    private var registrationActions: some View {
        VStack(spacing: 16) {
                    YHUPrimaryButton(
                        title: busy
                            ? "Creating your passport..."
                            : "Create Account →"
                    ) {
                        Task {
                            await submitRegistration()
                        }
                    }
                    .disabled(busy)
                    .accessibilityIdentifier(
                        "yhuRegisterSubmit"
                    )
                    .padding(.top, 10)

                    Button(
                        YHUNativeCopy.text("ui.static.already a member? sign in", language: yhuAccountScreenLanguage, fallback: "Already a member? Sign In"),
                        action: onBackToLogin
                    )
                    .font(
                        .system(
                            size: 13,
                            weight: .semibold
                        )
                    )
                    .foregroundColor(YHUTheme.accent)
                    .disabled(busy)
                    .frame(maxWidth: .infinity)
        }
    }

    private var photoSelector: some View {
        VStack(alignment: .leading, spacing: 9) {
            Text(YHUNativeCopy.text("ui.static.profile photo (required)", language: yhuAccountScreenLanguage, fallback: "Profile Photo (required)"))
                .font(
                    .system(
                        size: 13,
                        weight: .semibold
                    )
                )
                .foregroundColor(YHUTheme.text)

            HStack(spacing: 14) {
                if let croppedPhoto {
                    Image(uiImage: croppedPhoto)
                        .resizable()
                        .scaledToFill()
                        .frame(width: 64, height: 64)
                        .clipShape(Circle())
                        .accessibilityLabel(
                            Text(verbatim: YHUNativeCopy.text("ui.static.cropped profile photo", language: yhuAccountScreenLanguage, fallback: "Cropped profile photo"))
                        )
                } else {
                    Image(
                        systemName:
                            "person.crop.circle.badge.plus"
                    )
                    .font(.system(size: 42))
                    .foregroundColor(YHUTheme.muted)
                }

                VStack(
                    alignment: .leading,
                    spacing: 9
                ) {
                    Button {
                        showingPhotoPicker = true
                    } label: {
                        Label(
                            croppedPhoto == nil
                                ? "Choose & Crop Photo"
                                : "Change Photo",
                            systemImage: "photo.on.rectangle"
                        )
                        .foregroundColor(YHUTheme.accent)
                        .font(.system(size: 14, weight: .semibold))
                    }

                    if croppedPhoto != nil {
                        Button(YHUNativeCopy.text("ui.static.adjust crop", language: yhuAccountScreenLanguage, fallback: "Adjust crop")) {
                            showingCrop = true
                        }
                        .font(.system(size: 13))
                        .foregroundColor(YHUTheme.accent)
                    }
                }
            }

            Text(
                YHUNativeCopy.text("ui.static.required. select a photo, drag and zoom, then confirm the square crop.", language: yhuAccountScreenLanguage, fallback: "Required. Select a photo, drag and zoom, then confirm the square crop.")
            )
            .font(.system(size: 12))
            .foregroundColor(YHUTheme.muted)
        }
        .padding(14)
        .frame(
            maxWidth: .infinity,
            alignment: .leading
        )
        .background(
            YHUTheme.background.opacity(0.65)
        )
        .clipShape(
            RoundedRectangle(cornerRadius: 14)
        )
    }

    private func formField<Content: View>(
        _ title: String,
        icon: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(title)
                .font(
                    .system(
                        size: 13,
                        weight: .semibold
                    )
                )
                .foregroundColor(YHUTheme.text)

            HStack(spacing: 12) {
                Image(systemName: icon)
                    .foregroundColor(YHUTheme.muted)
                    .frame(width: 20)

                content()
                    .focused($focusedField, equals: title)
                    .font(.system(size: 15))
                    .foregroundColor(YHUTheme.text)
                    .tint(YHUTheme.accent)
            }
            .padding(14)
            .frame(minHeight: 54)
            .modifier(YHUInputSurface(focused: focusedField == title))
        }
    }

    private func passwordField(
        _ value: Binding<String>,
        placeholder: String
    ) -> some View {
        Group {
            if showPassword {
                TextField(
                    placeholder,
                    text: value
                )
            } else {
                SecureField(
                    placeholder,
                    text: value
                )
                .textContentType(.newPassword)
            }
        }
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
    }

    @MainActor
    private func submitRegistration() async {
        guard !busy else { return }

        let cleanName = fullName
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        let cleanEmail = email
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )
            .lowercased()

        let cleanUsername = username
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        let cleanCity = city
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        let cleanCountry = country
            .trimmingCharacters(
                in: .whitespacesAndNewlines
            )

        guard !cleanName.isEmpty,
              !cleanUsername.isEmpty,
              !cleanCity.isEmpty,
              !cleanCountry.isEmpty,
              cleanEmail.range(
                of: #"^[^\s@]+@[^\s@]+\.[^\s@]+$"#,
                options: .regularExpression
              ) != nil
        else {
            errorMessage =
                "Complete your name, valid email, username, city and country."
            return
        }

        guard photoDataURL.hasPrefix(
            "data:image/jpeg;base64,"
        ) else {
            errorMessage =
                "Choose and confirm a cropped profile photo first."
            return
        }

        guard (8...128).contains(password.utf16.count)
        else {
            errorMessage =
                "Password must be between 8 and 128 characters."
            return
        }

        guard password == confirmation else {
            errorMessage = "Passwords do not match."
            return
        }

        busy = true
        errorMessage = nil
        defer { busy = false }

        do {
            let reply = try await YHUAPI.request(
                "/api/register",
                method: "POST",
                json: [
                    "fullName": cleanName,
                    "email": cleanEmail,
                    "username": cleanUsername,
                    "city": cleanCity,
                    "country": cleanCountry,
                    "password": password,
                    "profilePhotoDataUrl": photoDataURL,
                    "referralCode": referralCode
                        .trimmingCharacters(
                            in: .whitespacesAndNewlines
                        )
                ]
            )

            guard reply.verificationRequired == true
            else {
                errorMessage =
                    "YHU did not confirm email verification. Please retry."
                return
            }

            password = ""
            confirmation = ""

            onRegistered(reply.email ?? cleanEmail)

        } catch {
            errorMessage = error.localizedDescription
        }
    }
}


private struct YHUSystemPhotoPicker: UIViewControllerRepresentable {
    let onSelect: (UIImage) -> Void
    let onCancel: () -> Void

    func makeUIViewController(
        context: Context
    ) -> PHPickerViewController {
        var configuration = PHPickerConfiguration()
        configuration.filter = .images
        configuration.selectionLimit = 1

        let picker = PHPickerViewController(
            configuration: configuration
        )
        picker.delegate = context.coordinator
        return picker
    }

    func updateUIViewController(
        _ picker: PHPickerViewController,
        context: Context
    ) {}

    func makeCoordinator() -> Coordinator {
        Coordinator(
            onSelect: onSelect,
            onCancel: onCancel
        )
    }

    final class Coordinator: NSObject, PHPickerViewControllerDelegate {
        let onSelect: (UIImage) -> Void
        let onCancel: () -> Void

        init(
            onSelect: @escaping (UIImage) -> Void,
            onCancel: @escaping () -> Void
        ) {
            self.onSelect = onSelect
            self.onCancel = onCancel
        }

        func picker(
            _ picker: PHPickerViewController,
            didFinishPicking results: [PHPickerResult]
        ) {
            guard let provider = results.first?.itemProvider,
                  provider.canLoadObject(ofClass: UIImage.self)
            else {
                onCancel()
                return
            }

            provider.loadObject(ofClass: UIImage.self) {
                object, _ in
                DispatchQueue.main.async {
                    if let image = object as? UIImage {
                        self.onSelect(image)
                    } else {
                        self.onCancel()
                    }
                }
            }
        }
    }
}
