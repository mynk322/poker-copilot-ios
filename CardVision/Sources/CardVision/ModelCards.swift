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

    private func performDetection(in image: CGImage) throws -> [CardDetection] {
        let request = VNCoreMLRequest(model: model)
        request.imageCropAndScaleOption = .scaleFill
        try VNImageRequestHandler(cgImage: image).perform([request])
        return (request.results as? [VNRecognizedObjectObservation] ?? []).compactMap { result in
            guard let label = result.labels.first, label.confidence >= 0.20,
                  let first = label.identifier.first, let rank = Rank(rawValue: String(first)),
                  let suit = Suit(rawValue: String(label.identifier.dropFirst())) else { return nil }
            let box = result.boundingBox.intersection(CGRect(x: 0, y: 0, width: 1, height: 1))
            guard !box.isEmpty else { return nil }
            return CardDetection(card: Card(rank: rank, suit: suit), confidence: label.confidence,
                                 boundingBox: box,
                                 issue: label.confidence < minimumConfidence ? .lowConfidence : nil)
        }
    }
}
