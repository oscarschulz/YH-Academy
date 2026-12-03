import SwiftUI
import UIKit

struct YHUPhotoCropView: View {
    let image: UIImage
    let onCancel: () -> Void
    let onApply: (UIImage, String) -> Void

    @State private var zoom: Double = 1
    @State private var savedPan: CGSize = .zero
    @GestureState private var dragging: CGSize = .zero
    @State private var errorMessage: String?

    @State private var cropSize: CGFloat = 288

    var body: some View {
        ZStack {
            YHUBackground()

            GeometryReader { viewport in
            ScrollView {
                VStack(spacing: 20) {
                    Text("Crop Profile Photo")
                        .font(.system(size: 22, weight: .bold))
                        .foregroundColor(.white)

                    Text("Drag the image and adjust zoom.")
                        .font(.subheadline)
                        .foregroundColor(YHUTheme.muted)

                    Image(uiImage: image)
                        .resizable()
                        .scaledToFill()
                        .frame(width: cropSize, height: cropSize)
                        .scaleEffect(CGFloat(zoom))
                        .offset(visiblePan)
                        .frame(width: cropSize, height: cropSize)
                        .clipped()
                        .overlay {
                            Circle()
                                .stroke(
                                    .white.opacity(0.9),
                                    lineWidth: 2
                                )
                                .padding(12)
                                .allowsHitTesting(false)
                        }
                        .clipShape(
                            RoundedRectangle(cornerRadius: 18)
                        )
                        .gesture(
                            DragGesture()
                                .updating($dragging) {
                                    value, state, _ in
                                    state = value.translation
                                }
                                .onEnded { value in
                                    savedPan = limitedPan(
                                        CGSize(
                                            width: savedPan.width
                                                + value.translation.width,
                                            height: savedPan.height
                                                + value.translation.height
                                        )
                                    )
                                }
                        )
                        .accessibilityLabel(
                            "Profile photo crop preview"
                        )

                    HStack(spacing: 14) {
                        Text("Zoom")
                            .foregroundColor(YHUTheme.muted)

                        Slider(
                            value: $zoom,
                            in: 1...4,
                            step: 0.01
                        )
                        .tint(YHUTheme.cyan)
                        .onChange(of: zoom) { _ in
                            savedPan = limitedPan(savedPan)
                        }
                    }

                    if let errorMessage {
                        Text(errorMessage)
                            .font(.footnote)
                            .foregroundColor(.red)
                    }

                    HStack(spacing: 14) {
                        Button(
                            "Cancel",
                            action: onCancel
                        )
                        .font(
                            .system(
                                size: 15,
                                weight: .semibold
                            )
                        )
                        .foregroundColor(.white)
                        .frame(
                            maxWidth: .infinity,
                            minHeight: 54
                        )
                        .overlay {
                            RoundedRectangle(
                                cornerRadius: 14
                            )
                            .stroke(
                                YHUTheme.cyan.opacity(0.45)
                            )
                        }

                        YHUPrimaryButton(
                            title: "Use Cropped Photo"
                        ) {
                            let cropped = renderCrop()

                            guard let jpeg = cropped.jpegData(
                                compressionQuality: 0.82
                            ) else {
                                errorMessage =
                                    "Could not process this photo."
                                return
                            }

                            let encoded = jpeg.base64EncodedString()

                            guard (200...1_200_000)
                                .contains(encoded.count)
                            else {
                                errorMessage =
                                    "Photo is too large. Choose a different image."
                                return
                            }

                            onApply(
                                cropped,
                                "data:image/jpeg;base64," + encoded
                            )
                        }
                    }
                }
                .padding(24)
                .frame(maxWidth: 480)
                .frame(maxWidth: .infinity)
            }
            .onAppear { resizeCrop(to: viewport.size) }
            .onChange(of: viewport.size) { size in resizeCrop(to: size) }
            }
        }
        .preferredColorScheme(.dark)
    }

    private func resizeCrop(to size: CGSize) {
        cropSize = min(288, max(120, size.width - 48))
        savedPan = limitedPan(savedPan)
    }

    private var visiblePan: CGSize {
        limitedPan(
            CGSize(
                width: savedPan.width + dragging.width,
                height: savedPan.height + dragging.height
            )
        )
    }

    private func limitedPan(
        _ proposed: CGSize
    ) -> CGSize {
        let imageWidth = max(image.size.width, 1)
        let imageHeight = max(image.size.height, 1)

        let displayScale = max(
            cropSize / imageWidth,
            cropSize / imageHeight
        ) * CGFloat(zoom)

        let maxX = max(
            0,
            (imageWidth * displayScale - cropSize) / 2
        )

        let maxY = max(
            0,
            (imageHeight * displayScale - cropSize) / 2
        )

        return CGSize(
            width: min(
                max(proposed.width, -maxX),
                maxX
            ),
            height: min(
                max(proposed.height, -maxY),
                maxY
            )
        )
    }

    private func renderCrop() -> UIImage {
        let imageWidth = max(image.size.width, 1)
        let imageHeight = max(image.size.height, 1)

        let displayScale = max(
            cropSize / imageWidth,
            cropSize / imageHeight
        ) * CGFloat(zoom)

        let sourceSide = cropSize / displayScale
        let pan = visiblePan

        let originX = min(
            max(
                0,
                imageWidth / 2
                    - sourceSide / 2
                    - pan.width / displayScale
            ),
            max(0, imageWidth - sourceSide)
        )

        let originY = min(
            max(
                0,
                imageHeight / 2
                    - sourceSide / 2
                    - pan.height / displayScale
            ),
            max(0, imageHeight - sourceSide)
        )

        let outputSide: CGFloat = 320
        let ratio = outputSide / sourceSide

        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        format.opaque = true

        return UIGraphicsImageRenderer(
            size: CGSize(
                width: outputSide,
                height: outputSide
            ),
            format: format
        ).image { _ in
            image.draw(
                in: CGRect(
                    x: -originX * ratio,
                    y: -originY * ratio,
                    width: imageWidth * ratio,
                    height: imageHeight * ratio
                )
            )
        }
    }
}
