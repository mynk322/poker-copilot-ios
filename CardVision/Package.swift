// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "CardVision",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "CardVision", targets: ["CardVision"])],
    targets: [
        .target(name: "CardVision"),
        .testTarget(name: "CardVisionTests", dependencies: ["CardVision"])
    ]
)
