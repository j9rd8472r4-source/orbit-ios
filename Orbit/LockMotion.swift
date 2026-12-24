import UIKit
import AVFoundation
import CoreText

// The Lock Screen lyrics (Orbit 6.2). iOS 26 can show a short looping video as the song's tall (3:4) artwork behind the
// clock and the controls (MPMediaItemAnimatedArtwork). Orbit makes one clip per lyric line, in the look of the full
// player: the song's land, planet and stars, and the line typed out in the old monitor's letters.
// The old version drew 24 full pictures a second for every line, also with the app open, and the sound cut out. So:
// - Player.swift asks for clips only while Orbit is out of sight, one line ahead.
// - The land is drawn once per song. A clip gets a new picture only when a letter or the cursor changes.
// - "log" draws one still picture per line. It also takes over in Low Power Mode, on a hot phone, or when clips are slow.
// Encoded with AVAssetWriter: H.264, or Motion-JPEG when a locked phone refuses the hardware encoder.
enum LockMotion {
    static let W = 600, H = 800
    static let styles: Set<String> = ["prompt", "log"]

    struct Clip { let url: URL; let preview: UIImage }

    struct Assets {
        let land: CGImage?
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

    // One cell is 800 / 284 px. iOS shows the middle 131 or so of the 213 cells on an iPhone; the land runs on past both sides.
    private static let gw = 213, gh = 284
    private static let cell = CGFloat(H) / CGFloat(gh)
    private static let left = 41                       // where the visible part starts
    private typealias RGB = SIMD3<Double>
    private static let bone = RGB(243, 239, 230), ink = RGB(13, 13, 12)
    private static func mix(_ a: RGB, _ b: RGB, _ k: Double) -> RGB { a + (b - a) * k }
    private static let bayer: [Double] = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map { ($0 + 0.5) / 16 }
    private static func scatter(_ i: Double) -> Double { let v = abs(sin(i * 12.9898 + 4.1) * 43758.5453); return v - v.rounded(.down) }

