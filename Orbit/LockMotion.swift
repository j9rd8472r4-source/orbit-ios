import UIKit
import AVFoundation
import CoreText

// The Lock Screen lyrics (Orbit 6.3, "Print"). iOS 26 can show a short looping video as the song's tall (3:4) artwork
// behind the clock and the controls (MPMediaItemAnimatedArtwork). Orbit makes one clip per lyric line: an old computer
// prints the song's cover out of its own lyrics. What has played is the real picture, the rest is still letters, and the
// line being sung types itself out underneath.
// An early version drew 24 full pictures a second for every line, also with the app open, and the sound cut out. So:
// - Player.swift asks for clips only while Orbit is out of sight, one line ahead.
// - The background, the cover and the cover in letters are drawn once per song. A clip gets a new picture only when
//   letters are typed (at most 12 a second) and then 4 a second for the print head.
// - "log" draws one still picture per line. It also takes over in Low Power Mode, on a hot phone, or when clips are slow.
// Encoded with AVAssetWriter: H.264, or Motion-JPEG when a locked phone refuses the hardware encoder.
enum LockMotion {
    static let W = 900, H = 1200                       // drawn in 600 x 800 units, 1.5 px each

    struct Clip { let url: URL; let preview: UIImage }

    struct Assets {
        let page: CGImage?          // the background with the whole cover in letters
        let cover: CGImage?         // the real cover, at the size it is printed
        let accent: UIColor
    }

