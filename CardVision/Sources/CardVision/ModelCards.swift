import CoreML
import Vision

final class ModelCards: @unchecked Sendable {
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
            guard let label = result.labels.first, label.confidence >= 0.20,
                  let card = Self.card(for: label.identifier) else { return nil }
            let box = result.boundingBox.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
            guard !box.isEmpty else { return nil }
            return CardDetection(card: card, confidence: label.confidence,
                                 boundingBox: box,
                                 issue: label.confidence < minimumConfidence ? .lowConfidence : nil)
        }
    }
}
