#if os(iOS)
import CoreImage
import ImageIO
import PhotosUI
import SwiftUI
import UIKit

extension TableScanner {
    @MainActor
    public func scan(image: UIImage) async throws -> ScanResult {
        let orientation = image.imageOrientation.exifOrientation
        if let cgImage = image.cgImage {
            return try await scan(image: cgImage, orientation: orientation)
        }
        guard let ciImage = image.ciImage else { throw ScanError.invalidImage }
        return try await scan(ciImage: ciImage, orientation: orientation)
    }
}

private extension UIImage.Orientation {
    var exifOrientation: CGImagePropertyOrientation {
        switch self {
        case .up: return .up
        case .upMirrored: return .upMirrored
        case .down: return .down
        case .downMirrored: return .downMirrored
        case .left: return .left
        case .leftMirrored: return .leftMirrored
        case .right: return .right
        case .rightMirrored: return .rightMirrored
        @unknown default: return .up
        }
    }
}

/// A system photo picker that scans the selected photo without requesting library-wide access.
public struct TablePhotoPicker<Label: View>: View {
    @State private var item: PhotosPickerItem?
    private let scanner: TableScanner
    private let onResult: @MainActor (Result<ScanResult, Error>) -> Void
    private let label: Label

    public init(
        scanner: TableScanner = TableScanner(),
        onResult: @escaping @MainActor (Result<ScanResult, Error>) -> Void,
        @ViewBuilder label: () -> Label
    ) {
        self.scanner = scanner
        self.onResult = onResult
        self.label = label()
    }

    public var body: some View {
        PhotosPicker(selection: $item, matching: .images) { label }
            .task(id: item) {
                guard let selection = item else { return }
                do {
                    guard let data = try await selection.loadTransferable(type: Data.self) else {
                        throw ScanError.invalidImage
                    }
                    let result = try await scanner.scan(data: data)
                    try Task.checkCancellation()
                    onResult(.success(result))
                } catch {
                    guard !Task.isCancelled else { return }
                    onResult(.failure(error))
                }
                if item == selection { item = nil }
            }
    }
}

/// Present as a full-screen cover when `isAvailable` is true.
public struct TableCameraCapture: UIViewControllerRepresentable {
    public static var isAvailable: Bool { UIImagePickerController.isSourceTypeAvailable(.camera) }

    private let scanner: TableScanner
    private let onCapture: @MainActor (Result<(scan: ScanResult, photo: UIImage), Error>) -> Void
    private let onCancel: @MainActor () -> Void

    public init(
        scanner: TableScanner = TableScanner(),
        onResult: @escaping @MainActor (Result<ScanResult, Error>) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.init(scanner: scanner, onCapture: { onResult($0.map { $0.scan }) }, onCancel: onCancel)
    }

    public init(
        scanner: TableScanner = TableScanner(),
        onCapture: @escaping @MainActor (Result<(scan: ScanResult, photo: UIImage), Error>) -> Void,
        onCancel: @escaping @MainActor () -> Void
    ) {
        self.scanner = scanner
        self.onCapture = onCapture
        self.onCancel = onCancel
    }

    public func makeCoordinator() -> Coordinator { Coordinator(self) }

    public func makeUIViewController(context: Context) -> UIViewController {
        guard Self.isAvailable else { return UIViewController() }
        let picker = UIImagePickerController()
        picker.sourceType = .camera
        picker.delegate = context.coordinator
        return picker
    }

    public func updateUIViewController(_ controller: UIViewController, context: Context) {
        context.coordinator.capture = self
    }

    public static func dismantleUIViewController(_ controller: UIViewController, coordinator: Coordinator) {
        coordinator.scan?.cancel()
    }

    public final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        fileprivate var capture: TableCameraCapture
        fileprivate var scan: Task<Void, Never>?

        fileprivate init(_ capture: TableCameraCapture) { self.capture = capture }

        public func imagePickerController(
            _ picker: UIImagePickerController,
            didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]
        ) {
            guard scan == nil else { return }
            guard let photo = info[.originalImage] as? UIImage else {
                capture.onCapture(.failure(ScanError.invalidImage))
                return
            }
            scan = Task {
                do {
                    let result = try await capture.scanner.scan(image: photo)
                    try Task.checkCancellation()
                    capture.onCapture(.success((result, photo)))
                } catch {
                    guard !Task.isCancelled else { return }
                    capture.onCapture(.failure(error))
                }
            }
        }

        public func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
            scan?.cancel()
            capture.onCancel()
        }
    }
}
#endif
