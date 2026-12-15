import CoreImage
import Vision

enum CardIndex {
    struct Reading {
        let card: Card
        let confidence: Float
    }

    static let minimumConfidence: Float = 0.62

    static func rank(from text: String) -> Rank? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return Rank(rawValue: value == "10" ? "T" : value)
    }

    static func read(_ card: CIImage, context: CIContext) throws -> Reading? {
        let size = card.extent.size
        guard size.width >= 22, size.height >= 30 else { return nil }
        let scaled = card.transformed(by: CGAffineTransform(scaleX: 320 / size.width, y: 440 / size.height))
        let rankArea = CGRect(x: 3, y: 348, width: 94, height: 89)
        guard let rankImage = context.createCGImage(scaled, from: rankArea) else { return nil }
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        request.customWords = Rank.allCases.map(\.rawValue) + ["10"]
        try VNImageRequestHandler(cgImage: rankImage).perform([request])
        let candidates = (request.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY }
        for result in candidates {
            guard let text = result.topCandidates(1).first, let rank = rank(from: text.string) else { continue }
            let centerX = rankArea.minX + result.boundingBox.midX * rankArea.width
            let rankBottom = rankArea.minY + result.boundingBox.minY * rankArea.height
            if let reading = readSuit(scaled, context: context, rank: rank, confidence: text.confidence,
                                      centerX: centerX, rankBottom: rankBottom) {
                return reading
            }
        }
        guard candidates.isEmpty, let glyph = IndexGlyph.read(rankImage),
              glyph.bounds.height >= 21, let rank = glyph.matchRank() else { return nil }
        return readSuit(scaled, context: context, rank: rank.rank, confidence: rank.confidence,
                        centerX: rankArea.minX + glyph.bounds.midX,
                        rankBottom: rankArea.minY + glyph.bounds.minY)
    }

    private static func readSuit(
        _ card: CIImage, context: CIContext, rank: Rank, confidence: Float,
        centerX: CGFloat, rankBottom: CGFloat
    ) -> Reading? {
        let suitArea = CGRect(x: max(2, centerX - 23), y: rankBottom - 54, width: 46, height: 56).integral
        guard let suitImage = context.createCGImage(card, from: suitArea),
              let suit = IndexGlyph.read(suitImage)?.matchSuit() else { return nil }
        return Reading(card: Card(rank: rank, suit: suit.suit), confidence: min(confidence, suit.confidence))
    }
}
