import CoreGraphics

enum TableLayout {
    static func summarize(_ detections: [CardDetection], people: PlayerEstimate?) -> ScanResult {
        let counts = Dictionary(grouping: detections.compactMap {
            $0.issue == nil ? $0.card : nil
        }, by: { $0 }).mapValues(\.count)
        let cards = detections.map { detection in
            guard let card = detection.card, counts[card, default: 0] > 1 else { return detection }
            return CardDetection(card: card, confidence: detection.confidence,
                                 boundingBox: detection.boundingBox, issue: .duplicateCard)
        }
        var hole: [CardDetection] = []
        var board: [CardDetection] = []
        var unassigned = cards.indices
            .sorted { cards[$0].boundingBox.midX < cards[$1].boundingBox.midX }
        let heights = cards.map(\.boundingBox.height).sorted()
        if !heights.isEmpty {
            let rowTolerance = 0.42 * heights[heights.count / 2]
            var rows: [[Int]] = []
            for index in cards.indices.sorted(by: { cards[$0].boundingBox.midY > cards[$1].boundingBox.midY }) {
                if let first = rows.last?.first,
                   cards[first].boundingBox.midY - cards[index].boundingBox.midY < rowTolerance {
                    rows[rows.count - 1].append(index)
                } else {
                    rows.append([index])
                }
            }
            let ranked = rows.filter { (3...5).contains($0.count) && isClose($0, in: cards) }
            let boardRow = ranked.count == 1 ? ranked[0] : []
            let holeRow: [Int]
            if let bottom = rows.last, bottom.count == 2, isClose(bottom, in: cards),
               bottom.allSatisfy({ cards[$0].boundingBox.midY < 0.52 }),
               rows.count == (boardRow.isEmpty ? 1 : 2),
               boardRow.allSatisfy({ cards[$0].boundingBox.midY > cards[bottom[0]].boundingBox.midY }) {
                holeRow = bottom
            } else {
                holeRow = []
            }
            let assigned = Set(boardRow + holeRow)
            board = ordered(boardRow, in: cards)
            hole = ordered(holeRow, in: cards)
            unassigned.removeAll { assigned.contains($0) }
        }

        var warnings: [ScanWarning] = []
        if cards.isEmpty { warnings.append(.noCardsDetected) }
        if cards.contains(where: { $0.issue != nil }) { warnings.append(.uncertainCards) }
        if !unassigned.isEmpty { warnings.append(.ambiguousLayout) }
        warnings.append(people == nil ? .playerCountUnavailable : .playerCountNeedsConfirmation)
        return ScanResult(holeCards: hole, board: board,
                          unassignedCards: unassigned.map { cards[$0] },
                          playerCount: people, warnings: warnings)
    }

    private static func ordered(_ indices: [Int], in cards: [CardDetection]) -> [CardDetection] {
        indices.map { cards[$0] }.sorted { $0.boundingBox.midX < $1.boundingBox.midX }
    }

    private static func isClose(_ indices: [Int], in cards: [CardDetection]) -> Bool {
        let boxes = ordered(indices, in: cards).map(\.boundingBox)
        return zip(boxes, boxes.dropFirst()).allSatisfy { left, right in
            right.midX - left.midX <= 2.0 * max(left.width, right.width)
        }
    }
}
