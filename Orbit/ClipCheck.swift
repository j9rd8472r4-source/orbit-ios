import Foundation

// Whether a shot of a music video makes sense as an artist's moving picture (ArtistLoop.swift): one person, upright, the whole head in
// the picture, shoulders under it, and cut out the same way all along. A shot of somebody under a blanket, whose outline keeps
// gaining and losing the blanket, is not one. Only numbers in here, so it is tested without a phone: tests/clip-check.swift.
struct ClipCheck {
    static let w = 48, h = 36
    struct Look {
        let mask: [Bool]                                                       // w x h, row by row from the top: what was cut out
        let face: (x: Double, y: Double, width: Double, height: Double)?       // 0 to 1 from the top left; nil: none, not upright, or turned away
        var crowd = false                                                      // somebody else's face beside theirs
        var bright = 0.0                                                       // of the face, 0 to 255; 0: not known
    }

    /// What is wrong with one picture, cut out. nil: one person, all of the face, in one piece. Hair or a hat may run off the top.
    static func flaw(_ l: Look) -> String? {
        if l.crowd { return "somebody beside them" }
        if let f = l.face {
            if f.y < f.height * 0.04 || f.y + f.height > 0.97 || f.x < 0 || f.x + f.width > 1 { return "the face leaves the picture" }
            if covered(l.mask, f.x + f.width * 0.12, f.y + f.height * 0.08, f.width * 0.76, f.height * 0.84) < 0.95 { return "holes in the face" }
            // cut out up to the top edge, away from the head: a statue, a lamp, a wall
            let far = (0..<w).filter { x in l.mask[w + x] && abs((Double(x) + 0.5) / Double(w) - f.x - f.width / 2) > f.width * 1.2 }.count
            if f.y > 0.12, far >= 2 { return beside }
            if f.y + f.height * 1.1 < 0.9, covered(l.mask, f.x + f.width * 0.15, f.y + f.height * 1.1, f.width * 0.7, f.height * 0.4) < 0.6 { return "nothing under the head" }
        }
        if whole(l.mask) < 0.93 { return "loose pieces" }
        if l.face != nil, flat(l.mask) { return "a head cut off flat" }
        return ragged(l.mask) > 7.5 ? "a ragged outline" : nil
    }
    static let beside = "something beside them"
    static let least = 5   // looks in a row, so a bit more than a second, which then plays there and back
    /// Looks a quarter of a second apart: the longest part of the shot with nothing wrong in it, or what is wrong.
    static func clean(_ looks: [Look]) -> (run: Range<Int>, why: String?) {
        let usual = middle(looks.map(\.bright).filter { $0 > 0 })
        let wrong = looks.map { l in flaw(l) ?? (l.bright > 0 && (l.bright < usual * 0.72 || l.bright > usual * 1.4) ? "the light fades" : nil) }   // the picture fades in or into the next one
        func fine(_ i: Int) -> Bool {   // turned away for one look is fine in the middle
            wrong[i] == nil && (looks[i].face != nil || (i > 0 && i + 1 < looks.count && looks[i - 1].face != nil && looks[i + 1].face != nil))
        }
        var best = 0..<0, from = 0
        for i in 0...looks.count {
            let goes = i < looks.count && fine(i)
            if goes, i > from, steady(looks[i - 1].mask, looks[i].mask) { continue }
            if i > from {
                var a = from, b = i; while a < b, looks[a].face == nil { a += 1 }; while b > a, looks[b - 1].face == nil { b -= 1 }
                if b - a > best.count { best = a..<b }
            }
            from = goes ? i : i + 1
        }
        if best.count >= least { if let why = unsteady(looks[best].map(\.mask)) { return (best, why) }; return (best, nil) }
        var n = [String: Int](); for i in looks.indices { if let w = wrong[i] ?? (looks[i].face == nil ? "no upright face" : nil) { n[w, default: 0] += 1 } }
        let most = n.max { ($0.value, $1.key) < ($1.value, $0.key) }
        return (best, (most.map { "\($0.key) (\($0.value) of \(looks.count))" } ?? "the outline jumps") + ", \(best.count) good in a row")
    }
    /// Key pictures (time, 32 x 36 greys, how good; 0: nobody to be seen, -1: no good) to seconds worth fetching: pictures of one scene belong together, at most 5.5 s round the best of them.
    static func windows(_ l: [(t: Double, small: [UInt8], score: Double)], end: Double) -> [(score: Double, from: Double, to: Double)] {
        var out = [(score: Double, from: Double, to: Double)](), i = 0
        func apart(_ a: [UInt8], _ b: [UInt8]) -> Double { Double(zip(a, b).reduce(0) { $0 + abs(Int($1.0) - Int($1.1)) }) / Double(max(1, a.count)) / 255 }
        while i < l.count {
            var j = i; while j + 1 < l.count, apart(l[j].small, l[j + 1].small) < 0.13 { j += 1 }
            let best = l[i...j].max { $0.score < $1.score }!; var from = l[i].t, to = j + 1 < l.count ? l[j + 1].t : end
            if to - from > 5 { from = l[i...j].last { $0.t <= best.t - 1.2 }?.t ?? from; to = min(to, from + 5.5) }
            if best.score > 0, to - from > 1.3 { out.append((best.score, from, to)) } else if best.score == 0, to - from > 2.5 { out.append((0.05, from, to)) }   // nobody in the first picture of a long scene: perhaps they come in
            i = j + 1
        }
        return out
    }
    /// nil when the whole shot is good, give or take its ends.
    static func problem(_ looks: [Look]) -> String? {
        let c = clean(looks); return c.why ?? (Double(c.run.count) < Double(looks.count) * 0.85 ? "only \(c.run.count) of \(looks.count) are good" : nil)
    }
    private static func steady(_ a: [Bool], _ b: [Bool]) -> Bool {
        var both = 0, any = 0, na = 0, nb = 0
        for i in 0..<min(a.count, b.count) { if a[i] { na += 1 }; if b[i] { nb += 1 }; if a[i] && b[i] { both += 1 }; if a[i] || b[i] { any += 1 } }
        return any > 0 && Double(both) / Double(any) >= 0.5 && Double(abs(na - nb)) / Double(a.count) <= 0.12
    }
    /// The head ends in a straight line with room above it: the video itself cuts it off there. A real head is round.
    private static func flat(_ m: [Bool]) -> Bool {
        let wide = (0..<h).map { y in (0..<w).reduce(0) { $0 + (m[y * w + $1] ? 1 : 0) } }
        guard let top = wide.firstIndex(where: { $0 > 1 }), top > 0, top + 8 < h, let most = wide[top...(top + 7)].max(), most >= 8 else { return false }
        return Double(wide[top + 1]) >= 0.85 * Double(most)
    }
    /// How much of what was cut out hangs together in its largest piece.
    private static func whole(_ m: [Bool]) -> Double {
        var left = m, most = 0, all = 0
        for s in left.indices where left[s] {
            var todo = [s], n = 0; left[s] = false
            while let i = todo.popLast() {
                n += 1; let x = i % w
                for (j, ok) in [(i - 1, x > 0), (i + 1, x < w - 1), (i - w, i >= w), (i + w, i + w < left.count)] where ok && left[j] { left[j] = false; todo.append(j) }
            }
            most = max(most, n); all += n
        }
        return all == 0 ? 0 : Double(most) / Double(all)
    }

