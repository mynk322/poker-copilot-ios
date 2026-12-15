import CoreGraphics
import Foundation
import XCTest
@testable import CardVision
@testable import CardVisionEval

final class EvaluationTests: XCTestCase {
    func testModelCardLabelsAcceptBothExportConventions() {
        XCTAssertEqual(ModelCards.card(for: "10D")?.code, "Td")
        XCTAssertEqual(ModelCards.card(for: "As")?.code, "As")
        XCTAssertNil(ModelCards.card(for: "59"))
        XCTAssertNil(ModelCards.card(for: "UNKNOWN"))
    }

    func testIdentityOnlyLabelsDoNotRequireBoxesOrCountRepeatedCorners() throws {
        let photo = try JSONDecoder().decode(Photo.self, from: Data("""
            {"image":"photo.jpg","cardIdentities":["Kh","Kh","Ah"]}
            """.utf8))
        let predictions = [
            CardDetection(card: Card(rank: .king, suit: .hearts), confidence: 0.9,
                          boundingBox: CGRect(x: 0.1, y: 0.1, width: 0.1, height: 0.2), issue: nil),
            CardDetection(card: Card(rank: .three, suit: .hearts), confidence: 0.9,
                          boundingBox: CGRect(x: 0.5, y: 0.1, width: 0.1, height: 0.2), issue: nil),
            CardDetection(card: Card(rank: .ace, suit: .hearts), confidence: 0.5,
                          boundingBox: CGRect(x: 0.7, y: 0.1, width: 0.1, height: 0.2), issue: .lowConfidence)
        ]
        var metrics = Metrics()
        metrics.record(photo, ScanResult(holeCards: [], board: [], unassignedCards: predictions,
                                         playerCount: nil, warnings: []))

        XCTAssertEqual(metrics.identityPrecision.summary, "50.0% (1/2)")
        XCTAssertEqual(metrics.identityRecall.summary, "50.0% (1/2)")
        XCTAssertEqual(metrics.falseIdentity.summary, "50.0% (1/2)")
        XCTAssertEqual(metrics.exactCards.summary, "0.0% (0/1)")
        XCTAssertEqual(metrics.geometry.denominator, 0)
    }
}
