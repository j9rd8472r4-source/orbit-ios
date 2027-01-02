// Which shots make sense as an artist's moving picture (Orbit/ClipCheck.swift):
// and whether two faces are the same person (Orbit/FaceMatch.swift)
//   swiftc Orbit/ClipCheck.swift Orbit/FaceMatch.swift Orbit/ClipParts.swift Orbit/ArtistPhotos.swift tests/clip-check.swift -parse-as-library -o /tmp/clip-check && /tmp/clip-check
// which seconds of a video are worth fetching (Orbit/ClipParts.swift), and where photos are online (Orbit/ArtistPhotos.swift)
import Foundation
@main struct Test {
    typealias Face = (x: Double, y: Double, width: Double, height: Double)
    /// A head with shoulders under it. quilt: how far the cut-out reaches to the sides below the head.
    static func look(_ f: Face, body: Bool = true, quilt: Double = 0, seen: Bool = true) -> ClipCheck.Look {
        var m = [Bool](repeating: false, count: ClipCheck.w * ClipCheck.h)
        for y in 0..<ClipCheck.h { for x in 0..<ClipCheck.w {
            let u = (Double(x) + 0.5) / Double(ClipCheck.w), v = (Double(y) + 0.5) / Double(ClipCheck.h), cx = f.x + f.width / 2, far = abs(u - cx)
            let round = min(1, max(0, (v - f.y + f.height * 0.25) / (f.height * 0.5))), head = far < f.width * 0.65 * (round * (2 - round)).squareRoot() && v > f.y - f.height * 0.25 && v < f.y + f.height * 1.05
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
        m = plain.mask; for y in 0..<14 { for x in 0..<48 { m[y * ClipCheck.w + x] = y >= 5 && abs(x - 24) < 8 } }; one("a head cut off flat", false, .init(mask: m, face: plain.face))
        var sharp = [UInt8](), soft = [UInt8](); for i in 0..<10000 { let x: Int = i % 100, y: Int = i / 100; sharp.append((x / 20 + y / 20) % 2 == 0 ? 40 : 160); let v: Double = sin(Double(x) / 16); soft.append(UInt8(100 + 60 * v)) }
        say("a helmet is sharp, a smear is not", !ClipCheck.blurred(sharp, 100) && ClipCheck.blurred(soft, 100))
        one("two people", false, .init(mask: plain.mask, face: plain.face, crowd: true)); one("close, hair off the top", true, look((0.3, 0.1, 0.4, 0.72)))
        // the same pattern, as it is and enlarged twice
        func wave(_ k: Double) -> [UInt8] { (0..<10000).map { i in let x = Double(i % 100) / k, y = Double(i / 100) / k; return UInt8(128 + 60 * sin(x * 1.1) * cos(y * 0.9) + 50 * sin(x * 0.2)) } }
        say("an enlarged face is less crisp", ClipCheck.crisp(wave(1), 100) > 0.33 && ClipCheck.crisp(wave(3), 100) < 0.28)
        say("a crisp face that is surely them is great, a soft one isn't", ClipCheck.score(crisp: 0.36, tall: 0.5, like: 0.6, light: 140) >= ClipCheck.great && ClipCheck.score(crisp: 0.275, tall: 0.38, like: 0.5, light: 120) < ClipCheck.great && ClipCheck.score(crisp: 0.4, tall: 0.6, like: 0.55, light: 200, bright: 40) < ClipCheck.great)
        expect("fading out", false, (0..<14).map { var l = look((0.4, 0.24, 0.2, 0.36)); l.bright = 120 - Double($0) * 9; return l })
        // faces as directions: the artist points one way, a guest another
        func face(_ angle: Float) -> FaceMatch.Print { [cos(angle), sin(angle)] }
        let known = FaceMatch.known(own: [], others: [[face(0)], [face(0.3), face(1.8)], [], [face(4)], [face(0.15)]])
        say("without their own photo, only a face that comes back counts", known.count == 3 && FaceMatch.best(face(0.1), known) > 0.9 && FaceMatch.best(face(1.8), known) < FaceMatch.same)
        say("a stranger in two videos is not them", FaceMatch.known(own: [], others: [[face(0)], [face(0.1)], [face(2)]]).isEmpty)
        say("their own photo always counts, a stranger beside them on a cover doesn't", FaceMatch.known(own: [face(0)], others: [[face(0.2), face(2)]]).count == 2)
        let co = cos(0.3), si = sin(0.3); var turned = [(Double, Double)]()
        for p in FaceMatch.spots { let x: Double = p.0 * co - p.1 * si, y: Double = p.0 * si + p.1 * co; turned.append((200 + 3 * x, 50 + 3 * y)) }
        var off = 1.0; if let m = FaceMatch.fit(turned) { off = 0; for (p, t) in zip(turned, FaceMatch.spots) { let x: Double = m.a * p.0 - m.b * p.1 + m.c, y: Double = m.b * p.0 + m.a * p.1 + m.d; off = max(off, abs(x - t.0), abs(y - t.1)) } }
        say("a turned, larger face lands on its place", off < 0.001)
        // a small mp4 index: 6 pictures a second apart from byte 1000 on, 100 bytes each, two to a chunk, a key picture every third
        func n(_ v: Int) -> [UInt8] { [UInt8(v >> 24 & 255), UInt8(v >> 16 & 255), UInt8(v >> 8 & 255), UInt8(v & 255)] }
        func box(_ k: String, _ b: [UInt8]) -> [UInt8] { n(b.count + 8) + Array(k.utf8) + b }
        func list(_ l: [Int]) -> [UInt8] { l.flatMap(n) }
        let stbl = box("stbl", box("stts", list([0, 1, 6, 600])) + box("ctts", list([0, 1, 6, 300])) + box("stss", list([0, 2, 1, 4])) + box("stsz", list([0, 100, 6])) + box("stsc", list([0, 1, 1, 2, 1])) + box("stco", list([0, 3, 1000, 2000, 3000])))
        let trak = box("trak", box("edts", box("elst", list([0, 1, 3600, 300, 65536]))) + box("mdia", box("mdhd", list([0, 0, 0, 600, 3600, 0])) + box("hdlr", list([0, 0]) + Array("vide".utf8) + list([0, 0, 0])) + box("minf", stbl)))
        let start = Data(box("ftyp", list([0, 0])) + box("moov", trak)), mp4 = start + Data(n(5000)) + Data("mdat".utf8)
        let index = ClipParts(mp4)
        say("the index of a video", ClipParts.head(mp4) == start.count && index?.samples.count == 6 && index?.keys.map(\.time) == [0, 3] && index?.keys.map(\.offset) == [1000, 2100] && index?.samples.last?.offset == 3100)
        say("the bytes for a few seconds start at a key picture", index?.bytes(from: 3.5, to: 4) == 2100..<3100 && index?.bytes(from: 0, to: 1) == 1000..<1200)
        say("half an index is no index", ClipParts(start.prefix(start.count - 40)) == nil && ClipParts(Data("<html>nothing here</html>".utf8)) == nil)
        let dark = [UInt8](repeating: 0, count: 1152), day = [UInt8](repeating: 200, count: 1152)
        let w = ClipCheck.windows([(0, dark, 0), (2, day, 0.5), (4, day, 0.8), (6, day, 0.2), (12, dark, 0.4), (12.5, day, 0.9)], end: 13)
        say("seconds worth fetching: one scene, round its best picture", w.count == 1 && ClipCheck.windows([(0, dark, 0), (3, day, -1)], end: 9).map(\.score) == [0.05] && w[0].from == 2 && w[0].to == 7.5 && w[0].score == 0.8)
        let art = { (u: String) in "{\"artwork\":{\"dictionary\":{\"url\":\"https://is1-ssl.mzstatic.com/\(u)/{w}x{h}{c}.{f}\"}}}" }
        let page = "<script type=\"application/json\" id=\"serialized-server-data\">{\"data\":[{\"data\":{\"sections\":[{\"id\":\"a.ArtistDetailHeader-X\",\"items\":[\(art("me"))]},{\"id\":\"a.Albums-X\",\"items\":[\(art("album"))]},{\"id\":\"a.MusicVideos-X\",\"items\":[\(art("video")),\(art("me"))]},{\"id\":\"a.SimilarArtists-X\",\"items\":[\(art("other"))]}]}}]}</script>"
        say("their photos on Apple Music, nobody else's", ArtistPhotos.apple(page) == [.init(url: "https://is1-ssl.mzstatic.com/me/2400x2400bb.jpg", own: true), .init(url: "https://is1-ssl.mzstatic.com/video/1600x1600bb.jpg", own: false)] && ArtistPhotos.apple("<html>").isEmpty)
        let dz = Data("{\"data\":[{\"name\":\"Nova\",\"nb_fan\":3,\"picture_xl\":\"https://x/artist/a/1000x1000-0.jpg\"},{\"name\":\"Nova\",\"nb_fan\":900,\"picture_xl\":\"https://x/artist/b/1000x1000-0.jpg\"},{\"name\":\"Nova Band\",\"nb_fan\":5000,\"picture_xl\":\"https://x/artist/c/1000x1000-0.jpg\"}]}".utf8)
        say("on Deezer, the known one of that name", ArtistPhotos.deezer(dz) { $0 == "Nova" }?.url == "https://x/artist/b/1200x1200-0.jpg" && ArtistPhotos.deezer(Data("{\"data\":[{\"name\":\"Nova\",\"picture_xl\":\"https://x/images/artist//1000x1000.jpg\"}]}".utf8)) { _ in true } == nil)
        let clip = { (k: String, n: String) in "\"\(k)\":{\"previewFrame\":{\"url\":\"https://is1-ssl.mzstatic.com/\(n)/{w}x{h}{c}.{f}\"},\"video\":\"https://mvod.itunes.apple.com/\(n).m3u8\"}" }
        let moving = { (id: String, place: String, l: String) in "<script id=\"serialized-server-data\">{\"data\":[{\"data\":{\"sections\":[{\"id\":\"\(id)\",\"items\":[{\"\(place)\":{\"dictionary\":{\(l)}}}]},{\"id\":\"a.ArtistSingles-X\",\"items\":[{\"contentDescriptor\":{\"url\":\"https://music.apple.com/au/album/b/2\"}}]},{\"id\":\"a.Albums-X\",\"items\":[{\"contentDescriptor\":{\"url\":\"https://music.apple.com/au/album/a/1\"}},{\"contentDescriptor\":{\"url\":\"https://elsewhere.com/album/c/3\"}}]}]}}]}</script>" }
        let hers = moving("a.ArtistDetailHeader-X", "videoArtwork", clip("motionArtistSquare1x1", "her")), album = moving("album-detail-header-1", "videoArtwork", clip("motionDetailSquare", "cover"))
        say("the artist's own video at Apple", ArtistPhotos.scene(hers) == .init(still: "https://is1-ssl.mzstatic.com/her/1200x1200bb.jpg", list: "https://mvod.itunes.apple.com/her.m3u8") && ArtistPhotos.scene(page) == nil && ArtistPhotos.scene(hers, album: true) == nil)
        say("else the moving cover of an album, albums first", ArtistPhotos.scene(album, album: true)?.cover == true && ArtistPhotos.albums(hers) == ["https://music.apple.com/au/album/a/1", "https://music.apple.com/au/album/b/2"])
        say("their number from the search page", ArtistPhotos.number("href=\"https://music.apple.com/au/artist/nova-band/7\" https://music.apple.com/au/artist/ad%C3%A8le-nova/42\"") { $0 == "adèle-nova" } == 42)
        let m3 = "#EXTM3U\n" + [(480, 900_000, "SDR"), (768, 2_000_000, "SDR"), (1080, 4_000_000, "SDR"), (1080, 12_000_000, "SDR"), (1080, 5_000_000, "PQ"), (2160, 20_000_000, "SDR")].map { "#EXT-X-STREAM-INF:BANDWIDTH=99999999,AVERAGE-BANDWIDTH=\($0.1),CODECS=\"hvc1.2.4,x\",RESOLUTION=\($0.0)x\($0.0),VIDEO-RANGE=\($0.2)\nv\($0.0)-\($0.1)-\($0.2).m3u8" }.joined(separator: "\n"), base = URL(string: "https://mvod.itunes.apple.com/x/all.m3u8")!
        say("its stream: as sharp as the screen needs, a smaller one on mobile data", ArtistPhotos.stream(m3, base, need: 1200) == "https://mvod.itunes.apple.com/x/v1080-4000000-SDR.m3u8" && ArtistPhotos.stream(m3, base, need: 800)?.contains("v768") == true && ArtistPhotos.stream(m3, base, need: 100)?.contains("v480") == true && ArtistPhotos.stream("nothing", base, need: 800) == nil)
        let cut = "#EXTM3U\n#EXT-X-MAP:URI=\"v.mp4\",BYTERANGE=\"700@0\"\n#EXTINF:3.004,\n#EXT-X-BYTERANGE:9000@700\nv.mp4\n#EXTINF:4,\n#EXT-X-BYTERANGE:8000@9700\nv.mp4\n", op = ArtistPhotos.opener(cut, base)
        say("its opener: the description and the first piece", op?.url == "https://mvod.itunes.apple.com/x/v.mp4" && op?.end == 9699 && op?.seconds == 3.004 && ArtistPhotos.opener("#EXT-X-KEY:METHOD=SAMPLE-AES\n" + cut, base) == nil && ArtistPhotos.opener(cut.replacingOccurrences(of: "9000@700", with: "9000@900"), base) == nil)
        let whole = (try? Data(contentsOf: URL(fileURLWithPath: "tests/opener.mp4"))) ?? Data(), own = ArtistPhotos.unclock(whole, seconds: 2)
        say("which starts at nothing, not at ten seconds", own?.count == whole.count && own != whole && ArtistPhotos.unclock(whole.dropLast(40), seconds: 2) == nil && ArtistPhotos.unclock(Data([1, 2, 3]), seconds: 2) == nil); if let own { try? own.write(to: URL(fileURLWithPath: "/tmp/own.mp4")) }
        for f in CommandLine.arguments.dropFirst() { let h = (try? String(contentsOfFile: f, encoding: .utf8)) ?? ""; print("  ", f, ArtistPhotos.scene(h) ?? "no video", ArtistPhotos.scene(h, album: true)?.still ?? "no cover", ArtistPhotos.albums(h).count, "albums") }   // real pages, saved
        let eyes = (0..<(200 * 240)).map { i -> UInt8 in let x = i % 200, y = i / 200; return (abs(y - 90) < 8 && (abs(x - 60) < 20 || abs(x - 140) < 20)) || (abs(y - 180) < 5 && abs(x - 100) < 35) ? 40 : 180 }
        var r = SystemRandomNumberGenerator(); let smear = (0..<(200 * 240)).map { i in UInt8(max(0, min(255, 120 + 60 * sin(Double(i % 200) / 40) + 30 * cos(Double(i / 200) / 50) + Double.random(in: -6...6, using: &r)))) }
        say("a smear with grain over it is no sharp face", ClipCheck.detail(eyes, 200) > 1 && ClipCheck.detail(smear, 200) < 0.5)
        say("a small hole in the forehead", ClipCheck.holed(400, 300, (0.3, 0.2, 0.3, 0.5)) { abs($0 - 180) < 14 && abs($1 - 95) < 14 ? 0 : 255 } && !ClipCheck.holed(400, 300, (0.3, 0.2, 0.3, 0.5)) { x, _ in x < 145 ? 0 : 255 })
        if bad > 0 { fatalError("\(bad) failed") }
    }
}