    /// The length of the outline for its size: a person is 3 to 6, a cut-out that took bits of a chair with it 8 and more.
    private static func ragged(_ m: [Bool]) -> Double {
        var edge = 0; for i in m.indices { if i % w < w - 1, m[i] != m[i + 1] { edge += 1 }; if i + w < m.count, m[i] != m[i + w] { edge += 1 } }
        return Double(edge) / Double(max(1, m.reduce(0) { $0 + ($1 ? 1 : 0) })).squareRoot()
    }

    /// How good a shot is that passed, 0 to 1: crisp, surely them, close, and with light on it. A face in the shade loses a lot, but is better than nobody. From `great` on there is no need to look further.
    static let great = 0.7
    static let fair = 0.7   // below this a good photo is better than the video: next to a sharp photo a dim or pale shot looks poor
    static func score(crisp: Double, tall: Double, like: Double, light: Double, bright: Double = 128) -> Double {
        func part(_ x: Double, _ from: Double, _ to: Double) -> Double { min(1, max(0, (x - from) / (to - from))) }
        return 0.35 * part(crisp, 0.27, 0.34) + 0.2 * part(tall, 0.2, 0.5) + 0.3 * part(like, 0.36, 0.6) + 0.15 * part(light, 60, 140) - (bright < 45 ? 0.5 : bright < 60 ? 0.3 : 0)
    }
    /// More than 3 in 100 points of the middle of the face were not cut out. Only the middle: beside a cheek turned away there is background, which is no hole.
    static func holed(_ w: Int, _ h: Int, _ f: (x: Double, y: Double, width: Double, height: Double), _ mask: (Int, Int) -> UInt8) -> Bool {
        let cx = (f.x + f.width / 2) * Double(w), cy = (f.y + f.height / 2) * Double(h), rx = f.width * 0.3 * Double(w), ry = f.height * 0.36 * Double(h); guard rx > 2, ry > 2 else { return false }
        var n = 0, out = 0
        for y in stride(from: max(0, Int(cy - ry)), to: min(h, Int(cy + ry) + 1), by: 2) { for x in stride(from: max(0, Int(cx - rx)), to: min(w, Int(cx + rx) + 1), by: 2) {
            let a = (Double(x) - cx) / rx, b = (Double(y) - cy) / ry; if a * a + b * b < 1 { n += 1; if mask(x, y) < 128 { out += 1 } }
        } }
        return Double(out) > Double(n) * 0.03
    }
    /// Blurred with grain over it is sharp point by point, but there is nothing to see in a face 120 rows high: about 1 to 3 with eyes in it, 0.35 for a smear.
    static func detail(_ g: [UInt8], _ width: Int) -> Double {
        let height = width > 0 ? g.count / width : 0, s = max(1, Double(height) / 120), W = Int(Double(width) / s), H = Int(Double(height) / s); guard W >= 12, H >= 12 else { return 9 }
        var o = [Double](repeating: 0, count: W * H)
        for y in 0..<H { for x in 0..<W {
            var a = 0, n = 0; for j in Int(Double(y) * s)..<min(height, Int(Double(y + 1) * s)) { for i in Int(Double(x) * s)..<min(width, Int(Double(x + 1) * s)) { a += Int(g[j * width + i]); n += 1 } }
            o[y * W + x] = Double(a) / Double(max(1, n))
        } }
        var l = [Double](); for y in 1..<(H - 1) { for x in 1..<(W - 1) { let i = y * W + x, near: Double = o[i - 1] + o[i + 1] + o[i - W] + o[i + W]; l.append(abs(o[i] * 4 - near)) } }
        l.sort(); let m = o.reduce(0, +) / Double(o.count), sd = (o.reduce(0) { $0 + ($1 - m) * ($1 - m) } / Double(o.count)).squareRoot()
        return l[Int(Double(l.count) * 0.98)] / max(1, sd)
    }
    static func middle(_ l: [Double]) -> Double { l.isEmpty ? 0 : l.sorted()[l.count / 2] }
    /// How bright the lighter parts of the face itself are, without hair and background.
    static func bright(_ g: [UInt8], _ width: Int) -> Double {
        let height = width > 0 ? g.count / width : 0; guard width > 8, height > 8 else { return 128 }
        var l = [UInt8](); for y in (height * 15 / 100)..<(height * 85 / 100) { l += g[(y * width + width / 5)..<(y * width + width * 4 / 5)] }
        l.sort(); return Double(l[l.count * 3 / 4])
    }
    /// From dark to light in a face, without the outermost points.
    static func light(_ g: [UInt8]) -> Double { let s = g.sorted(); return s.count < 20 ? 0 : Double(s[s.count * 19 / 20]) - Double(s[s.count / 20]) }

