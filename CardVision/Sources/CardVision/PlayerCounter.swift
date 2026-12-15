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
        var unmatchedBodies = bodies
        var confidence: [Float] = []
        for (face, score) in heads {
            let center = CGPoint(x: face.midX, y: face.midY)
            let nearest = unmatchedBodies.indices.filter { index in
                let box = unmatchedBodies[index].0
                return box.insetBy(dx: -0.08 * box.width, dy: -0.15 * box.height).contains(center)
                    && center.y >= box.midY
            }.min { lhs, rhs in
                abs(unmatchedBodies[lhs].0.midX - center.x) < abs(unmatchedBodies[rhs].0.midX - center.x)
            }
            if let nearest {
                confidence.append(min(0.85, max(score, unmatchedBodies.remove(at: nearest).1)))
            } else {
                confidence.append(min(0.7, score))
            }
        }
        confidence += unmatchedBodies.map { min(0.65, $0.1) }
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