    static func assets(cover: UIImage?, tint: UIColor) -> Assets {
        let n = 131
        var px = [UInt8](repeating: 0, count: n * n * 4)
        if let cover {
            px.withUnsafeMutableBytes { raw in
                if let g = CGContext(data: raw.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) {
                    g.translateBy(x: 0, y: CGFloat(n)); g.scaleBy(x: 1, y: -1)
                    UIGraphicsPushContext(g); cover.draw(in: CGRect(x: 0, y: 0, width: n, height: n)); UIGraphicsPopContext()
                }
            }
        }
        func at(_ x: Int, _ y: Int) -> RGB { let j = (y * n + x) * 4; return RGB(Double(px[j]), Double(px[j + 1]), Double(px[j + 2])) }
        // the cover's own colour: its strong colours count most
        var sum = RGB(0, 0, 0), weight = 1e-6
        for y in 0..<n { for x in 0..<n { let p = at(x, y), m = p.max(), s = (m - p.min()) / 255, w = s * s * m; sum += p * w; weight += w } }
        let mean = sum / weight, top = max(mean.max(), 1)
        var a = top < 20 ? RGB(255, 98, 64) : mean * (235 / top)
        if a.x * 0.3 + a.y * 0.59 + a.z * 0.11 < 110 { a = mix(a, bone, 0.25) }
        // eleven ridges: the cover's brightness, row by row
        let rows: [[Double]] = (0..<11).map { i in
            let y = min(n - 1, Int((Double(i) + 0.5) / 11 * Double(n)))
            var w: [Double] = (0..<n).map { x in let p = at(x, y); return (p.x * 0.3 + p.y * 0.59 + p.z * 0.11) / 255 }
            for _ in 0..<5 { for x in 1..<(n - 1) { w[x] = (w[x - 1] + w[x] * 2 + w[x + 1]) / 4 } }
            let lo = w.min() ?? 0, hi = w.max() ?? 1
            return w.map { ($0 - lo) / max(0.08, hi - lo) }
        }
        var out = [UInt8](repeating: 255, count: gw * gh * 4)
        func put(_ x: Int, _ y: Int, _ c: RGB) {
            guard x >= 0, y >= 0, x < gw, y < gh else { return }
            let j = (y * gw + x) * 4
            out[j] = UInt8(max(0, min(255, c.x))); out[j + 1] = UInt8(max(0, min(255, c.y))); out[j + 2] = UInt8(max(0, min(255, c.z)))
        }
        let ground = 168, haze = mix(ink, a, 0.45)
        for y in 0..<gh { for x in 0..<gw {
            let k = 1 - Double(ground + 10 - y) / 70
            put(x, y, y < ground + 12 && k * 0.55 > bayer[(y & 3) * 4 + (x & 3)] ? haze : ink)
        } }
        for i in 0..<190 {
            let b: Double = 0.35 + 0.5 * scatter(Double(i + 7))
            let sx = Int(scatter(Double(i)) * Double(gw)), sy = Int(scatter(Double(i + 50)) * Double(ground))
            put(sx, sy, mix(ink, bone, b * 0.8))
        }
        // the planet: a ringed record with the cover as its label
        let cx = left + 33, cy = 91, R = 15.0, ringColor = mix(a, bone, 0.45)
        func ring(front: Bool) {
            for k in 0..<260 {
                let q = Double(k) / 260 * 2 * Double.pi
                guard (sin(q) > 0) == front else { continue }
                for e in [1.62, 1.72] { let x = cos(q) * R * e, y = sin(q) * R * e * 0.27; put(cx + Int(x * 0.95 + y * 0.3), cy + Int(y * 0.95 - x * 0.3), ringColor) }
            }
        }
        ring(front: false)
        for y in -15...15 { for x in -15...15 {
            let q = (Double(x * x + y * y)).squareRoot()
            guard q <= R else { continue }
            let shine = abs(sin(atan2(Double(y), Double(x)) - 0.6))
            let groove: Double = q.truncatingRemainder(dividingBy: 3) < 1.2 ? 0.1 : 0
            let light: Double = 0.18 + groove + 0.4 * pow(shine, 8)
            var c = mix(ink, mix(a, bone, 0.3), light)
            if q > R - 1.2 { c = mix(a, bone, 0.4) }
            if q < 6 {
                let u = min(n - 1, max(0, (x + 6) * n / 12)), v = min(n - 1, max(0, (y + 6) * n / 12))
                c = at(u, v)
            }
            if q < 1.3 { c = ink }
            put(cx + x, cy + y, c)
        } }
        ring(front: true)
        for (i, r) in rows.enumerated() {
            let base = ground + 18 + i * 10, c = mix(mix(ink, a, 0.9 - 0.05 * Double(i)), bone, i == 0 ? 0.5 : 0.05)
            var before: Int?
            for x in 0..<gw {
                var u = x - left; if u < 0 { u = -u }; if u >= n { u = 2 * (n - 1) - u }      // mirrored past the sides
                let y = base - Int((r[max(0, min(n - 1, u))] * 34).rounded())
                if y + 1 <= base + 12 { for q in (y + 1)...(base + 12) { put(x, q, ink) } }
                let s = before ?? y
                for q in min(y, s)...max(y, s) { put(x, q, c) }
                before = y
            }
        }
        let land: CGImage? = CGDataProvider(data: Data(out) as CFData).flatMap {
            CGImage(width: gw, height: gh, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: gw * 4, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue), provider: $0, decode: nil, shouldInterpolate: false, intent: .defaultIntent)
        }
        // the land at its full size, so a frame is one plain copy
        let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        let big = UIGraphicsImageRenderer(size: size, format: f).image { ctx in
            ctx.cgContext.interpolationQuality = .none
            if let land { UIImage(cgImage: land).draw(in: CGRect(origin: .zero, size: size)) }
        }
        return Assets(land: big.cgImage, accent: UIColor(red: CGFloat(a.x / 255), green: CGFloat(a.y / 255), blue: CGFloat(a.z / 255), alpha: 1))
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
    private static let size = CGSize(width: W, height: H)
    private static let boneColor = UIColor(red: 243 / 255, green: 239 / 255, blue: 230 / 255, alpha: 1)
    // where words may go: between the planet and the controls, inside what an iPhone shows
    private static let zone = CGRect(x: 138, y: 300, width: 324, height: 226)

