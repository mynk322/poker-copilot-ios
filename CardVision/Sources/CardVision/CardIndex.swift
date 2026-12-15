import CoreImage
import Vision

enum CardIndex {
    struct Reading {
        let card: Card
        let confidence: Float
    }

    struct OCRText {
        let text: String
        let confidence: Float
        let bounds: CGRect
    }

    static let minimumConfidence: Float = 0.62

    static func rank(from text: String) -> Rank? {
        let value = text.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
        return Rank(rawValue: value == "10" ? "T" : value)
    }

    static func read(
        _ card: CIImage, context: CIContext, recognize: (CGImage) throws -> [OCRText] = recognizeRank
    ) throws -> Reading? {
        let size = card.extent.size
        guard size.width >= 22, size.height >= 30 else { return nil }
        let scaled = card.transformed(by: CGAffineTransform(scaleX: 320 / size.width, y: 440 / size.height))
        let rankArea = CGRect(x: 3, y: 348, width: 94, height: 89)
        guard let rankImage = context.createCGImage(scaled, from: rankArea) else { return nil }
        let candidates = try recognize(rankImage).sorted { $0.bounds.midY > $1.bounds.midY }.compactMap {
            text in rank(from: text.text).map { (rank: $0, text: text) }
        }
        for (rank, text) in candidates {
            let centerX = rankArea.minX + text.bounds.midX * rankArea.width
            let rankBottom = rankArea.minY + text.bounds.minY * rankArea.height
            if let reading = readSuit(scaled, context: context, rank: rank, confidence: text.confidence,
                                      centerX: centerX, rankBottom: rankBottom) {
                if text.confidence < minimumConfidence,
                   let glyph = IndexGlyph.read(rankImage), glyph.bounds.height >= 21,
                   let matchedRank = glyph.matchRank(), matchedRank.rank == rank,
                   let corroborated = readSuit(scaled, context: context, rank: rank,
                                               confidence: matchedRank.confidence,
                                               centerX: rankArea.minX + glyph.bounds.midX,
                                               rankBottom: rankArea.minY + glyph.bounds.minY),
                   corroborated.card == reading.card,
                   corroborated.confidence > reading.confidence {
                    return corroborated
                }
                return reading
            }
        }
        guard candidates.isEmpty, let glyph = IndexGlyph.read(rankImage),
              glyph.bounds.height >= 21, let rank = glyph.matchRank() else { return nil }
        return readSuit(scaled, context: context, rank: rank.rank, confidence: rank.confidence,
                        centerX: rankArea.minX + glyph.bounds.midX,
                        rankBottom: rankArea.minY + glyph.bounds.minY)
    }

    private static func recognizeRank(_ rankImage: CGImage) throws -> [OCRText] {
        let request = VNRecognizeTextRequest()
        request.recognitionLevel = .accurate
        request.usesLanguageCorrection = false
        request.recognitionLanguages = ["en-US"]
        request.customWords = Rank.allCases.map(\.rawValue) + ["10"]
        try VNImageRequestHandler(cgImage: rankImage).perform([request])
        return (request.results ?? []).compactMap { result in
            result.topCandidates(1).first.map {
                OCRText(text: $0.string, confidence: $0.confidence, bounds: result.boundingBox)
            }
        }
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
