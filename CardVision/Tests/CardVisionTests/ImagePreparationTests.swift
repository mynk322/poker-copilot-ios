import CoreImage
import XCTest
@testable import CardVision

final class ImagePreparationTests: XCTestCase {
    func testLargeTranslatedCIImageIsCappedInItsUprightOrientation() throws {
        let photo = CIImage(color: .white).cropped(to: CGRect(x: 17, y: -31, width: 8000, height: 4000))

        let image = try TableScanner.prepare(photo, orientation: .right, context: CIContext())

        XCTAssertEqual(image.width, 800)
        XCTAssertEqual(image.height, 1600)
    }
}
