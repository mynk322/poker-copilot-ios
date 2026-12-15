// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CardVision",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "CardVision", targets: ["CardVision"]),
        .executable(name: "CardVisionEval", targets: ["CardVisionEval"])
    ],
    targets: [
        .target(name: "CardVision", resources: [.copy("Resources/CardDetector.mlpackage")]),
        .executableTarget(name: "CardVisionEval", dependencies: ["CardVision"]),
        .testTarget(name: "CardVisionTests", dependencies: ["CardVision", "CardVisionEval"],
                    resources: [.copy("Fixtures/RF100-four-cards.jpg")])
    ]
)
