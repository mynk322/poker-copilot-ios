import CoreGraphics
import CoreImage
import CoreText
import Foundation
import ImageIO
import XCTest
@_spi(Benchmarking) @testable import CardVision

final class CardVisionTests: XCTestCase {
    func testRankParsingRejectsUnsupportedOrAmbiguousText() {
        XCTAssertEqual(CardIndex.rank(from: " 10\n"), .ten)
        XCTAssertEqual(CardIndex.rank(from: "a"), .ace)
        XCTAssertNil(CardIndex.rank(from: "1"))
        XCTAssertNil(CardIndex.rank(from: "QO"))
        XCTAssertNil(CardIndex.rank(from: "8♣"))
    }

    func testUnsupportedOCRTextFallsBackToTheCornerGlyph() throws {
        let table = try tableImage([("K", .hearts, CGPoint(x: 389, y: 95))])
        let photo = CIImage(cgImage: table).cropped(to: CGRect(x: 389, y: 95, width: 128, height: 180))
            .transformed(by: CGAffineTransform(translationX: -389, y: -95))

        let reading = try CardIndex.read(photo, context: CIContext()) { _ in
            [CardIndex.OCRText(text: "X", confidence: 1, bounds: CGRect(x: 0.2, y: 0.2, width: 0.3, height: 0.5))]
        }

        XCTAssertEqual(reading?.card.code, "Kh")
    }

    func testLowConfidenceOCRCanBeCorroboratedByTheCornerGlyph() throws {
        let table = try tableImage([("K", .hearts, CGPoint(x: 389, y: 95))])
        let photo = CIImage(cgImage: table).cropped(to: CGRect(x: 389, y: 95, width: 128, height: 180))
            .transformed(by: CGAffineTransform(translationX: -389, y: -95))
        let context = CIContext()
        let bounds = CGRect(x: 0.35, y: 0.12, width: 0.4, height: 0.55)

        let matching = try XCTUnwrap(CardIndex.read(photo, context: context) { _ in
            [CardIndex.OCRText(text: "K", confidence: 0.5, bounds: bounds)]
        })
        XCTAssertEqual(matching.card.code, "Kh")
        XCTAssertGreaterThanOrEqual(matching.confidence, CardIndex.minimumConfidence)

        let conflicting = try XCTUnwrap(CardIndex.read(photo, context: context) { _ in
            [CardIndex.OCRText(text: "J", confidence: 0.5, bounds: bounds)]
        })
        XCTAssertLessThan(conflicting.confidence, CardIndex.minimumConfidence)
    }

    func testLayoutOrdersRowsAndPreservesUncertainSlots() {
        let detections = [
            detection(.queen, .spades, x: 0.6, y: 0.58, issue: .lowConfidence),
            detection(.king, .hearts, x: 0.4, y: 0.58),
            detection(.ace, .spades, x: 0.55, y: 0.20),
            detection(.ten, .diamonds, x: 0.42, y: 0.20),
            detection(.eight, .clubs, x: 0.5, y: 0.58)
        ]
        let result = TableLayout.summarize(detections, people: nil)
        XCTAssertEqual(result.holeCards.compactMap { $0.card?.code }, ["Td", "As"])
        XCTAssertEqual(result.board.compactMap { $0.card?.code }, ["Kh", "8c", "Qs"])
        XCTAssertEqual(result.board.last?.issue, .lowConfidence)
        XCTAssertTrue(result.unassignedCards.isEmpty)
        XCTAssertEqual(result.warnings, [.uncertainCards, .playerCountUnavailable])
    }

    func testDuplicateCardsRequireConfirmation() {
        let detections = [detection(.ace, .spades, x: 0.42, y: 0.2),
                          detection(.ace, .spades, x: 0.55, y: 0.2)]
        let result = TableLayout.summarize(detections, people: nil)
        XCTAssertEqual(result.holeCards.map(\.issue), [.duplicateCard, .duplicateCard])
        XCTAssertTrue(result.warnings.contains(.uncertainCards))
    }

    func testAmbiguousPairIsUnassigned() {
        let detections = [detection(.ace, .spades, x: 0.42, y: 0.62),
                          detection(.king, .diamonds, x: 0.55, y: 0.62)]
        let result = TableLayout.summarize(detections, people: nil)
        XCTAssertEqual(result.unassignedCards, detections)
        XCTAssertTrue(result.holeCards.isEmpty)
        XCTAssertTrue(result.board.isEmpty)
        XCTAssertTrue(result.warnings.contains(.ambiguousLayout))
    }

    func testPlayerEstimateMergesFaceWithItsBody() throws {
        let face = (CGRect(x: 0.20, y: 0.72, width: 0.09, height: 0.10), Float(0.90))
        let body = (CGRect(x: 0.15, y: 0.50, width: 0.22, height: 0.30), Float(0.87))
        let other = (CGRect(x: 0.52, y: 0.52, width: 0.18, height: 0.28), Float(0.80))
        let estimate = try XCTUnwrap(PlayerCounter.combine(faces: [face, face], people: [body, other]))
        XCTAssertEqual(estimate.count, 2)
        XCTAssertEqual(estimate.confidence, 0.75, accuracy: 0.001)
        XCTAssertNil(PlayerCounter.combine(faces: [], people: []))
    }

