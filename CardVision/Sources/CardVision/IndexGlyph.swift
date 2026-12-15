import CoreText
import CoreGraphics
import Foundation

struct IndexGlyph {
    private enum Ink {
        case neutral, red
    }

    private static let resolution = 20
    private let cells: [Bool]
    private let aspect: Float
    private let ink: Ink
    let bounds: CGRect

    static func read(_ image: CGImage) -> IndexGlyph? {
        let width = image.width
        let height = image.height
        guard let pixels = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8,
                                     bytesPerRow: 4 * width, space: CGColorSpaceCreateDeviceRGB(),
                                     bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue),
              let data = pixels.data?.assumingMemoryBound(to: UInt8.self) else { return nil }
        let bounds = CGRect(x: 0, y: 0, width: width, height: height)
        pixels.setFillColor(gray: 1, alpha: 1)
        pixels.fill(bounds)
        pixels.draw(image, in: bounds)
        var ink = [Bool](repeating: false, count: width * height)
        var red = ink
        for index in ink.indices {
            let (r, g, b) = (Int(data[index * 4]), Int(data[index * 4 + 1]), Int(data[index * 4 + 2]))
            red[index] = r - g > 40 && r - b > 32 && g < 165
            ink[index] = red[index] || (3 * r + 6 * g + b) / 10 < 150
        }

        var best: (shape: IndexGlyph, score: Int)?
        for start in ink.indices where ink[start] {
            ink[start] = false
            var component = [start]
            var cursor = 0
            while cursor < component.count {
                let i = component[cursor]
                let x = i % width
                let y = i / width
                for yy in max(0, y - 1)...min(height - 1, y + 1) {
                    for xx in max(0, x - 1)...min(width - 1, x + 1) where ink[yy * width + xx] {
                        let neighbor = yy * width + xx
                        ink[neighbor] = false
                        component.append(neighbor)
                    }
                }
                cursor += 1
            }
            let xs = component.map { $0 % width }
            let ys = component.map { $0 / width }
            guard let minX = xs.min(), let maxX = xs.max(), let minY = ys.min(), let maxY = ys.max(),
                  minX > 0, minY > 0, maxX < width - 1, maxY < height - 1 else { continue }
            let w = maxX - minX + 1
            let h = maxY - minY + 1
            let aspect = Float(w) / Float(h)
            guard w >= 7, h >= 7, (0.4...1.6).contains(aspect), component.count >= 35 else { continue }
            let membership = Set(component)
            var cells: [Bool] = []
            for y in 0..<resolution {
                for x in 0..<resolution {
                    let xx = minX + (2 * x + 1) * w / (2 * resolution)
                    let yy = minY + (2 * y + 1) * h / (2 * resolution)
                    cells.append(membership.contains(yy * width + xx))
                }
            }
            let redCount = component.filter { red[$0] }.count
            let color: Ink = redCount * 2 > component.count ? .red : .neutral
            let box = CGRect(x: minX, y: height - 1 - maxY, width: w, height: h)
            let shape = IndexGlyph(cells: cells, aspect: aspect, ink: color, bounds: box)
            let score = component.count - 3 * abs(minX + maxX - width + 1)
            if score > (best?.score ?? Int.min) {
                best = (shape, score)
            }
        }
        return best?.shape
    }

    func matchSuit() -> (suit: Suit, confidence: Float)? {
        let ranked = Suit.allCases.compactMap { suit -> (suit: Suit, score: Float)? in
            // Red is useful evidence; dark ink can be a red suit under poor light.
            guard ink != .red || suit.isRed,
                  let score = Self.suitTemplates[suit]?.map({ similarity(to: $0) }).max() else { return nil }
            return (suit, score)
        }.sorted { $0.score > $1.score }
        guard let best = ranked.first, best.score >= 0.77 else { return nil }
        let margin = best.score - (ranked.dropFirst().first?.score ?? 0)
        guard margin >= 0.03 else { return nil }
        let confidence = min(best.score, 0.52 + 2.5 * margin,
                             margin < 0.045 ? CardIndex.minimumConfidence.nextDown : 1)
        return (best.suit, confidence)
    }

    func matchRank() -> (rank: Rank, confidence: Float)? {
        let ranked = Self.rankTemplates.compactMap { rank, templates in
            templates.map { similarity(to: $0) }.max().map { (rank, $0) }
        }.sorted { $0.1 > $1.1 }
        guard let (rank, score) = ranked.first, score >= 0.86,
              let runnerUp = ranked.dropFirst().first, score - runnerUp.1 >= 0.06 else { return nil }
        return (rank, min(0.78, score))
    }

    private func similarity(to other: IndexGlyph) -> Float {
        var shared = 0
        var occupied = 0
        for (a, b) in zip(cells, other.cells) {
            if a && b { shared += 1 }
            if a { occupied += 1 }
            if b { occupied += 1 }
        }
        guard occupied > 0 else { return 0 }
        let aspectPenalty = min(0.12, 0.18 * abs(aspect - other.aspect))
        return 2 * Float(shared) / Float(occupied) - aspectPenalty
    }

    private static let suitTemplates = Dictionary(uniqueKeysWithValues: Suit.allCases.map {
        ($0, templates($0.symbol, fonts: ["AppleSymbols", "TimesNewRomanPSMT", "ArialUnicodeMS"]))
    })

    private static let rankTemplates = Dictionary(uniqueKeysWithValues: Rank.allCases.map {
        ($0, templates($0.rawValue, fonts: ["Helvetica-Bold", "Helvetica", "TimesNewRomanPS-BoldMT"]))
    })

    private static func templates(_ symbol: String, fonts: [String]) -> [IndexGlyph] {
        fonts.compactMap { name in
            guard let canvas = CGContext(data: nil, width: 110, height: 110, bitsPerComponent: 8,
                                         bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(),
                                         bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
            canvas.setFillColor(gray: 1, alpha: 1)
            canvas.fill(CGRect(x: 0, y: 0, width: 110, height: 110))
            let font = CTFontCreateWithName(name as CFString, 88, nil)
            let line = CTLineCreateWithAttributedString(NSAttributedString(string: symbol, attributes: [
                NSAttributedString.Key(kCTFontAttributeName as String): font,
                NSAttributedString.Key(kCTForegroundColorAttributeName as String): CGColor(gray: 0, alpha: 1)
            ]))
            let bounds = CTLineGetImageBounds(line, nil)
            guard !bounds.isEmpty else { return nil }
            canvas.textPosition = CGPoint(x: 55 - bounds.midX, y: 55 - bounds.midY)
            CTLineDraw(line, canvas)
            return canvas.makeImage().flatMap(read)
        }
    }
}
