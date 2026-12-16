import CoreML
import Vision

final class ModelCards: @unchecked Sendable {
    static let bundled: ModelCards? = {
        let url = Bundle.module.url(forResource: "CardDetector", withExtension: "mlmodelc")
            ?? Bundle.module.url(forResource: "CardDetector", withExtension: "mlpackage")
        guard let url else { return nil }
        return try? ModelCards(url: url, minimumConfidence: 0.72)
    }()

    private let model: VNCoreMLModel
    private let minimumConfidence: Float
    private let lock = NSLock()

    init(url: URL, minimumConfidence: Float) throws {
        let compiled = url.pathExtension == "mlmodelc" ? url : try MLModel.compileModel(at: url)
        model = try VNCoreMLModel(for: MLModel(contentsOf: compiled))
        self.minimumConfidence = minimumConfidence
    }

    func detect(in image: CGImage) throws -> [CardDetection] {
        try lock.withLock { try performDetection(in: image) }
    }

    static func card(for label: String) -> Card? {
        let value = label.uppercased()
        guard let last = value.last, let suit = Suit(rawValue: last.lowercased()),
              let rank = CardIndex.rank(from: String(value.dropLast())) else { return nil }
        return Card(rank: rank, suit: suit)
    }

    private func performDetection(in image: CGImage) throws -> [CardDetection] {
        let request = VNCoreMLRequest(model: model)
        request.imageCropAndScaleOption = .scaleFill
        try VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results as? [VNRecognizedObjectObservation] ?? []).compactMap { result in
            guard let label = result.labels.first else { return nil }
            return Self.detection(label: label.identifier, confidence: label.confidence,
                                  boundingBox: result.boundingBox, minimumConfidence: minimumConfidence)
        }
    }

    static func detection(
        label: String, confidence: Float, boundingBox: CGRect, minimumConfidence: Float
    ) -> CardDetection? {
        guard let card = card(for: label) else { return nil }
        let box = boundingBox.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
        guard !box.isEmpty else { return nil }
        return CardDetection(card: card, confidence: confidence, boundingBox: box,
                             issue: confidence < minimumConfidence ? .lowConfidence : nil)
    }
}
