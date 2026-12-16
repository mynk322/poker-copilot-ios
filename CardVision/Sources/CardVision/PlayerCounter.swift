import Vision

enum PlayerCounter {
    static func estimate(in image: CGImage) -> PlayerEstimate? {
        let faces = VNDetectFaceRectanglesRequest()
        let people = VNDetectHumanRectanglesRequest()
        people.upperBodyOnly = true
        guard (try? VNImageRequestHandler(cgImage: image).perform([faces, people])) != nil else { return nil }
        return combine(
            faces: (faces.results ?? []).map { ($0.boundingBox, $0.confidence) },
            people: (people.results ?? []).map { ($0.boundingBox, $0.confidence) }
        )
    }

    static func combine(faces: [(CGRect, Float)], people: [(CGRect, Float)]) -> PlayerEstimate? {
        let bodies = unique(people)
        let heads = unique(faces)
        let eligibleBodies = heads.map { face, _ in
            let center = CGPoint(x: face.midX, y: face.midY)
            return bodies.indices.filter { index in
                let box = bodies[index].0
                return box.insetBy(dx: -0.08 * box.width, dy: -0.15 * box.height).contains(center)
                    && center.y >= box.midY
            }.sorted { lhs, rhs in
                abs(bodies[lhs].0.midX - center.x) < abs(bodies[rhs].0.midX - center.x)
            }
        }
        var headByBody: [Int: Int] = [:]
        func match(_ head: Int, visited: inout Set<Int>) -> Bool {
            for body in eligibleBodies[head] where visited.insert(body).inserted {
                if let otherHead = headByBody[body], !match(otherHead, visited: &visited) { continue }
                headByBody[body] = head
                return true
            }
            return false
        }
        for head in heads.indices {
            var visited = Set<Int>()
            _ = match(head, visited: &visited)
        }
        var unmatchedHeads = Set(heads.indices)
        var confidence = bodies.enumerated().map { body, candidate in
            guard let head = headByBody[body] else { return min(0.65, candidate.1) }
            unmatchedHeads.remove(head)
            return min(0.85, max(heads[head].1, candidate.1))
        }
        confidence += heads.indices.filter { unmatchedHeads.contains($0) }.map { min(0.7, heads[$0].1) }
        guard !confidence.isEmpty else { return nil }
        return PlayerEstimate(count: confidence.count, confidence: confidence.reduce(0, +) / Float(confidence.count))
    }

    private static func unique(_ candidates: [(CGRect, Float)]) -> [(CGRect, Float)] {
        var kept: [(CGRect, Float)] = []
        for candidate in candidates.sorted(by: { $0.1 > $1.1 }) where candidate.1 >= 0.5 {
            let (box, _) = candidate
            guard !kept.contains(where: { existing, _ in
                let intersection = box.intersection(existing)
                return !intersection.isNull && intersection.width * intersection.height >
                    0.65 * min(box.width * box.height, existing.width * existing.height)
            }) else { continue }
            kept.append(candidate)
        }
        return kept
    }
}