    private struct Block { var rows: [String]; var font: UIFont; var height: CGFloat { CGFloat(rows.count) * font.pointSize * 0.82 } }
    private static func wrap(_ text: String, sizes: [CGFloat], height: CGFloat) -> Block {
        var last = Block(rows: [text], font: font(sizes[sizes.count - 1]))
        for s in sizes {
            let f = font(s)
            func wide(_ t: String) -> CGFloat { (t as NSString).size(withAttributes: [.font: f]).width }
            var rows: [String] = [], row = ""
            for word in text.split(separator: " ").map(String.init) {
                var w = word
                while wide(w) > zone.width, w.count > 1 {      // one very long word (or a language without spaces) is cut
                    var k = w.count - 1
                    while k > 1, wide(String(w.prefix(k))) > zone.width { k -= 1 }
                    if !row.isEmpty { rows.append(row); row = "" }
                    rows.append(String(w.prefix(k))); w = String(w.dropFirst(k))
                }
                let joined = row.isEmpty ? w : row + " " + w
                if wide(joined) > zone.width, !row.isEmpty { rows.append(row); row = w } else { row = joined }
            }
            if !row.isEmpty { rows.append(row) }
            last = Block(rows: rows.isEmpty ? [""] : rows, font: f)
            if last.height <= height { return last }
        }
        while last.height > height, last.rows.count > 1 { last.rows.removeLast() }
        return last
    }

    private static func write(_ b: Block, at y: CGFloat, letters: Int, color: UIColor, glow: UIColor?, cursor: UIColor?, _ g: CGContext) {
        var left = letters, x = zone.minX, line = y
        g.saveGState()
        if let glow { g.setShadow(offset: .zero, blur: 12, color: glow.cgColor) }
        for (i, row) in b.rows.enumerated() where left > 0 {
            let part = String(row.prefix(left)); left -= row.count
            line = y + CGFloat(i) * b.font.pointSize * 0.82
            (part as NSString).draw(at: CGPoint(x: zone.minX, y: line), withAttributes: [.font: b.font, .foregroundColor: color])
            x = zone.minX + (part as NSString).size(withAttributes: [.font: b.font]).width
        }
        g.restoreGState()
        if let cursor {
            cursor.setFill()
            g.fill(CGRect(x: min(x + 3, zone.maxX), y: line + b.font.pointSize * 0.22, width: b.font.pointSize * 0.36, height: b.font.pointSize * 0.58))
        }
    }

    // What one clip shows, laid out once.
    private struct Scene { var main: Block; var over: Block?; var y: CGFloat; var letters: Int; var types: Bool }
    private static func scene(_ i: LockArt.Input) -> Scene {
        if i.style == "title" {
            let main = wrap(i.title, sizes: [49, 42, 36], height: 126)
            return Scene(main: main, over: nil, y: zone.minY, letters: main.rows.reduce(0) { $0 + $1.count }, types: false)
        }
        if i.style == "log" {
            let over = (i.prev ?? "").trimmingCharacters(in: .whitespaces)
            var o: Block? = nil
            if !over.isEmpty { var b = wrap("> " + over, sizes: [25], height: 44); if b.rows.count > 2 { b.rows = Array(b.rows.prefix(2)) }; o = b }
            let used = o.map { $0.height + 10 } ?? 0
            let main = wrap(i.line, sizes: [46, 40, 34, 29], height: zone.height - used)
            return Scene(main: main, over: o, y: zone.minY + used, letters: main.rows.reduce(0) { $0 + $1.count }, types: false)
        }
        let main = wrap(i.line, sizes: [52, 46, 40, 34, 29], height: zone.height)
        return Scene(main: main, over: nil, y: zone.minY + 6, letters: main.rows.reduce(0) { $0 + $1.count }, types: true)
    }

