import Foundation

// Where things are inside an mp4 on a server, from its first few kilobytes: a music video preview is 20 MB, but its key pictures (about 20, one
// at every cut) are 1 MB together and say which seconds are worth fetching. ArtistLoop.swift uses it; tested without a phone: tests/clip-check.swift.
struct ClipParts {
    struct Sample { let time: Double; let offset: Int; let size: Int; let key: Bool }   // time as it is shown, in seconds
    let samples: [Sample]   // the video track, in the order of the file
    var keys: [Sample] { samples.filter(\.key) }

    /// How many bytes from the start hold the whole index; nil: it isn't at the start.
    static func head(_ d: Data) -> Int? {
        let b = Bytes(d); var at = 0
        while let (kind, _, end) = b.box(at, Int.max) { if kind == "moov" { return end }; if kind == "mdat" { return nil }; at = end }
        return nil
    }
    init?(_ d: Data) {
        let b = Bytes(d); var at = 0, found: [Sample]?
        while found == nil, let (kind, from, end) = b.box(at, d.count) { if kind == "moov", end <= d.count { found = Self.video(b, from, end) }; at = end }
        guard let found, !found.isEmpty else { return nil }; samples = found
    }
    /// The bytes that are needed to play from `from` to `to`: from the key picture before it, and a little more at the end, because pictures refer to later ones.
    func bytes(from: Double, to: Double) -> Range<Int>? {
        guard let a = samples.lastIndex(where: { $0.key && $0.time <= from + 0.01 }) ?? samples.firstIndex(where: \.key) else { return nil }
        let b = samples[a...].lastIndex { $0.time <= to + 0.3 } ?? a, part = samples[a...max(a, b)]
        return (part.map(\.offset).min() ?? 0)..<(part.map { $0.offset + $0.size }.max() ?? 0)
    }

    private struct Bytes {
        let d: [UInt8]; init(_ x: Data) { d = [UInt8](x) }
        func int(_ at: Int, _ n: Int = 4) -> Int { guard at >= 0, at + n <= d.count else { return 0 }; return d[at..<(at + n)].reduce(0) { ($0 & 0xff_ffff_ffff_ffff) << 8 | Int($1) } }
        func box(_ at: Int, _ limit: Int) -> (kind: String, from: Int, end: Int)? {
            guard at + 8 <= d.count, at + 8 <= limit else { return nil }
            var size = int(at), from = at + 8; if size == 1 { size = int(at + 8, 8); from = at + 16 }
            guard size >= from - at, size < 1 << 40 else { return nil }
            return (String(decoding: d[(at + 4)..<(at + 8)], as: UTF8.self), from, at + size)
        }
        func inside(_ from: Int, _ end: Int, _ path: [String]) -> (from: Int, end: Int)? {
            guard let want = path.first else { return (from, end) }
            var at = from; while let x = box(at, end) { if x.kind == want { return inside(x.from, min(x.end, end), Array(path.dropFirst())) }; at = x.end }
            return nil
        }
    }
    private static func video(_ b: Bytes, _ from: Int, _ end: Int) -> [Sample]? {
        var at = from
        while let t = b.box(at, end) {
            at = t.end; guard t.kind == "trak", let media = b.inside(t.from, t.end, ["mdia"]), let h = b.inside(media.from, media.end, ["hdlr"]), b.int(h.from + 8) == 0x76696465,
                  let md = b.inside(media.from, media.end, ["mdhd"]), let table = b.inside(media.from, media.end, ["minf", "stbl"]) else { continue }
            let scale = Double(max(1, b.int(md.from + (b.int(md.from, 1) == 1 ? 20 : 12))))
            let part = { (k: String) in b.inside(table.from, table.end, [k]) }
            guard let sz = part("stsz"), let sc = part("stsc"), let tt = part("stts"), let co = part("stco") ?? part("co64") else { return nil }
            let wide = part("stco") == nil ? 8 : 4, count = b.int(sz.from + 8), same = b.int(sz.from + 4); guard count > 0, count < 200_000, same > 0 || sz.from + 12 + count * 4 <= sz.end else { return nil }
            func runs(_ x: (from: Int, end: Int)?) -> [Int] {   // stts, ctts: how many samples share a value
                guard let x else { return [] }; var l = [Int](); l.reserveCapacity(count)
                for i in 0..<min(b.int(x.from + 4), (x.end - x.from - 8) / 8) { let v = Int(Int32(truncatingIfNeeded: b.int(x.from + 12 + i * 8))); for _ in 0..<min(b.int(x.from + 8 + i * 8), count - l.count) { l.append(v) } }
                return l
            }
            let long = runs(tt), later = runs(part("ctts")); guard long.count == count else { return nil }
            let keys: Set<Int>? = part("stss").map { s in Set((0..<min(b.int(s.from + 4), (s.end - s.from - 8) / 4)).map { b.int(s.from + 8 + $0 * 4) - 1 }) }
            var shift = 0   // where the edit list starts the track
            if let e = b.inside(t.from, t.end, ["edts", "elst"]), b.int(e.from + 4) >= 1 { let v = b.int(e.from, 1) == 1, m = v ? b.int(e.from + 16, 8) : Int(Int32(truncatingIfNeeded: b.int(e.from + 12))); if m > 0 { shift = m } }
            var l = [Sample](), clock = 0, chunk = 0, row = 0; let rows = min(b.int(sc.from + 4), (sc.end - sc.from - 8) / 12), chunks = min(b.int(co.from + 4), (co.end - co.from - 8) / wide)
            guard rows > 0 else { return nil }
            while chunk < chunks, l.count < count {
                while row + 1 < rows, b.int(sc.from + 8 + (row + 1) * 12) <= chunk + 1 { row += 1 }
                var offset = b.int(co.from + 8 + chunk * wide, wide)
                for _ in 0..<b.int(sc.from + 12 + row * 12) where l.count < count {
                    let i = l.count, size = same > 0 ? same : b.int(sz.from + 12 + i * 4)
                    l.append(Sample(time: Double(clock + (i < later.count ? later[i] : 0) - shift) / scale, offset: offset, size: size, key: keys?.contains(i) ?? true)); clock += long[i]; offset += size
                }
                chunk += 1
            }
            return l.count == count ? l : nil
        }
        return nil
    }
}
