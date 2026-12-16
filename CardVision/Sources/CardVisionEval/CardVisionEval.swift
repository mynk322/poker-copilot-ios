@_spi(Benchmarking) import CardVision
import CoreGraphics
import Foundation

struct Photo: Decodable {
    struct Annotation: Decodable {
        let code: String
        let x: Double
        let y: Double
        let width: Double
        let height: Double

        var box: CGRect { CGRect(x: x, y: y, width: width, height: height) }
    }

    let image: String
    let cards: [Annotation]?
    let cardIdentities: [String]?
    let hole: [String]?
    let board: [String]?
    let visiblePlayers: Int?
}

struct Ratio {
    var numerator = 0
    var denominator = 0

    mutating func add(_ success: Bool) {
        numerator += success ? 1 : 0
        denominator += 1
    }

    var summary: String {
        guard denominator > 0 else { return "n/a (no labels or predictions)" }
        return String(format: "%.1f%% (%d/%d)", 100 * Double(numerator) / Double(denominator),
                      numerator, denominator)
    }
}

struct Metrics {
    var precision = Ratio()
    var recall = Ratio()
    var identityPrecision = Ratio()
    var identityRecall = Ratio()
    var falseIdentity = Ratio()
    var suitConfusion: [String: Int] = [:]
    var geometry = Ratio()
    var exactCards = Ratio()
    var hole = Ratio()
    var board = Ratio()
    var players = Ratio()
    var playerError = 0
    var playerEstimates = 0
    var latencies: [Double] = []

    mutating func record(_ photo: Photo, _ result: ScanResult) {
        let detections = result.holeCards + result.board + result.unassignedCards
        let recognized = detections.filter { $0.issue == nil && $0.card != nil }
        let codes = recognized.compactMap { $0.card?.code }
        if let annotations = photo.cards {
            let localized = Self.matches(detections.map(\.boundingBox), labels: annotations) { _, _ in true }.count
            let boxes = recognized.map(\.boundingBox)
            let matched = Self.matches(boxes, labels: annotations) {
                recognized[$0].card?.code == $1.code
            }.count
            let sameRank = Self.matches(boxes, labels: annotations) {
                recognized[$0].card?.code.dropLast() == $1.code.dropLast()
            }
            for (label, prediction) in sameRank {
                guard let actual = annotations[label].code.last,
                      let predicted = recognized[prediction].card?.suit.rawValue else { continue }
                suitConfusion["\(actual)→\(predicted)", default: 0] += 1
            }
            let expected = Set(annotations.map(\.code))
            precision.numerator += matched
            precision.denominator += recognized.count
            recall.numerator += matched
            recall.denominator += annotations.count
            falseIdentity.numerator += codes.filter { !expected.contains($0) }.count
            falseIdentity.denominator += recognized.count
            geometry.numerator += localized
            geometry.denominator += annotations.count
            exactCards.add(matched == recognized.count && matched == annotations.count)
        } else if let identities = photo.cardIdentities {
            let expected = Set(identities)
            let predicted = Set(codes)
            let matched = expected.intersection(predicted).count
            identityPrecision.numerator += matched
            identityPrecision.denominator += predicted.count
            identityRecall.numerator += matched
            identityRecall.denominator += expected.count
            falseIdentity.numerator += predicted.subtracting(expected).count
            falseIdentity.denominator += predicted.count
            exactCards.add(predicted == expected)
        }
        if let truth = photo.hole {
            hole.add(Self.codes(result.holeCards).sorted() == truth.sorted())
        }
        if let truth = photo.board {
            board.add(Self.codes(result.board) == truth)
        }
        if let truth = photo.visiblePlayers {
            players.add(result.playerCount?.count == truth)
            if let estimate = result.playerCount?.count {
                playerEstimates += 1
                playerError += abs(estimate - truth)
            }
        }
    }

    private static func codes(_ detections: [CardDetection]) -> [String] {
        detections.map { $0.issue == nil ? $0.card?.code ?? "?" : "?" }
    }