    static let dir: URL = {
        let d = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("lockmotion", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()
    static func clear(keeping prefix: String? = nil) {
        let files = (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)) ?? []
        for f in files where prefix == nil || !f.lastPathComponent.hasPrefix(prefix!) { try? FileManager.default.removeItem(at: f) }
    }

    // MARK: - the picture of the song, drawn once

    // One background cell is 800 / 284 units. An iPhone shows about the middle 369 of the 600 units across, all of it down.
    private static let gw = 213, gh = 284
    private static let scale = CGFloat(H) / 800
    private static let art = CGRect(x: 165, y: 168, width: 270, height: 270)   // below the clock
    private static let dot = 5.0                       // the blocks the picture arrives in
    private typealias RGB = SIMD3<Double>
    private static let bone = RGB(243, 239, 230), ink = RGB(13, 13, 12)
    private static func mix(_ a: RGB, _ b: RGB, _ k: Double) -> RGB { a + (b - a) * k }
    private static let bayer: [Double] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map { ($0 + 0.5) / 16 }
    private static func scatter(_ i: Double) -> Double { let v = abs(sin(i * 12.9898 + 4.1) * 43758.5453); return v - v.rounded(.down) }

    private static let n = 131                         // the cover is read as 131 x 131 dots
    private static func color(_ c: RGB) -> UIColor { UIColor(red: CGFloat(min(255, c.x) / 255), green: CGFloat(min(255, c.y) / 255), blue: CGFloat(min(255, c.z) / 255), alpha: 1) }
    private static func sample(_ cover: UIImage?) -> [UInt8] {
        var px = [UInt8](repeating: 0, count: n * n * 4)
        guard let cover else { return px }
        px.withUnsafeMutableBytes { raw in
            if let g = CGContext(data: raw.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
                g.translateBy(x: 0, y: CGFloat(n)); g.scaleBy(x: 1, y: -1)
                UIGraphicsPushContext(g); whole(cover, in: CGRect(x: 0, y: 0, width: n, height: n)); UIGraphicsPopContext()
            }
        }
        return px
    }
    private static func dotAt(_ px: [UInt8], _ x: Int, _ y: Int) -> RGB { let j = (y * n + x) * 4; return RGB(Double(px[j]), Double(px[j + 1]), Double(px[j + 2])) }
    /// The cover's own colour, light enough to read on black: its strong colours count most.
    private static func accent(_ px: [UInt8]) -> RGB {
        var sum = RGB(0, 0, 0), weight = 1e-6
        for y in 0..<n { for x in 0..<n { let p = dotAt(px, x, y), m = p.max(), s = (m - p.min()) / 255, w = s * s * m; sum += p * w; weight += w } }
        let mean = sum / weight, top = max(mean.max(), 1)
        let a = top < 20 ? RGB(255, 98, 64) : mean * (235 / top)
        return a.x * 0.3 + a.y * 0.59 + a.z * 0.11 < 110 ? mix(a, bone, 0.25) : a
    }
    /// The cover in letters: 48 across, 29 down, each in the colour of the picture behind it, lifted so it reads on black.
    private static func letters(_ px: [UInt8], _ words: String, in box: CGRect, _ g: CGContext) {
        let across = 48, down = 29, cw = box.width / 48, ch = box.height / 29, k = box.width / 270
        var text: [Character] = words.lowercased().prefix(6000).map { (q: Character) -> Character in q.isWhitespace ? "." : q }
        if text.isEmpty { text = Array("orbit.") }
        let small = font(12.4 * k)
        color(ink).setFill(); g.fill(box)
        for y in 0..<down { for x in 0..<across {
            let u0 = x * n / across, u1 = max(u0 + 1, (x + 1) * n / across), v0 = y * n / down, v1 = max(v0 + 1, (y + 1) * n / down)
            var c = RGB(0, 0, 0)
            for v in v0..<v1 { for u in u0..<u1 { c += dotAt(px, u, v) } }
            let share: Double = 1.3 / Double((u1 - u0) * (v1 - v0))
            c = c * share + RGB(62, 62, 62)
            let letter = String(text[(y * across + x) % text.count]) as NSString
            letter.draw(at: CGPoint(x: box.minX + CGFloat(x) * cw, y: box.minY + CGFloat(y) * ch - 1.4 * k), withAttributes: [.font: small, .foregroundColor: color(c)])
        } }
    }

    // MARK: - the still picture

    // The same picture as one square, for wherever iOS shows no moving artwork: the Lock Screen before a clip is ready or
    // in Low Power Mode, the Control Center, the car. One per lyric line, a few hundredths of a second each.
    struct Still { let letters: UIImage; let cover: UIImage?; let accent: UIColor }
    private static let square = CGSize(width: 1000, height: 1000), box = CGRect(x: 170, y: 30, width: 660, height: 660), under = CGRect(x: 60, y: 716, width: 880, height: 264)
    static func stillAssets(cover: UIImage?, words: String) -> Still {
        let px = sample(cover), f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        let area = CGRect(origin: .zero, size: box.size)
        let l = UIGraphicsImageRenderer(size: box.size, format: f).image { letters(px, words, in: area, $0.cgContext) }
        let c = cover.map { c in UIGraphicsImageRenderer(size: box.size, format: f).image { ctx in color(ink).setFill(); ctx.fill(area); ctx.cgContext.interpolationQuality = .high; whole(c, in: area) } }
        return Still(letters: l, cover: c, accent: color(accent(px)))
    }
    /// k: how much of the song has played, 0 to 1.
    static func still(line: String, at k: Double, _ a: Still) -> UIImage {
        let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        return UIGraphicsImageRenderer(size: square, format: f).image { ctx in
            let g = ctx.cgContext, d = dot * Double(box.width / art.width), cut = (Double(box.height) * max(0, min(1, k)) / d).rounded(.down) * d
            color(ink).setFill(); g.fill(CGRect(origin: .zero, size: square))
            a.letters.draw(at: box.origin)
            if let cover = a.cover {
                var blocks = [CGRect(x: Double(box.minX), y: Double(box.minY), width: Double(box.width), height: cut)]
                for row in 0..<5 where cut + Double(row + 1) * d <= Double(box.height) {
                    let least: Double = 0.25 + Double(row) * 0.17
                    for col in 0..<Int(Double(box.width) / d) where scatter(Double(row) * 131 + Double(col) * 3.7) > least {
                        blocks.append(CGRect(x: Double(box.minX) + Double(col) * d, y: Double(box.minY) + cut + Double(row) * d, width: d, height: d))
                    }
                }
                g.saveGState(); g.clip(to: blocks); cover.draw(at: box.origin); g.restoreGState()
            }
            if k < 1 { a.accent.setFill(); g.fill(CGRect(x: box.minX - 30, y: box.minY + CGFloat(cut) - 3, width: box.width + 60, height: 6)) }
            let b = wrap(line, sizes: [132, 116, 102, 88, 76, 64], height: under.height, width: under.width)
            write(b, at: under.minY, left: under.minX, right: under.maxX, letters: .max, color: boneColor, glow: a.accent, cursor: a.accent, g)
        }
    }

    /// words: what the cover is written with, the song's own lyrics.
    static func assets(cover: UIImage?, tint: UIColor, words: String) -> Assets {
        let px = sample(cover), a = accent(px)
        var out = [UInt8](repeating: 255, count: gw * gh * 4)
        func put(_ x: Int, _ y: Int, _ c: RGB) {
            guard x >= 0, y >= 0, x < gw, y < gh else { return }
            let j = (y * gw + x) * 4
            out[j] = UInt8(max(0, min(255, c.x))); out[j + 1] = UInt8(max(0, min(255, c.y))); out[j + 2] = UInt8(max(0, min(255, c.z)))
        }
        // a dotted glow in the cover's colour, and the stars
        let haze = mix(ink, a, 0.26)
        for y in 0..<gh { for x in 0..<gw {
            let dx = Double(x) - 106, dy = Double(y) - 99, r = (dx * dx + dy * dy).squareRoot()
            put(x, y, (1 - (r - 11) / 78) * 0.55 > bayer[(y & 3) * 4 + (x & 3)] ? haze : ink)
        } }
        for i in 0..<190 {
            let b: Double = 0.35 + 0.5 * scatter(Double(i + 7))
            let sx = Int(scatter(Double(i)) * Double(gw)), sy = Int(scatter(Double(i + 50)) * Double(gh))
            put(sx, sy, mix(ink, bone, b * 0.8))
        }
        let land: CGImage? = CGDataProvider(data: Data(out) as CFData).flatMap {
            CGImage(width: gw, height: gh, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: gw * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: $0, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        }
        let f = UIGraphicsImageRendererFormat(); f.scale = scale; f.opaque = true
        let page = UIGraphicsImageRenderer(size: size, format: f).image { ctx in
            let g = ctx.cgContext
            g.interpolationQuality = .none
            if let land { UIImage(cgImage: land).draw(in: CGRect(origin: .zero, size: size)) }
            letters(px, words, in: art, g)
        }
        let real = cover.map { c in
            UIGraphicsImageRenderer(size: art.size, format: f).image { ctx in
                UIColor(red: 13 / 255, green: 13 / 255, blue: 12 / 255, alpha: 1).setFill(); ctx.fill(CGRect(origin: .zero, size: art.size))
                ctx.cgContext.interpolationQuality = .high
                whole(c, in: CGRect(origin: .zero, size: art.size))
            }
        }
        return Assets(page: page.cgImage, cover: real?.cgImage, accent: color(a))
    }
    /// The whole picture inside the box, never cropped or stretched.
    private static func whole(_ i: UIImage, in r: CGRect) {
        guard i.size.width > 0, i.size.height > 0 else { return }
        let k = min(r.width / i.size.width, r.height / i.size.height), w = i.size.width * k, h = i.size.height * k
        i.draw(in: CGRect(x: r.midX - w / 2, y: r.midY - h / 2, width: w, height: h))
    }

    // MARK: - the letters

    private static let fontReady: Bool = {
        guard let url = Bundle.main.url(forResource: "VT323", withExtension: "ttf", subdirectory: "Web") else { return false }
        return CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
    }()
    private static func font(_ size: CGFloat) -> UIFont {
        _ = fontReady
        return UIFont(name: "VT323-Regular", size: size) ?? .monospacedSystemFont(ofSize: size * 0.8, weight: .medium)
    }
    private static let size = CGSize(width: 600, height: 800)
    private static let boneColor = UIColor(red: 243 / 255, green: 239 / 255, blue: 230 / 255, alpha: 1)
    // where words may go: between the cover and the controls, inside what an iPhone shows
    private static let zone = CGRect(x: 138, y: 448, width: 324, height: 98)

    private struct Block { var rows: [String]; var font: UIFont; var height: CGFloat { CGFloat(rows.count) * font.pointSize * 0.82 } }
    private static func wrap(_ text: String, sizes: [CGFloat], height: CGFloat, width: CGFloat = zone.width) -> Block {
        var last = Block(rows: [text], font: font(sizes[sizes.count - 1]))
        for s in sizes {
            let f = font(s)
            func wide(_ t: String) -> CGFloat { (t as NSString).size(withAttributes: [.font: f]).width }
            var rows: [String] = [], row = ""
            for word in text.split(separator: " ").map(String.init) {
                var w = word
                while wide(w) > width, w.count > 1 {      // one very long word (or a language without spaces) is cut
                    var k = w.count - 1
                    while k > 1, wide(String(w.prefix(k))) > width { k -= 1 }
                    if !row.isEmpty { rows.append(row); row = "" }
                    rows.append(String(w.prefix(k))); w = String(w.dropFirst(k))
                }
                let joined = row.isEmpty ? w : row + " " + w
                if wide(joined) > width, !row.isEmpty { rows.append(row); row = w } else { row = joined }
            }
            if !row.isEmpty { rows.append(row) }
            last = Block(rows: rows.isEmpty ? [""] : rows, font: f)
            if last.height <= height { return last }
        }
        while last.height > height, last.rows.count > 1 { last.rows.removeLast() }
        return last
    }

    private static func write(_ b: Block, at y: CGFloat, left edge: CGFloat = zone.minX, right: CGFloat = zone.maxX, letters: Int, color: UIColor, glow: UIColor?, cursor: UIColor?, _ g: CGContext) {
        var left = letters, x = edge, line = y
        g.saveGState()
        if let glow { g.setShadow(offset: .zero, blur: 12, color: glow.cgColor) }
        for (i, row) in b.rows.enumerated() where left > 0 {
            let part = String(row.prefix(left)); left -= row.count
            line = y + CGFloat(i) * b.font.pointSize * 0.82
            (part as NSString).draw(at: CGPoint(x: edge, y: line), withAttributes: [.font: b.font, .foregroundColor: color])
            x = edge + (part as NSString).size(withAttributes: [.font: b.font]).width
        }
        g.restoreGState()
        if let cursor {
            cursor.setFill()
            g.fill(CGRect(x: min(x + 3, right), y: line + b.font.pointSize * 0.22, width: b.font.pointSize * 0.36, height: b.font.pointSize * 0.58))
        }
    }

    // What one clip shows, laid out once.
    private struct Scene { var main: Block; var letters: Int; var types: Bool; var moves: Bool; var from: Double; var to: Double }
    private static func scene(_ i: LockArt.Input, _ part: ClosedRange<Double>) -> Scene {
        let title = i.style == "title", main = wrap(title ? i.title : i.line, sizes: title ? [44, 38, 32, 27] : [47, 41, 36, 31, 27], height: zone.height)
        return Scene(main: main, letters: main.rows.reduce(0) { $0 + $1.count }, types: i.style == "print", moves: i.style != "log", from: part.lowerBound, to: part.upperBound)
    }

    private struct Step { var t: Double; var letters: Int; var cursor: Bool; var n: Int }

    /// at: 0 to 1 through the clip
    private static func draw(_ g: CGContext, _ s: Scene, _ a: Assets, _ step: Step, at: Double) {
        g.interpolationQuality = .none
        if let page = a.page { UIImage(cgImage: page, scale: scale, orientation: .up).draw(at: .zero) } else { UIColor.black.setFill(); g.fill(CGRect(origin: .zero, size: size)) }
        let k = max(0, min(1, s.from + (s.to - s.from) * at)), cut = (Double(art.height) * k / dot).rounded(.down) * dot
        if let cover = a.cover {
            let picture = UIImage(cgImage: cover, scale: scale, orientation: .up)
            // all rows that have played, and under them the row being printed: blocks of the picture falling into place
            var blocks = [CGRect(x: Double(art.minX), y: Double(art.minY), width: Double(art.width), height: cut)]
            for row in 0..<5 {
                let y = cut + Double(row) * dot
                guard y + dot <= Double(art.height) else { break }
                let least: Double = 0.25 + Double(row) * 0.17, seed: Double = Double(row) * 131 + Double(step.n) * 17.3
                for col in 0..<Int(Double(art.width) / dot) where scatter(seed + Double(col) * 3.7) > least {
                    blocks.append(CGRect(x: Double(art.minX) + Double(col) * dot, y: Double(art.minY) + y, width: dot, height: dot))
                }
            }
            g.saveGState(); g.clip(to: blocks); picture.draw(at: art.origin); g.restoreGState()
        }
        if k < 1 {
            let y = art.minY + CGFloat(cut)
            a.accent.setFill(); g.fill(CGRect(x: art.minX - 12, y: y - 1.4, width: art.width + 24, height: 2.8))
            let trips: Double = Double(s.main.rows.count + 1), swing: Double = s.moves ? cos(at * 2 * Double.pi * trips) : 0
            let x = art.minX + art.width * CGFloat(0.5 - 0.5 * swing)   // there and back, and the loop has no jump
            boneColor.setFill(); g.fill(CGRect(x: x - 8, y: y - 5.6, width: 16, height: 11.2))
        }
        write(s.main, at: zone.minY, letters: step.letters, color: boneColor, glow: a.accent, cursor: step.cursor ? a.accent : nil, g)
    }

    // MARK: - making a clip

    // The moments something changes: a few letters at a time (at most 12 a second, the whole line within 2.4 s), then the
    // print head and the cursor's slow blink, 4 a second.
    private static func steps(_ s: Scene, dur: Double) -> [Step] {
        guard s.moves else { return [Step(t: 0, letters: s.letters, cursor: true, n: 0), Step(t: dur / 2, letters: s.letters, cursor: true, n: 0)] }
        var out: [Step] = [], t = 0.0
        if s.types, s.letters > 1 {
            let typing = min(2.4, dur * 0.6), n = max(2, min(s.letters, Int(typing * 12)))
            for k in 0..<n {
                let part = Double(k + 1) / Double(n), shown = Int((part * Double(s.letters)).rounded())
                out.append(Step(t: Double(k) / Double(n) * typing, letters: max(1, shown), cursor: true, n: k))
            }
            t = typing
        }
        var k = 0
        while t < dur - 0.1 { out.append(Step(t: t, letters: s.letters, cursor: k % 6 < 3, n: out.count)); k += 1; t += 0.25 }
        return out
    }

    /// part: how much of the song has played when the clip starts and ends, 0 to 1.
    static func make(_ i: LockArt.Input, seconds: Double, part: ClosedRange<Double>, assets a: Assets, name: String, stale: @escaping () -> Bool = { false }) -> Clip? {
        let dur = max(2.5, min(12, seconds)), s = scene(i, part), plan = steps(s, dur: dur)
        let f = UIGraphicsImageRendererFormat(); f.scale = scale; f.opaque = true
        let preview = UIGraphicsImageRenderer(size: size, format: f).image { ctx in draw(ctx.cgContext, s, a, plan[0], at: 0) }
        let safe = name.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)
        for codec in [AVVideoCodecType.h264, AVVideoCodecType.jpeg] {
            let url = dir.appendingPathComponent("\(safe)-\(codec == .h264 ? "h" : "j").mov")
            if FileManager.default.fileExists(atPath: url.path) { return Clip(url: url, preview: preview) }
            if stale() { return nil }
            if film(s, plan, dur: dur, a, to: url, codec: codec, stale: stale) { return Clip(url: url, preview: preview) }
        }
        return nil
    }

    private static func film(_ s: Scene, _ plan: [Step], dur: Double, _ a: Assets, to url: URL, codec: AVVideoCodecType, stale: () -> Bool) -> Bool {
        let tmp = url.deletingLastPathComponent().appendingPathComponent(".part-\(UUID().uuidString).mov")
        guard let w = try? AVAssetWriter(outputURL: tmp, fileType: .mov) else { return false }
        var settings: [String: Any] = [AVVideoCodecKey: codec, AVVideoWidthKey: W, AVVideoHeightKey: H]
        settings[AVVideoCompressionPropertiesKey] = codec == .h264
            ? [AVVideoAverageBitRateKey: 4_000_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoExpectedSourceFrameRateKey: 12, AVVideoAllowFrameReorderingKey: false]
            : [AVVideoQualityKey: 0.72]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
        guard w.canAdd(input) else { return false }
        w.add(input)
        guard w.startWriting() else { try? FileManager.default.removeItem(at: tmp); return false }
        w.startSession(atSourceTime: .zero)
        var good = true
        for (n, step) in plan.enumerated() {
            if n % 4 == 0 && stale() { good = false; break }   // the app is back, or the line is over: stop at once
            good = autoreleasepool {
                var spins = 0
                while !input.isReadyForMoreMediaData { usleep(2000); spins += 1; if spins > 1500 || w.status == .failed { return false } }
                guard w.status == .writing, let pool = adaptor.pixelBufferPool else { return false }
                var pb: CVPixelBuffer?
                guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pb) == kCVReturnSuccess, let buf = pb else { return false }
                CVPixelBufferLockBaseAddress(buf, [])
                if let g = CGContext(data: CVPixelBufferGetBaseAddress(buf), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buf),
                                     space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
                    g.translateBy(x: 0, y: CGFloat(H)); g.scaleBy(x: scale, y: -scale)
                    UIGraphicsPushContext(g)
                    draw(g, s, a, step, at: step.t / dur)
                    UIGraphicsPopContext()
                }
                CVPixelBufferUnlockBaseAddress(buf, [])
                return adaptor.append(buf, withPresentationTime: CMTime(seconds: step.t, preferredTimescale: 600))
            }
            if !good { break }
        }
        input.markAsFinished()
        guard good else { w.cancelWriting(); try? FileManager.default.removeItem(at: tmp); return false }
        w.endSession(atSourceTime: CMTime(seconds: dur, preferredTimescale: 600))
        let done = DispatchSemaphore(value: 0)
        w.finishWriting { done.signal() }
        _ = done.wait(timeout: .now() + 10)
        guard w.status == .completed else { try? FileManager.default.removeItem(at: tmp); return false }
        try? FileManager.default.removeItem(at: url)
        do { try FileManager.default.moveItem(at: tmp, to: url) } catch { try? FileManager.default.removeItem(at: tmp); return false }
        return true
    }
}
