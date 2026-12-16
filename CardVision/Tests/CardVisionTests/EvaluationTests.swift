import CoreGraphics
import Foundation
import XCTest
@testable import CardVision
@testable import CardVisionEval

final class EvaluationTests: XCTestCase {
    func testSuitConfusionRequiresTheSameRankAndBox() throws {
        let photo = try JSONDecoder().decode(Photo.self, from: Data("""
            {"image":"photo.jpg","cards":[{"code":"2s","x":0,"y":0,"width":0.5,"height":0.5}]}
            """.utf8))
        let box = CGRect(x: 0, y: 0, width: 0.5, height: 0.5)
        let detections = [
            CardDetection(card: Card(rank: .two, suit: .hearts), confidence: 0.9,
                          boundingBox: box, issue: nil),
            CardDetection(card: Card(rank: .three, suit: .spades), confidence: 0.9,
                          boundingBox: box, issue: nil),
            CardDetection(card: Card(rank: .two, suit: .diamonds), confidence: 0.9,
                          boundingBox: box.offsetBy(dx: 0.5, dy: 0), issue: nil)
        ]
        var metrics = Metrics()
        metrics.record(photo, ScanResult(holeCards: [], board: [], unassignedCards: detections,
                                         playerCount: nil, warnings: []))
        XCTAssertEqual(metrics.suitConfusion, ["s→h": 1])
        XCTAssertEqual(metrics.recall.numerator, 0)
    }

    func testModelCardLabelsAcceptBothExportConventions() {
        XCTAssertEqual(ModelCards.card(for: "10D")?.code, "Td")
        XCTAssertEqual(ModelCards.card(for: "As")?.code, "As")
        XCTAssertNil(ModelCards.card(for: "59"))
        XCTAssertNil(ModelCards.card(for: "UNKNOWN"))
    }

    func testModelKeepsBelowThresholdDetectionsUncertain() throws {
        let box = CGRect(x: 0.125, y: 0.25, width: 0.375, height: 0.5)
        let result = try XCTUnwrap(ModelCards.detection(label: "10D", confidence: 0.15,
                                                        boundingBox: box, minimumConfidence: 0.8))
        XCTAssertEqual(result.card?.code, "Td")
        XCTAssertEqual(result.boundingBox, box)
        XCTAssertEqual(result.issue, .lowConfidence)
        XCTAssertNil(ModelCards.detection(label: "10D", confidence: 0.8,
                                          boundingBox: box, minimumConfidence: 0.8)?.issue)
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
