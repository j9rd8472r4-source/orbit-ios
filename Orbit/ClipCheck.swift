import Foundation

// Whether a shot of a music video makes sense as an artist's moving picture (ArtistLoop.swift): one person, upright, the whole head in
// the picture, shoulders under it, and cut out the same way all along. A shot of somebody under a blanket, whose outline keeps
// gaining and losing the blanket, is not one. Only numbers in here, so it is tested without a phone: tests/clip-check.swift.
struct ClipCheck {
    static let w = 48, h = 36
    struct Look {
        let mask: [Bool]                                                       // w x h, row by row from the top: what was cut out
        let face: (x: Double, y: Double, width: Double, height: Double)?       // 0 to 1 from the top left; nil: none, or not upright
    }

    /// Looks a quarter of a second apart. nil when the shot is good, else what is wrong with it.
    static func problem(_ looks: [Look]) -> String? {
        guard looks.count >= 5 else { return "too short" }
        let faces = looks.filter { $0.face != nil }
        guard Double(faces.count) >= Double(looks.count) * 0.6 else { return "no upright face in \(looks.count - faces.count) of \(looks.count)" }
        var whole = 0, carried = 0
        for l in faces {
            guard let f = l.face else { continue }
            if f.y > f.height * 0.25 { whole += 1 }
            if covered(l.mask, f.x + f.width * 0.15, f.y + f.height * 1.1, f.width * 0.7, f.height * 0.4) >= 0.6 { carried += 1 }
        }
        let most = Double(faces.count) * 0.75
        if Double(whole) < most { return "the head leaves the picture" }
        if Double(carried) < most { return "nothing under the head" }
        return unsteady(looks.map(\.mask))
    }

    /// The outline changes its mind about what belongs to the artist.
    static func unsteady(_ masks: [[Bool]]) -> String? {
        guard masks.count > 1 else { return nil }
        var sum = 0.0, least = 1.0, jump = 0.0
        for (a, b) in zip(masks, masks.dropFirst()) {
            var both = 0, any = 0, na = 0, nb = 0
            for i in 0..<min(a.count, b.count) { if a[i] { na += 1 }; if b[i] { nb += 1 }; if a[i] && b[i] { both += 1 }; if a[i] || b[i] { any += 1 } }
            let same = any == 0 ? 0 : Double(both) / Double(any)
            sum += same; least = min(least, same); jump = max(jump, Double(abs(na - nb)) / Double(max(1, a.count)))
        }
        let mean = sum / Double(masks.count - 1)
        if mean < 0.72 || least < 0.45 || jump > 0.14 { return String(format: "the outline jumps (%.2f alike, %.2f at worst, %.2f of the picture at once)", mean, least, jump) }
        return nil
    }

    /// How much of a part of the picture is cut out. Below the picture's edge counts as the edge.
    private static func covered(_ m: [Bool], _ x: Double, _ y: Double, _ width: Double, _ height: Double) -> Double {
        let x0 = max(0, min(w - 1, Int(x * Double(w)))), x1 = max(x0, min(w - 1, Int((x + width) * Double(w))))
        let y0 = max(0, min(h - 1, Int(y * Double(h)))), y1 = max(y0, min(h - 1, Int((y + height) * Double(h))))
        var on = 0, n = 0
        for yy in y0...y1 { for xx in x0...x1 { n += 1; if m[yy * w + xx] { on += 1 } } }
        return Double(on) / Double(n)
    }
}