    func testSyntheticTablePhotoRecognizesCards() async throws {
        let image = try tableImage([
            ("A", .spades, CGPoint(x: 389, y: 95)),
            ("10", .diamonds, CGPoint(x: 554, y: 95)),
            ("K", .hearts, CGPoint(x: 318, y: 406)),
            ("8", .clubs, CGPoint(x: 483, y: 406)),
            ("Q", .diamonds, CGPoint(x: 648, y: 406))
        ])
        let data = NSMutableData()
        let destination = try XCTUnwrap(CGImageDestinationCreateWithData(data, "public.jpeg" as CFString, 1, nil))
        CGImageDestinationAddImage(destination, image, nil)
        XCTAssertTrue(CGImageDestinationFinalize(destination))

        let result = try await TableScanner.visionOnly.scan(data: data as Data)
        XCTAssertEqual(result.holeCards.map { $0.card?.code }, ["As", "Td"], "\(result)")
        XCTAssertEqual(result.board.map { $0.card?.code }, ["Kh", "8c", "Qd"], "\(result)")
        XCTAssertTrue((result.holeCards + result.board).allSatisfy { $0.issue == nil }, "\(result)")
        XCTAssertEqual(try XCTUnwrap(result.holeCards.first).boundingBox.midX, 453.0 / 1100, accuracy: 0.02)
        XCTAssertNil(result.playerCount)
    }

    func testBlankPhotoDoesNotInventCardsOrPlayers() async throws {
        let image = try tableImage([])
        let result = try await TableScanner().scan(image: image)
        XCTAssertTrue(result.holeCards.isEmpty && result.board.isEmpty && result.unassignedCards.isEmpty)
        XCTAssertNil(result.playerCount)
        XCTAssertEqual(result.warnings, [.noCardsDetected, .playerCountUnavailable])
    }

    func testDefaultImageScanUsesBundledDetector() async throws {
        let url = try XCTUnwrap(Bundle.module.url(forResource: "RF100-four-cards", withExtension: "jpg"))
        let source = try XCTUnwrap(CGImageSourceCreateWithURL(url as CFURL, nil))
        let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
        let result = try await TableScanner().scan(image: image)
        let cards = result.holeCards + result.board + result.unassignedCards
        let accepted = cards.filter { $0.issue == nil }.compactMap { $0.card?.code }.sorted()
        XCTAssertNotNil(ModelCards.bundled)
        XCTAssertEqual(accepted, ["2h", "3h", "4h", "As"])
    }

    private func detection(
        _ rank: Rank, _ suit: Suit, x: CGFloat, y: CGFloat, issue: CardIssue? = nil
    ) -> CardDetection {
        CardDetection(card: Card(rank: rank, suit: suit), confidence: 0.85,
                      boundingBox: CGRect(x: x, y: y, width: 0.09, height: 0.15), issue: issue)
    }

    private func tableImage(_ cards: [(String, Suit, CGPoint)]) throws -> CGImage {
        let context = try XCTUnwrap(CGContext(data: nil, width: 1100, height: 760, bitsPerComponent: 8,
                                              bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue))
        context.setFillColor(red: 0.05, green: 0.34, blue: 0.25, alpha: 1)
        context.fill(CGRect(x: 0, y: 0, width: 1100, height: 760))
        for (rank, suit, position) in cards {
            context.saveGState()
            context.translateBy(x: position.x, y: position.y)
            context.setFillColor(gray: 0.99, alpha: 1)
            context.addPath(CGPath(roundedRect: CGRect(x: 0, y: 0, width: 128, height: 180),
                                   cornerWidth: 5, cornerHeight: 5, transform: nil))
            context.fillPath()
            let color = suit.isRed ? CGColor(red: 0.77, green: 0.05, blue: 0.14, alpha: 1) :
                CGColor(gray: 0.05, alpha: 1)
            for _ in 0..<2 {
                draw(rank, in: context, font: "Helvetica-Bold", size: 27,
                     centeredAtX: 22, baseline: 147, color: color)
                draw(suit.symbol, in: context, font: "AppleSymbols", size: 26,
                     centeredAtX: 22, baseline: 126, color: color)
                context.translateBy(x: 128, y: 180)
                context.rotate(by: .pi)
            }
            draw(suit.symbol, in: context, font: "TimesNewRomanPSMT", size: 54,
                 centeredAtX: 64, baseline: 72, color: color)
            context.restoreGState()
        }
        return try XCTUnwrap(context.makeImage())
    }

    private func draw(
        _ string: String, in context: CGContext, font: String, size: CGFloat,
        centeredAtX center: CGFloat, baseline: CGFloat, color: CGColor
    ) {
        let line = CTLineCreateWithAttributedString(NSAttributedString(string: string, attributes: [
            NSAttributedString.Key(kCTFontAttributeName as String): CTFontCreateWithName(font as CFString, size, nil),
            NSAttributedString.Key(kCTForegroundColorAttributeName as String): color
        ]))
        context.textPosition = CGPoint(x: center - CTLineGetImageBounds(line, nil).midX, y: baseline)
        CTLineDraw(line, context)
    }
}
