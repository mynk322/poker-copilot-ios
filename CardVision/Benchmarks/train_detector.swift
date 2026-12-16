import CreateML
import Foundation

guard CommandLine.arguments.count == 4, let iterations = Int(CommandLine.arguments[3]), iterations > 0 else {
    print("Usage: swift Benchmarks/train_detector.swift <rf100-directory> <output.mlmodel> <iterations>")
    exit(2)
}

let root = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
func dataSource(_ split: String) -> MLObjectDetector.DataSource {
    let directory = root.appending(path: split)
    return .directoryWithImages(at: directory.appending(path: "images"),
                                annotationFile: directory.appending(path: "objects.json"))
}

let detector = try MLObjectDetector(trainingData: dataSource("train"), parameters: .init(
    validation: .dataSource(dataSource("valid")),
    batchSize: 16, maxIterations: iterations, algorithm: .transferLearning(.objectPrint())
), annotationType: .boundingBox(units: .pixel, origin: .topLeft, anchor: .center))
try detector.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
