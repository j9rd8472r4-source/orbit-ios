// Which shots make sense as an artist's moving picture (Orbit/ClipCheck.swift):
// and whether two faces are the same person (Orbit/FaceMatch.swift)
//   swiftc Orbit/ClipCheck.swift Orbit/FaceMatch.swift tests/clip-check.swift -parse-as-library -o /tmp/clip-check && /tmp/clip-check
import Foundation
@main struct Test {
    typealias Face = (x: Double, y: Double, width: Double, height: Double)
    /// A head with shoulders under it. quilt: how far the cut-out reaches to the sides below the head.
    static func look(_ f: Face, body: Bool = true, quilt: Double = 0, seen: Bool = true) -> ClipCheck.Look {
        var m = [Bool](repeating: false, count: ClipCheck.w * ClipCheck.h)
        for y in 0..<ClipCheck.h { for x in 0..<ClipCheck.w {
            let u = (Double(x) + 0.5) / Double(ClipCheck.w), v = (Double(y) + 0.5) / Double(ClipCheck.h), cx = f.x + f.width / 2, far = abs(u - cx)
            let head = far < f.width * 0.65 && v > f.y - f.height * 0.25 && v < f.y + f.height * 1.05
            m[y * ClipCheck.w + x] = head || (v >= f.y + f.height * 1.05 && ((body && far < f.width * 1.3) || far < quilt))
        } }
        return ClipCheck.Look(mask: m, face: seen ? f : nil)
    }
    static func main() {
        var bad = 0
        func expect(_ what: String, _ good: Bool, _ l: [ClipCheck.Look]) { let p = ClipCheck.problem(l); if (p == nil) != good { bad += 1; print("FAIL \(what): \(p ?? "taken")") } else { print("ok   \(what)\(p.map { " (\($0))" } ?? "")") } }
        func say(_ what: String, _ good: Bool) { if !good { bad += 1 }; print(good ? "ok  " : "FAIL", what) }
        func each(_ f: (Int) -> ClipCheck.Look) -> [ClipCheck.Look] { (0..<14).map(f) }
        expect("somebody singing", true, each { look((0.4 + 0.004 * Double($0 % 3), 0.24, 0.2, 0.36)) })
        expect("somebody dancing, turned away now and then", true, each { look((0.4 + 0.02 * Double($0 % 4), 0.24 + 0.01 * Double($0 % 3), 0.18, 0.32), seen: $0 % 5 != 0) })
        expect("a quilt that comes and goes", false, each { look((0.4, 0.24, 0.2, 0.36), body: $0 % 3 == 0, quilt: $0 % 3 == 0 ? 0.5 : 0) })
        expect("a quilt under a steady head", false, each { look((0.4, 0.24, 0.2, 0.3), quilt: $0 % 6 == 0 ? 0.5 : 0) })
        expect("a floating head", false, each { _ in look((0.4, 0.24, 0.2, 0.36), body: false) })
        expect("a head drifting off the top", false, each { look((0.4, 0.2 - 0.022 * Double($0), 0.2, 0.36)) })
        expect("hardly ever a face", false, each { look((0.4, 0.24, 0.2, 0.36), seen: $0 % 3 == 0) })
        func shade(_ a: Int, _ b: Int) -> [[UInt8]] { [[UInt8]](repeating: (0..<100).map { UInt8(a + (b - a) * $0 / 99) }, count: 5) }
        for (what, a, b, good) in [("a face in daylight", 30, 180, true), ("a pale face in soft light", 88, 178, true), ("a face in the evening", 9, 86, true), ("a face behind a white haze", 112, 220, false), ("a face in the dark", 16, 46, false)] {
            let p = ClipCheck.hidden(shade(a, b)); if (p == nil) != good { bad += 1 }; print((p == nil) == good ? "ok  " : "FAIL", what, p ?? "")
        }
        func one(_ what: String, _ good: Bool, _ l: ClipCheck.Look) { let p = ClipCheck.flaw(l); if (p == nil) != good { bad += 1 }; print((p == nil) == good ? "ok  " : "FAIL", what, p ?? "") }
        let plain = look((0.4, 0.24, 0.2, 0.36)); one("a photo of one person", true, plain)
        var m = plain.mask; for y in 2..<14 { for x in 2..<10 { m[y * ClipCheck.w + x] = true } }; one("somebody's hair beside them", false, .init(mask: m, face: plain.face))
        m = plain.mask; for y in 12..<17 { for x in 21..<25 { m[y * ClipCheck.w + x] = false } }; one("a hole in the face", false, .init(mask: m, face: plain.face))
        m = plain.mask; for y in 24..<36 { for x in 0..<48 where (x / 2 + y / 2) % 2 == 0 { m[y * ClipCheck.w + x] = true } }; one("bits of a chair", false, .init(mask: m, face: plain.face))
        m = plain.mask; for y in 0..<30 { for x in 2..<6 { m[y * ClipCheck.w + x] = true } }; for x in 2..<24 { m[28 * ClipCheck.w + x] = true }; one("a statue behind their shoulder", false, .init(mask: m, face: plain.face))
        one("two people", false, .init(mask: plain.mask, face: plain.face, crowd: true)); one("close, hair off the top", true, look((0.3, 0.1, 0.4, 0.72)))
        // the same pattern, as it is and enlarged twice
        func wave(_ k: Double) -> [UInt8] { (0..<10000).map { i in let x = Double(i % 100) / k, y = Double(i / 100) / k; return UInt8(128 + 60 * sin(x * 1.1) * cos(y * 0.9) + 50 * sin(x * 0.2)) } }
        say("an enlarged face is less crisp", ClipCheck.crisp(wave(1), 100) > 0.33 && ClipCheck.crisp(wave(3), 100) < 0.28)
        say("a crisp face that is surely them is great, a soft one isn't", ClipCheck.score(crisp: 0.36, tall: 0.5, like: 0.6, light: 140) >= ClipCheck.great && ClipCheck.score(crisp: 0.275, tall: 0.38, like: 0.5, light: 120) < ClipCheck.great && ClipCheck.score(crisp: 0.4, tall: 0.6, like: 0.55, light: 200, bright: 40) < ClipCheck.great)
        expect("fading out", false, (0..<14).map { var l = look((0.4, 0.24, 0.2, 0.36)); l.bright = 120 - Double($0) * 9; return l })
        // faces as directions: the artist points one way, a guest another
        func face(_ angle: Float) -> FaceMatch.Print { [cos(angle), sin(angle)] }
        let known = FaceMatch.known(own: [], others: [[face(0)], [face(0.3), face(1.8)], [], [face(4)]])
        say("without their own photo, only a face that comes back counts", known.count == 2 && FaceMatch.best(face(0.1), known) > 0.9 && FaceMatch.best(face(1.8), known) < FaceMatch.same)
        say("their own photo always counts, a stranger beside them on a cover doesn't", FaceMatch.known(own: [face(0)], others: [[face(0.2), face(2)]]).count == 2)
        let co = cos(0.3), si = sin(0.3); var turned = [(Double, Double)]()
        for p in FaceMatch.spots { let x: Double = p.0 * co - p.1 * si, y: Double = p.0 * si + p.1 * co; turned.append((200 + 3 * x, 50 + 3 * y)) }
        var off = 1.0; if let m = FaceMatch.fit(turned) { off = 0; for (p, t) in zip(turned, FaceMatch.spots) { let x: Double = m.a * p.0 - m.b * p.1 + m.c, y: Double = m.b * p.0 + m.a * p.1 + m.d; off = max(off, abs(x - t.0), abs(y - t.1)) } }
        say("a turned, larger face lands on its place", off < 0.001)
        if bad > 0 { fatalError("\(bad) failed") }
    }
}
