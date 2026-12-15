import CoreGraphics
import XCTest
@testable import CardVision

final class PlayerCounterTests: XCTestCase {
    func testFaceWithTwoEligibleBodiesDoesNotTakeTheOnlyMatchForAnotherFace() throws {
        let flexible = (CGRect(x: 0.45, y: 0.66, width: 0.05, height: 0.07), Float(0.95))
        let constrained = (CGRect(x: 0.30, y: 0.66, width: 0.05, height: 0.07), Float(0.85))
        let left = (CGRect(x: 0.29, y: 0.43, width: 0.26, height: 0.30), Float(0.80))
        let right = (CGRect(x: 0.47, y: 0.43, width: 0.26, height: 0.30), Float(0.75))

        let estimate = try XCTUnwrap(PlayerCounter.combine(faces: [flexible, constrained], people: [left, right]))
        XCTAssertEqual(estimate.count, 2)
    }
}
