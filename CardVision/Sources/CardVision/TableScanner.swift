import CoreImage
import CoreImage.CIFilterBuiltins
import ImageIO
import Vision

public struct TableScanner: Sendable {
    private enum Detector: Sendable {
        case bundled
        case custom(ModelCards)
        case rectangles
    }

    private let detector: Detector

    public init() { detector = .bundled }

    @_spi(Benchmarking)
    public static var visionOnly: Self { Self(detector: .rectangles) }

    private init(detector: Detector) { self.detector = detector }

    @_spi(Benchmarking)
    public init(modelURL: URL, minimumConfidence: Float) throws {
        detector = .custom(try ModelCards(url: modelURL, minimumConfidence: minimumConfidence))
    }

    public func scan(
        image: CGImage, orientation: CGImagePropertyOrientation = .up
    ) async throws -> ScanResult {
        try await scan(ciImage: CIImage(cgImage: image), orientation: orientation)
    }

    func scan(ciImage: CIImage, orientation: CGImagePropertyOrientation) async throws -> ScanResult {
        try await Self.background {
            let context = CIContext(options: [.cacheIntermediates: false])
            let prepared = try Self.prepare(ciImage, orientation: orientation, context: context)
            return try analyze(prepared, context: context)
        }
    }

    public func scan(data: Data) async throws -> ScanResult {
        try await Self.background {
            guard let source = CGImageSourceCreateWithData(data as CFData, nil),
                  let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
                    kCGImageSourceCreateThumbnailFromImageAlways: true,
                    kCGImageSourceCreateThumbnailWithTransform: true,
                    kCGImageSourceThumbnailMaxPixelSize: Self.maximumImageSize
                  ] as CFDictionary) else {
                throw ScanError.invalidImage
            }
            return try analyze(image, context: CIContext(options: [.cacheIntermediates: false]))
        }
    }

    private static let maximumImageSize = 1600

    static func prepare(
        _ image: CIImage, orientation: CGImagePropertyOrientation, context: CIContext
    ) throws -> CGImage {
        guard !image.extent.isEmpty, !image.extent.isInfinite else { throw ScanError.invalidImage }
        let upright = image.oriented(orientation)
        let extent = upright.extent
        let limit = CGFloat(maximumImageSize)
        let ratio = min(1, limit / max(extent.width, extent.height))
        let resized = upright.transformed(by: CGAffineTransform(translationX: -extent.minX, y: -extent.minY))
            .transformed(by: CGAffineTransform(scaleX: ratio, y: ratio))
        let bounds = CGRect(x: 0, y: 0, width: min(limit, ceil(extent.width * ratio)),
                            height: min(limit, ceil(extent.height * ratio)))
        guard let rendered = context.createCGImage(resized, from: bounds) else {
            throw ScanError.imagePreparationFailed
        }
        return rendered
    }

    private static func background(
        _ operation: @escaping @Sendable () throws -> ScanResult
    ) async throws -> ScanResult {
        let worker = Task.detached(priority: .userInitiated) {
            try Task.checkCancellation()
            return try operation()
        }
        return try await withTaskCancellationHandler {
            let result = try await worker.value
            try Task.checkCancellation()
            return result
        } onCancel: {
            worker.cancel()
        }
    }

    private func analyze(_ image: CGImage, context: CIContext) throws -> ScanResult {
        let model: ModelCards?
        switch detector {
        case .bundled: model = ModelCards.bundled
        case .custom(let custom): model = custom
        case .rectangles: model = nil
        }
        if let model {
            let cards = try model.detect(in: image)
            try Task.checkCancellation()
            return TableLayout.summarize(cards, people: PlayerCounter.estimate(in: image))
        }
        return try Self.analyzeRectangles(image, context: context)
    }

    private static func analyzeRectangles(_ image: CGImage, context: CIContext) throws -> ScanResult {
        let rectangles = VNDetectRectanglesRequest()
        rectangles.maximumObservations = 16
        rectangles.minimumSize = 0.035
        rectangles.minimumAspectRatio = 0.42
        rectangles.maximumAspectRatio = 0.88
        rectangles.minimumConfidence = 0.62
        rectangles.quadratureTolerance = 32
        try VNImageRequestHandler(cgImage: image).perform([rectangles])
        let upright = CIImage(cgImage: image)
        var detections: [CardDetection] = []
        let candidates = (rectangles.results ?? []).filter { area($0.boundingBox) < 0.55 }
        for rectangle in candidates.sorted(by: { $0.confidence > $1.confidence }) {
            try Task.checkCancellation()
            let box = rectangle.boundingBox
            guard !candidates.contains(where: { other in
                let container = other.boundingBox
                return area(container) > area(box) * 2 &&
                    area(box.intersection(container)) > area(box) * 0.88
            }),
                  !detections.contains(where: { overlap($0.boundingBox, box) > 0.6 }),
                  let cardImage = rectify(rectangle, in: upright) else { continue }
            let first = try CardIndex.read(cardImage, context: context)
            let second = try CardIndex.read(cardImage.oriented(.down), context: context)
            if let first, let second, first.card != second.card,
               min(first.confidence, second.confidence) >= CardIndex.minimumConfidence {
                detections.append(CardDetection(card: nil, confidence: max(first.confidence, second.confidence),
                                                boundingBox: box, issue: .conflictingCorners))
            } else if let best = [first, second].compactMap({ $0 }).max(by: { $0.confidence < $1.confidence }) {
                let agreement = first?.card == best.card && second?.card == best.card
                let corroborated = agreement && min(first?.confidence ?? 0, second?.confidence ?? 0) >= 0.595
                let confidence = corroborated ? max(best.confidence, CardIndex.minimumConfidence) : best.confidence
                detections.append(CardDetection(card: best.card, confidence: confidence,
                                                boundingBox: box, issue: confidence >= CardIndex.minimumConfidence
                                                    ? nil : .lowConfidence))
            } else {
                detections.append(CardDetection(card: nil, confidence: 0,
                                                boundingBox: box, issue: .unreadableIndex))
            }
        }
        try Task.checkCancellation()
        return TableLayout.summarize(detections, people: PlayerCounter.estimate(in: image))
    }

    private static func overlap(_ lhs: CGRect, _ rhs: CGRect) -> CGFloat {
        let intersection = area(lhs.intersection(rhs))
        return intersection / (area(lhs) + area(rhs) - intersection)
    }

    private static func area(_ box: CGRect) -> CGFloat {
        box.isNull ? 0 : box.width * box.height
    }

    private static func rectify(_ rectangle: VNRectangleObservation, in image: CIImage) -> CIImage? {
        func point(_ normalized: CGPoint) -> CGPoint {
            CGPoint(x: normalized.x * image.extent.width, y: normalized.y * image.extent.height)
        }
        let filter = CIFilter.perspectiveCorrection()
        filter.inputImage = image
        filter.topLeft = point(rectangle.topLeft)
        filter.topRight = point(rectangle.topRight)
        filter.bottomLeft = point(rectangle.bottomLeft)
        filter.bottomRight = point(rectangle.bottomRight)
        guard let flattened = filter.outputImage, !flattened.extent.isEmpty else { return nil }
        let portrait = flattened.extent.width > flattened.extent.height ? flattened.oriented(.right) : flattened
        return portrait.transformed(by: CGAffineTransform(
            translationX: -portrait.extent.minX, y: -portrait.extent.minY))
    }
}