    private static func draw(_ g: CGContext, _ s: Scene, _ a: Assets, letters: Int, cursor: Bool) {
        UIColor(red: 13 / 255, green: 13 / 255, blue: 12 / 255, alpha: 1).setFill(); g.fill(CGRect(origin: .zero, size: size))
        if let land = a.land { UIImage(cgImage: land).draw(at: .zero) }
        if let o = s.over { write(o, at: zone.minY, letters: Int.max / 2, color: boneColor.withAlphaComponent(0.6), glow: nil, cursor: nil, g) }
        write(s.main, at: s.y, letters: letters, color: boneColor, glow: a.accent, cursor: cursor ? a.accent : nil, g)
    }

    // MARK: - making a clip

    // The moments something changes: a few letters at a time (at most 12 a second, the whole line within 2.4 s), then the
    // cursor's slow blink.
    private static func steps(_ s: Scene, dur: Double) -> [(t: Double, letters: Int, cursor: Bool)] {
        guard s.types, s.letters > 1 else { return [(0, s.letters, true), (dur / 2, s.letters, true)] }
        let typing = min(2.4, dur * 0.6), n = max(2, min(s.letters, Int(typing * 12)))
        var out: [(t: Double, letters: Int, cursor: Bool)] = []
        for k in 0..<n {
            let part = Double(k + 1) / Double(n), shown = Int((part * Double(s.letters)).rounded())
            out.append((t: Double(k) / Double(n) * typing, letters: max(1, shown), cursor: true))
        }
        var t = typing + 0.5, on = false
        while t < dur - 0.1 { out.append((t, s.letters, on)); on.toggle(); t += 0.6 }
        return out
    }

    static func make(_ i: LockArt.Input, seconds: Double, assets a: Assets, name: String, stale: @escaping () -> Bool = { false }) -> Clip? {
        let dur = max(2.5, min(12, seconds)), s = scene(i), plan = steps(s, dur: dur)
        let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        let preview = UIGraphicsImageRenderer(size: size, format: f).image { ctx in draw(ctx.cgContext, s, a, letters: plan[0].letters, cursor: plan[0].cursor) }
        let safe = name.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)
        for codec in [AVVideoCodecType.h264, AVVideoCodecType.jpeg] {
            let url = dir.appendingPathComponent("\(safe)-\(codec == .h264 ? "h" : "j").mov")
            if FileManager.default.fileExists(atPath: url.path) { return Clip(url: url, preview: preview) }
            if stale() { return nil }
            if film(s, plan, dur: dur, a, to: url, codec: codec, stale: stale) { return Clip(url: url, preview: preview) }
        }
        return nil
    }

    private static func film(_ s: Scene, _ plan: [(t: Double, letters: Int, cursor: Bool)], dur: Double, _ a: Assets, to url: URL, codec: AVVideoCodecType, stale: () -> Bool) -> Bool {
        let tmp = url.deletingLastPathComponent().appendingPathComponent(".part-\(UUID().uuidString).mov")
        guard let w = try? AVAssetWriter(outputURL: tmp, fileType: .mov) else { return false }
        var settings: [String: Any] = [AVVideoCodecKey: codec, AVVideoWidthKey: W, AVVideoHeightKey: H]
        settings[AVVideoCompressionPropertiesKey] = codec == .h264
            ? [AVVideoAverageBitRateKey: 2_400_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoExpectedSourceFrameRateKey: 12, AVVideoAllowFrameReorderingKey: false]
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
                    g.translateBy(x: 0, y: CGFloat(H)); g.scaleBy(x: 1, y: -1)
                    UIGraphicsPushContext(g)
                    draw(g, s, a, letters: step.letters, cursor: step.cursor)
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
