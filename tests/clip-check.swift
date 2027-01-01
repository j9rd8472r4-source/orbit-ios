// Which shots make sense as an artist's moving picture (Orbit/ClipCheck.swift):
//   swiftc Orbit/ClipCheck.swift tests/clip-check.swift -parse-as-library -o /tmp/clip-check && /tmp/clip-check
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
        func each(_ f: (Int) -> ClipCheck.Look) -> [ClipCheck.Look] { (0..<14).map(f) }
        expect("somebody singing", true, each { look((0.4 + 0.004 * Double($0 % 3), 0.24, 0.2, 0.36)) })
        expect("somebody dancing, turned away now and then", true, each { look((0.4 + 0.02 * Double($0 % 4), 0.24 + 0.01 * Double($0 % 3), 0.18, 0.32), seen: $0 % 5 != 0) })
        expect("a quilt that comes and goes", false, each { look((0.4, 0.24, 0.2, 0.36), body: $0 % 3 == 0, quilt: $0 % 3 == 0 ? 0.5 : 0) })
        expect("a quilt under a steady head", false, each { look((0.4, 0.24, 0.2, 0.3), quilt: $0 % 6 == 0 ? 0.5 : 0) })
        expect("a floating head", false, each { _ in look((0.4, 0.24, 0.2, 0.36), body: false) })
        expect("a head drifting off the top", false, each { look((0.4, 0.2 - 0.022 * Double($0), 0.2, 0.36)) })
        expect("hardly ever a face", false, each { look((0.4, 0.24, 0.2, 0.36), seen: $0 % 3 == 0) })
        if bad > 0 { fatalError("\(bad) failed") }
    }
}