    /// How crisp a face is at the size it is shown: change from one point to the next against change over four points. 0.25: a blur, over 0.33: crisp.
    static func crisp(_ g: [UInt8], _ width: Int) -> Double {
        let height = width > 0 ? g.count / width : 0; guard width > 8, height > 8 else { return 0 }
        func step(_ k: Int) -> Double {
            var a = 0, b = 0
            for y in 0..<height { for x in 0..<(width - k) { a += abs(Int(g[y * width + x + k]) - Int(g[y * width + x])) } }
            for y in 0..<(height - k) { for x in 0..<width { b += abs(Int(g[(y + k) * width + x]) - Int(g[y * width + x])) } }
            return Double(a) / Double(height * (width - k)) + Double(b) / Double((height - k) * width)
        }
        return step(1) / max(0.1, step(4))
    }

    /// A picture without a single clear edge in it, for pictures where no face was found.
    static func blurred(_ g: [UInt8], _ width: Int) -> Bool {
        let height = width > 0 ? g.count / width : 0; guard width > 8, height > 8 else { return true }
        var clear = 0, n = 0
        for y in 0..<(height - 2) { for x in 0..<(width - 2) { let v = Int(g[y * width + x]); n += 2; if abs(Int(g[y * width + x + 2]) - v) > 18 { clear += 1 }; if abs(Int(g[(y + 2) * width + x]) - v) > 18 { clear += 1 } } }
        return Double(clear) < 0.015 * Double(n)
    }

    /// The face in a few greys, one list per look: a veil over it, or too dark to see who it is? nil when it can be seen.
    static func hidden(_ faces: [[UInt8]]) -> String? {
        let l = faces.filter { $0.count >= 20 }.map { f -> (low: Int, high: Int) in let s = f.sorted(); return (Int(s[s.count / 20]), Int(s[s.count * 19 / 20])) }
        guard !l.isEmpty else { return nil }
        let low = l.map(\.low).sorted()[l.count / 2], high = l.map(\.high).sorted()[l.count / 2]
        if high < 70 { return "too dark to see them" }
        return low > 100 && high - low < 120 ? "a haze over the face" : nil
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