    private static func matches(
        _ boxes: [CGRect], labels: [Photo.Annotation], eligible: (Int, Photo.Annotation) -> Bool
    ) -> [Int: Int] {
        let edges = boxes.enumerated().map { index, box in
            labels.indices.filter { label in
                eligible(index, labels[label]) && overlap(box, labels[label].box) >= 0.5
            }
        }
        var owners: [Int: Int] = [:]
        func assign(_ index: Int, visited: inout Set<Int>) -> Bool {
            for label in edges[index] where visited.insert(label).inserted {
                if let owner = owners[label], !assign(owner, visited: &visited) { continue }
                owners[label] = index
                return true
            }
            return false
        }
        for index in boxes.indices {
            var visited = Set<Int>()
            _ = assign(index, visited: &visited)
        }
        return owners
    }

    private static func overlap(_ a: CGRect, _ b: CGRect) -> Double {
        let intersection = a.intersection(b)
        guard !intersection.isNull else { return 0 }
        let shared = intersection.width * intersection.height
        return shared / (a.width * a.height + b.width * b.height - shared)
    }

    func printReport() {
        print("Photos: \(latencies.count)")
        print("Card precision (identity + IoU ≥ 0.5): \(precision.summary)")
        print("Card recall (identity + IoU ≥ 0.5): \(recall.summary)")
        if identityPrecision.denominator > 0 || identityRecall.denominator > 0 {
            print("Card precision (distinct identities per photo, no IoU): \(identityPrecision.summary)")
            print("Card recall (distinct identities per photo, no IoU): \(identityRecall.summary)")
        }
        print("Localization recall (any rectangle, IoU ≥ 0.5): \(geometry.summary)")
        print("False-card rate (accepted identities absent from labels): \(falseIdentity.summary)")
        if !suitConfusion.isEmpty {
            let counts = suitConfusion.sorted { $0.key < $1.key }.map { "\($0.key): \($0.value)" }
            print("Suit confusion (label → prediction, matching rank and IoU ≥ 0.5): \(counts.joined(separator: ", "))")
        }
        print("Exact photo (all labels and no extra predictions): \(exactCards.summary)")
        print("Exact hole pair (unordered): \(hole.summary)")
        print("Exact board (left to right): \(board.summary)")
        print("Exact visible-player count (no estimate counts as incorrect): \(players.summary)")
        if players.denominator > 0 {
            print("Count estimates available: \(playerEstimates)/\(players.denominator)")
        }
        if playerEstimates > 0 {
            print(String(format: "Visible-player mean absolute error when estimated: %.2f",
                         Double(playerError) / Double(playerEstimates)))
        }
        let sorted = latencies.sorted()
        func percentile(_ fraction: Double) -> Double {
            sorted[max(0, Int(ceil(fraction * Double(sorted.count))) - 1)]
        }
        print(String(format: "Scan latency (includes decoding): p50 %.0f ms, p95 %.0f ms",
                     percentile(0.50), percentile(0.95)))
    }
}

@main
private enum CardVisionEval {
    static func main() async throws {
        let arguments = CommandLine.arguments
        let scanner: TableScanner
        switch arguments.count {
        case 2:
            scanner = TableScanner()
        case 3 where arguments[2] == "--vision":
            scanner = .visionOnly
        case 4:
            guard let threshold = Float(arguments[3]), (0.20...1).contains(threshold) else {
                print("Model threshold must be between 0.20 and 1.0.")
                Foundation.exit(2)
            }
            scanner = try TableScanner(modelURL: URL(fileURLWithPath: arguments[2]), minimumConfidence: threshold)
        default:
            print("Usage: CardVisionEval path/to/benchmark.json [--vision | detector.mlmodel threshold]")
            Foundation.exit(2)
        }
        let manifest = URL(fileURLWithPath: arguments[1])
        let photos = try JSONDecoder().decode([Photo].self, from: Data(contentsOf: manifest))
        guard !photos.isEmpty else {
            print("No photos in manifest")
            Foundation.exit(2)
        }
        let clock = ContinuousClock()
        var metrics = Metrics()
        for photo in photos {
            let data = try Data(contentsOf: manifest.deletingLastPathComponent().appending(path: photo.image))
            let start = clock.now
            let result = try await scanner.scan(data: data)
            let duration = start.duration(to: clock.now).components
            metrics.latencies.append(1000 * Double(duration.seconds) + Double(duration.attoseconds) / 1e15)
            metrics.record(photo, result)
        }
        metrics.printReport()
    }
}
