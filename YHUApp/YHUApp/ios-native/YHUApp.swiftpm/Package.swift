// swift-tools-version: 5.9
import PackageDescription
import AppleProductTypes

let package = Package(
    name: "YHUApp",
    platforms: [.iOS("15.0")],
    products: [
        .iOSApplication(
            name: "YHUApp",
            targets: ["AppModule"],
            bundleIdentifier: "com.younghustlersuniverse.app",
            teamIdentifier: "HZB2869Y4K",
            displayVersion: "3.1.0",
            bundleVersion: "1",
            appIcon: .asset("AppIcon"),
            accentColor: .presetColor(.brown),
            supportedDeviceFamilies: [.phone, .pad],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeLeft,
                .landscapeRight,
                .portraitUpsideDown(
                    .when(deviceFamilies: [.pad])
                )
            ],
            capabilities: [
                .camera(purposeString: "Share video when you turn on the camera in a YHU call."),
                .microphone(purposeString: "Speak when you unmute in a YHU call.")
            ]
        )
    ],
    // YHU_P7_SPM_LINK_20261120
    dependencies: [
        .package(url: "https://github.com/RevenueCat/purchases-ios-spm.git", exact: "5.0.0"),
        .package(url: "https://github.com/jitsi/webrtc.git", exact: "155.0.0")
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            dependencies: [
                .product(name: "RevenueCat", package: "purchases-ios-spm"),
                .product(name: "WebRTC", package: "webrtc")
            ],
            path: ".",
            sources: ["App", "Core", "Features", "Shared"],
            resources: [
                .process("Resources/Assets.xcassets"), .copy("Resources/YHUNativeUiCopy.json"),
                .copy("Resources/Inter-Variable.ttf"), .copy("Resources/LiberationSerif-Bold.ttf"),
                .copy("Resources/Inter-OFL.txt"), .copy("Resources/Liberation-OFL.txt")
            ]
        )
    ]
)
