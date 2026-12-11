import UIKit
import AVFoundation

// Orbit 4.2: moving Lock Screen artwork. iOS 26 can show a short looping video as the song's tall (3:4) artwork on the
// Lock Screen and the pulled-down Notification Centre (MPMediaItemAnimatedArtwork, a public MediaPlayer API). Orbit
// draws one clip per lyric line: the line animates in, in the chosen style, over the cover. Between lines, and for
// songs without synced lyrics, the clip is the cover itself, moving. iOS still draws its own clock and controls on top.
// - Everything is drawn here with Core Graphics (original code), encoded with AVAssetWriter: H.264, or Motion-JPEG if
//   the hardware encoder isn't available (a locked phone can refuse it). If both fail, the still artwork stays.
// - One clip at a time on a background queue; the current line first, then the next two. Files live in Caches and are
//   cleared when the song changes (and capped).
// - The first frame is also the preview picture iOS shows while the video loads.
enum LockMotion {
    static let W = 600, H = 800, fps: Int32 = 24
    static let styles: Set<String> = ["vinyl", "poster", "neon", "messages", "polaroid", "stickers", "bold", "plain", "cover"]

    struct Clip { let url: URL; let preview: UIImage }

    struct Assets {
        let cover: UIImage?
        let blur: CGImage?        // the cover blurred, a little larger than the frame (it drifts)
        let tint: UIColor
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

    static func assets(cover: UIImage?, tint: UIColor) -> Assets {
        var blur: CGImage? = nil
        if let cover, let ci = CIImage(image: cover) {
            let scale = 900 / max(ci.extent.width, 1)
            let small = ci.transformed(by: CGAffineTransform(scaleX: scale, y: scale))
            if let b = CIFilter(name: "CIGaussianBlur", parameters: [kCIInputImageKey: small.clampedToExtent(), kCIInputRadiusKey: 42])?.outputImage?.cropped(to: small.extent),
               let c = CIFilter(name: "CIColorControls", parameters: [kCIInputImageKey: b, kCIInputSaturationKey: 1.45, kCIInputBrightnessKey: -0.16])?.outputImage {
                blur = CIContext(options: [.useSoftwareRenderer: true]).createCGImage(c, from: small.extent)
            }
        }
        return Assets(cover: cover, blur: blur, tint: tint)
    }

    // MARK: - making a clip

    static func make(_ i: LockArt.Input, seconds: Double, assets a: Assets, name: String, stale: @escaping () -> Bool = { false }) -> Clip? {
        let dur = max(2.5, min(8, seconds))
        let frames = Int(dur * Double(fps))
        let safe = name.replacingOccurrences(of: "[^A-Za-z0-9_-]", with: "_", options: .regularExpression)
        for codec in [AVVideoCodecType.h264, AVVideoCodecType.jpeg] {
            let url = dir.appendingPathComponent("\(safe)-\(codec == .h264 ? "h" : "j").mov")
            if FileManager.default.fileExists(atPath: url.path), let p = preview(i, dur: dur, a) { return Clip(url: url, preview: p) }
            if stale() { return nil }
            if let p = write(i, dur: dur, frames: frames, a, to: url, codec: codec, stale: stale) { return Clip(url: url, preview: p) }
        }
        return nil
    }

    private static func preview(_ i: LockArt.Input, dur: Double, _ a: Assets) -> UIImage? {
        let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: W, height: H), format: f).image { ctx in draw(ctx.cgContext, i, a, t: 0, dur: dur) }
    }

    private static func write(_ i: LockArt.Input, dur: Double, frames: Int, _ a: Assets, to url: URL, codec: AVVideoCodecType, stale: () -> Bool) -> UIImage? {
        let tmp = url.deletingLastPathComponent().appendingPathComponent(".part-\(UUID().uuidString).mov")
        guard let w = try? AVAssetWriter(outputURL: tmp, fileType: .mov) else { return nil }
        var settings: [String: Any] = [AVVideoCodecKey: codec, AVVideoWidthKey: W, AVVideoHeightKey: H]
        settings[AVVideoCompressionPropertiesKey] = codec == .h264
            ? [AVVideoAverageBitRateKey: 2_400_000, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel, AVVideoMaxKeyFrameIntervalKey: Int(fps)]
            : [AVVideoQualityKey: 0.72]
        let input = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        input.expectsMediaDataInRealTime = false
        let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
            kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
        guard w.canAdd(input) else { return nil }
        w.add(input)
        guard w.startWriting() else { try? FileManager.default.removeItem(at: tmp); return nil }
        w.startSession(atSourceTime: .zero)
        var first: UIImage?
        var cancelled = false
        for n in 0..<frames {
            // Orbit 4.3: a job for a line already sung (or another song) stops early instead of finishing a clip nobody sees
            if n % 12 == 0 && stale() { cancelled = true; break }
            let ok: Bool = autoreleasepool {   // every frame's temporaries freed at once (peak memory stays at one frame)
            var spins = 0
            while !input.isReadyForMoreMediaData { usleep(2000); spins += 1; if spins > 2500 || w.status == .failed { return false } }
            guard w.status == .writing, let pool = adaptor.pixelBufferPool else { return false }
            var pb: CVPixelBuffer?
            guard CVPixelBufferPoolCreatePixelBuffer(nil, pool, &pb) == kCVReturnSuccess, let buf = pb else { return false }
            CVPixelBufferLockBaseAddress(buf, [])
            if let ctx = CGContext(data: CVPixelBufferGetBaseAddress(buf), width: W, height: H, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(buf),
                                   space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue) {
                ctx.translateBy(x: 0, y: CGFloat(H)); ctx.scaleBy(x: 1, y: -1)
                UIGraphicsPushContext(ctx)
                draw(ctx, i, a, t: Double(n) / Double(fps), dur: dur)
                UIGraphicsPopContext()
                if n == 0 { first = UIImage() }   // marker only: the real preview is drawn again below
            }
            CVPixelBufferUnlockBaseAddress(buf, [])
            return adaptor.append(buf, withPresentationTime: CMTime(value: CMTimeValue(n), timescale: fps))
            }
            if !ok { break }
        }
        if cancelled { input.markAsFinished(); w.cancelWriting(); try? FileManager.default.removeItem(at: tmp); return nil }
        input.markAsFinished()
        let done = DispatchSemaphore(value: 0)
        w.finishWriting { done.signal() }
        _ = done.wait(timeout: .now() + 20)
        guard w.status == .completed, first != nil else { try? FileManager.default.removeItem(at: tmp); return nil }
        try? FileManager.default.removeItem(at: url)
        do { try FileManager.default.moveItem(at: tmp, to: url) } catch { try? FileManager.default.removeItem(at: tmp); return nil }
        // the preview must match frame 0 exactly, in the upright orientation: drawn again with UIKit
        return preview(i, dur: dur, a)
    }

    // MARK: - drawing one frame (UIKit coordinates, 600 x 800)

    private static let size = CGSize(width: W, height: H)
    private static func ease(_ x: Double) -> CGFloat { let c = max(0, min(1, x)); return CGFloat(1 - pow(1 - c, 3)) }
    private static func back(_ x: Double) -> CGFloat { let c = max(0, min(1, x)), s = 1.70158; return CGFloat(1 + (s + 1) * pow(c - 1, 3) + s * pow(c - 1, 2)) }

    static func draw(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, t: Double, dur: Double) {
        switch i.style {
        case "poster": poster(g, i, a, t, dur)
        case "vinyl": vinyl(g, i, a, t, dur)
        case "neon": neon(g, i, a, t, dur)
        case "messages": messages(g, i, a, t, dur)
        case "polaroid": polaroid(g, i, a, t, dur)
        case "stickers": stickers(g, i, a, t, dur)
        case "cover": coverMotion(g, i, a, t, dur)
        default: plain(g, i, a, t, dur, bold: i.style == "bold")
        }
    }

    // the blurred cover, slowly drifting and breathing (loops on its own period)
    private static func backdrop(_ g: CGContext, _ a: Assets, _ t: Double, dim: CGFloat) {
        UIColor(white: 0.05, alpha: 1).setFill(); g.fill(CGRect(origin: .zero, size: size))
        if let b = a.blur {
            let ph = t / 8 * 2 * .pi
            let s = 1.25 + 0.05 * CGFloat(sin(ph))
            let w = CGFloat(H) * s, x = (CGFloat(W) - w) / 2 + 22 * CGFloat(cos(ph)), y = (CGFloat(H) - w) / 2 + 16 * CGFloat(sin(ph * 0.5))
            g.saveGState(); g.translateBy(x: 0, y: CGFloat(H)); g.scaleBy(x: 1, y: -1)
            g.draw(b, in: CGRect(x: x, y: CGFloat(H) - y - w, width: w, height: w))
            g.restoreGState()
        } else {
            let c = a.tint.withAlphaComponent(0.6)
            let grad = CGGradient(colorsSpace: nil, colors: [c.cgColor, UIColor.black.cgColor] as CFArray, locations: [0, 1])!
            g.drawRadialGradient(grad, startCenter: CGPoint(x: W / 2, y: H / 3), startRadius: 0, endCenter: CGPoint(x: W / 2, y: H / 3), endRadius: CGFloat(H), options: [.drawsAfterEndLocation])
        }
        UIColor(white: 0, alpha: dim).setFill(); g.fill(CGRect(origin: .zero, size: size))
    }
    private static func cover(_ g: CGContext, _ img: UIImage?, _ r: CGRect, radius: CGFloat = 0) {
        g.saveGState()
        if radius > 0 { UIBezierPath(roundedRect: r, cornerRadius: radius).addClip() } else { g.clip(to: r) }
        if let img {
            let s = max(r.width / img.size.width, r.height / img.size.height)
            img.draw(in: CGRect(x: r.midX - img.size.width * s / 2, y: r.midY - img.size.height * s / 2, width: img.size.width * s, height: img.size.height * s))
        } else { UIColor(white: 0.16, alpha: 1).setFill(); g.fill(r) }
        g.restoreGState()
    }

    // Words laid out once per frame (cheap: a dozen measurements) with a reveal time for each.
    private struct Word { let s: String; let r: CGRect }
    private static func layout(_ text: String, font: UIFont, width: CGFloat, origin: CGPoint, align: NSTextAlignment, lineH: CGFloat, kern: CGFloat = 0, maxLines: Int = 6) -> (words: [Word], height: CGFloat, font: UIFont) {
        var f = font
        while true {
            let att: [NSAttributedString.Key: Any] = [.font: f, .kern: kern]
            let space = (" " as NSString).size(withAttributes: att).width
            var rows: [[(String, CGFloat)]] = [[]], rowW: [CGFloat] = [0]
            for w in text.split(separator: " ").map(String.init) {
                let ww = (w as NSString).size(withAttributes: att).width
                if rowW[rowW.count - 1] > 0 && rowW[rowW.count - 1] + space + ww > width { rows.append([]); rowW.append(0) }
                rowW[rowW.count - 1] += (rowW[rowW.count - 1] > 0 ? space : 0) + ww
                rows[rows.count - 1].append((w, ww))
            }
            let lh = f.lineHeight * lineH
            if rows.count <= maxLines || f.pointSize < 20 {
                var out: [Word] = []
                for (k, row) in rows.enumerated() {
                    var x = origin.x + (align == .center ? (width - rowW[k]) / 2 : align == .right ? width - rowW[k] : 0)
                    for (w, ww) in row { out.append(Word(s: w, r: CGRect(x: x, y: origin.y + CGFloat(k) * lh, width: ww, height: f.lineHeight))); x += ww + space }
                }
                return (out, CGFloat(rows.count) * lh, f)
            }
            f = f.withSize(f.pointSize * 0.9)
        }
    }
    // word k of n appears at this time: spread over the first 70% of the line (at most 0.45 s apart)
    private static func appear(_ k: Int, _ n: Int, _ dur: Double) -> Double { min(Double(k) * 0.45, Double(k) / Double(max(1, n)) * dur * 0.7) + 0.08 }

    private static func serif(_ size: CGFloat, italic: Bool, weight: UIFont.Weight = .regular) -> UIFont {
        let d = UIFont.systemFont(ofSize: size, weight: weight).fontDescriptor.withDesign(.serif) ?? UIFont.systemFont(ofSize: size).fontDescriptor
        return UIFont(descriptor: italic ? (d.withSymbolicTraits(.traitItalic) ?? d) : d, size: size)
    }
    private static func condensed(_ size: CGFloat) -> UIFont {
        let base = UIFont.systemFont(ofSize: size, weight: .black)
        if let d = base.fontDescriptor.withSymbolicTraits(.traitCondensed) { return UIFont(descriptor: d, size: size) }
        return base
    }
    private static func rounded(_ size: CGFloat, _ w: UIFont.Weight) -> UIFont {
        let d = UIFont.systemFont(ofSize: size, weight: w).fontDescriptor.withDesign(.rounded) ?? UIFont.systemFont(ofSize: size, weight: w).fontDescriptor
        return UIFont(descriptor: d, size: size)
    }
    private static func say(_ s: String, _ f: UIFont, _ c: UIColor, in r: CGRect, align: NSTextAlignment = .center, kern: CGFloat = 0) {
        let p = NSMutableParagraphStyle(); p.alignment = align; p.lineBreakMode = .byTruncatingTail
        (s as NSString).draw(with: r, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: [.font: f, .foregroundColor: c, .paragraphStyle: p, .kern: kern], context: nil)
    }

    // MARK: - styles

    // Plain / Bold: words rise into place one by one over the drifting cover; the next line waits, dim, underneath
    private static func plain(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double, bold: Bool) {
        backdrop(g, a, t, dim: 0.34)
        let L = layout(i.line, font: .systemFont(ofSize: bold ? 40 : 32, weight: bold ? .heavy : .semibold), width: zw, origin: CGPoint(x: zx, y: 0), align: .left, lineH: 1.04)
        let top = max(zy + 30, (zy + zb) / 2 - L.height / 2 - 20)
        for (k, w) in L.words.enumerated() {
            let p = ease((t - appear(k, L.words.count, dur)) / 0.42)
            guard p > 0 else { continue }
            let att: [NSAttributedString.Key: Any] = [.font: L.font, .foregroundColor: UIColor(white: 1, alpha: p)]
            (w.s as NSString).draw(at: CGPoint(x: w.r.minX, y: top + w.r.minY + (1 - p) * 26), withAttributes: att)
        }
        if let n = i.next, !n.isEmpty {
            say(n, .systemFont(ofSize: 17, weight: .semibold), UIColor(white: 1, alpha: 0.38), in: CGRect(x: zx, y: top + L.height + 16, width: zw, height: 46), align: .left)
        }
    }

    // Neon: a dark wall; each word's tube flickers on, then hums with a slow glow in the cover's colour
    private static func neon(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.78)
        // brick hint
        UIColor(white: 1, alpha: 0.025).setStroke(); g.setLineWidth(1)
        for (row, y) in stride(from: CGFloat(0), to: CGFloat(H), by: 34).enumerated() {
            g.move(to: CGPoint(x: 0, y: y)); g.addLine(to: CGPoint(x: CGFloat(W), y: y))
            for x in stride(from: row % 2 == 0 ? CGFloat(0) : 40, to: CGFloat(W), by: 80) { g.move(to: CGPoint(x: x, y: y)); g.addLine(to: CGPoint(x: x, y: y + 34)) }
        }
        g.strokePath()
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, al: CGFloat = 0
        a.tint.getHue(&h, saturation: &s, brightness: &b, alpha: &al)
        let tube = UIColor(hue: h, saturation: max(0.55, s), brightness: 1, alpha: 1)
        let L = layout(i.line, font: rounded(54, .semibold), width: 520, origin: CGPoint(x: 40, y: 0), align: .center, lineH: 1.12, maxLines: 5)
        let y0 = (CGFloat(H) - L.height) / 2 - 20
        let hum = 0.85 + 0.15 * CGFloat(sin(t * 2 * .pi / 2.4))
        for (k, w) in L.words.enumerated() {
            let p = t - appear(k, L.words.count, dur)
            guard p > 0 else { continue }
            // flicker: on, off, on, off, steady
            let on: CGFloat = p < 0.06 ? 1 : p < 0.12 ? 0.15 : p < 0.2 ? 0.9 : p < 0.25 ? 0.25 : hum
            let pt = CGPoint(x: w.r.minX, y: y0 + w.r.minY)
            g.saveGState()
            g.setShadow(offset: .zero, blur: 26, color: tube.withAlphaComponent(0.9 * on).cgColor)
            (w.s as NSString).draw(at: pt, withAttributes: [.font: L.font, .foregroundColor: tube.withAlphaComponent(on)])
            g.setShadow(offset: .zero, blur: 6, color: UIColor.white.withAlphaComponent(0.8 * on).cgColor)
            (w.s as NSString).draw(at: pt, withAttributes: [.font: L.font, .foregroundColor: UIColor(white: 1, alpha: 0.85 * on)])
            g.restoreGState()
        }
        say("\(i.title) · \(i.artist)", .systemFont(ofSize: 18, weight: .semibold), tube.withAlphaComponent(0.55), in: CGRect(x: 40, y: CGFloat(H) - 90, width: 520, height: 26))
    }

    // MARK: - Orbit 4.5: Chroma-style full-screen compositions
    // iOS shows the 3:4 clip edge to edge on the Lock Screen (aspect-fill): on an iPhone only the middle ~360 of the 600
    // pixels across are visible, the clock covers the top and the player the lower third. Everything that matters sits in
    // the safe zone below: x 130-470, y 150-540.
    static let zx: CGFloat = 130, zw: CGFloat = 340, zy: CGFloat = 150, zb: CGFloat = 540
    private static func flat(_ g: CGContext, _ c: UIColor) { c.setFill(); g.fill(CGRect(origin: .zero, size: size)) }
    private static func fullCover(_ g: CGContext, _ a: Assets, _ t: Double, dim: CGFloat) {
        flat(g, UIColor(white: 0.05, alpha: 1))
        if let img = a.cover {
            let ph = t / 10 * 2 * .pi, k = 1.08 + 0.03 * CGFloat(sin(ph))
            let s = max(CGFloat(W) / img.size.width, CGFloat(H) / img.size.height) * k
            let w = img.size.width * s, h = img.size.height * s
            img.draw(in: CGRect(x: (CGFloat(W) - w) / 2 + 10 * CGFloat(cos(ph)), y: (CGFloat(H) - h) / 2, width: w, height: h))
        }
        UIColor(white: 0, alpha: dim).setFill(); g.fill(CGRect(origin: .zero, size: size))
    }

    // Vinyl (Chroma): a near-black screen, a small record turning under the clock with the cover as its label, the line
    // in italic serif under it, the next line small and dim.
    private static func vinyl(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        flat(g, UIColor(red: 0.055, green: 0.055, blue: 0.06, alpha: 1))
        let glow = CGGradient(colorsSpace: nil, colors: [a.tint.withAlphaComponent(0.16).cgColor, UIColor.clear.cgColor] as CFArray, locations: [0, 1])!
        g.drawRadialGradient(glow, startCenter: CGPoint(x: 300, y: 230), startRadius: 0, endCenter: CGPoint(x: 300, y: 230), endRadius: 260, options: [])
        let c = CGPoint(x: 300, y: 232), R: CGFloat = 66
        UIColor(white: 0.02, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R))
        for k in stride(from: R - 3, to: R * 0.42, by: -3) {
            UIColor(white: 1, alpha: k.truncatingRemainder(dividingBy: 9) < 3 ? 0.07 : 0.03).setStroke()
            g.setLineWidth(0.8); g.strokeEllipse(in: CGRect(x: c.x - k, y: c.y - k, width: 2 * k, height: 2 * k))
        }
        let lr = R * 0.38, ang = CGFloat(t / 1.8 * 2 * .pi)
        g.saveGState(); g.translateBy(x: c.x, y: c.y); g.rotate(by: ang)
        g.addEllipse(in: CGRect(x: -lr, y: -lr, width: 2 * lr, height: 2 * lr)); g.clip()
        cover(g, a.cover, CGRect(x: -lr, y: -lr, width: 2 * lr, height: 2 * lr))
        g.restoreGState()
        UIColor(white: 0.02, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - 3, y: c.y - 3, width: 6, height: 6))
        let L = layout(i.line, font: serif(31, italic: true), width: zw, origin: CGPoint(x: zx, y: 0), align: .center, lineH: 1.0, maxLines: 4)
        let top: CGFloat = 330
        for (k, w) in L.words.enumerated() {
            let p = ease((t - appear(k, L.words.count, dur)) / 0.5)
            guard p > 0 else { continue }
            (w.s as NSString).draw(at: CGPoint(x: w.r.minX, y: top + w.r.minY + (1 - p) * 8), withAttributes: [.font: L.font, .foregroundColor: UIColor(white: 1, alpha: p)])
        }
        if let n = i.next, !n.isEmpty { say(n, serif(15, italic: false), UIColor(white: 1, alpha: 0.5), in: CGRect(x: zx, y: top + L.height + 10, width: zw, height: 40)) }
    }

    // Poster (Chroma): the whole screen one bright colour from the cover, lighter at the top; the line huge in condensed
    // capitals, left-aligned, dark until each word is sung, then white; the credit in small spaced capitals under it.
    private static func poster(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, al: CGFloat = 0
        a.tint.getHue(&h, saturation: &s, brightness: &b, alpha: &al)
        let top = UIColor(hue: h, saturation: max(0.62, s), brightness: 0.98, alpha: 1)
        let mid = UIColor(hue: h, saturation: max(0.7, s), brightness: 0.78, alpha: 1)
        let low = UIColor(hue: h, saturation: max(0.7, s), brightness: 0.36, alpha: 1)
        let grad = CGGradient(colorsSpace: nil, colors: [top.cgColor, mid.cgColor, low.cgColor] as CFArray, locations: [0.1, 0.55, 1])!
        g.drawLinearGradient(grad, start: .zero, end: CGPoint(x: 0, y: H), options: [])
        let ink = UIColor(white: 0.05, alpha: 1)
        let L = layout(i.line.uppercased(), font: condensed(52), width: zw, origin: CGPoint(x: zx, y: 0), align: .left, lineH: 0.88, kern: -0.6, maxLines: 6)
        let y0 = max(zy + 40, (zy + zb) / 2 - L.height / 2 - 10)
        for (k, w) in L.words.enumerated() {
            let p = t - appear(k, L.words.count, dur)
            let col = p > 0 ? UIColor.white.blended(with: ink, by: CGFloat(max(0, 1 - p / 0.18))) : ink
            (w.s as NSString).draw(at: CGPoint(x: w.r.minX, y: y0 + w.r.minY), withAttributes: [.font: L.font, .foregroundColor: col, .kern: -0.6])
        }
        say("\(i.title.uppercased()) — \(i.artist.uppercased())", .systemFont(ofSize: 10, weight: .bold), ink.withAlphaComponent(0.85), in: CGRect(x: zx, y: y0 + L.height + 12, width: zw, height: 16), align: .left, kern: 1.6)
    }

    // Messages (Chroma): a dark screen, "Song · Artist" small above, the last line as their grey bubble, the line now as
    // your blue reply (typed first), and their typing dots under it.
    private static func messages(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        flat(g, UIColor(red: 0.04, green: 0.04, blue: 0.05, alpha: 1))
        say("\(i.title) · \(i.artist)", .systemFont(ofSize: 10, weight: .medium), UIColor(white: 1, alpha: 0.55), in: CGRect(x: zx, y: 205, width: zw, height: 16))
        let f = UIFont.systemFont(ofSize: 15, weight: .regular)
        func box(_ s: String) -> CGSize {
            let b = (s as NSString).boundingRect(with: CGSize(width: 220, height: 300), options: [.usesLineFragmentOrigin], attributes: [.font: f], context: nil)
            return CGSize(width: ceil(b.width) + 26, height: min(300, ceil(b.height)) + 16)
        }
        func bubble(_ s: String, _ r: CGRect, mine: Bool, scale: CGFloat = 1, alpha: CGFloat = 1) {
            g.saveGState()
            let anchor = CGPoint(x: mine ? r.maxX : r.minX, y: r.maxY)
            g.translateBy(x: anchor.x, y: anchor.y); g.scaleBy(x: scale, y: scale); g.translateBy(x: -anchor.x, y: -anchor.y)
            (mine ? UIColor(red: 0.04, green: 0.42, blue: 1, alpha: alpha) : UIColor(white: 0.17, alpha: alpha)).setFill()
            UIBezierPath(roundedRect: r, cornerRadius: 15).fill()
            (s as NSString).draw(with: r.insetBy(dx: 13, dy: 8), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: [.font: f, .foregroundColor: UIColor(white: 1, alpha: alpha)], context: nil)
            g.restoreGState()
        }
        var y: CGFloat = 230
        if let p = i.prev, !p.isEmpty { let b = box(p); bubble(p, CGRect(x: zx, y: y, width: b.width, height: b.height), mine: false); y += b.height + 10 }
        let b = box(i.line), typing = min(0.6, dur * 0.15), p = t - typing
        if p > 0 {
            bubble(i.line, CGRect(x: zx + zw - b.width, y: y, width: b.width, height: b.height), mine: true, scale: back(p / 0.3) * 0.15 + 0.85, alpha: min(1, CGFloat(p) / 0.1))
            y += b.height + 10
        }
        let d = CGRect(x: zx, y: y, width: 52, height: 30)
        UIColor(white: 0.17, alpha: 1).setFill(); UIBezierPath(roundedRect: d, cornerRadius: 15).fill()
        for k in 0..<3 {
            let lift = CGFloat(max(0, sin((t * 6) - Double(k) * 0.9))) * 3
            UIColor(white: 1, alpha: 0.5).setFill(); g.fillEllipse(in: CGRect(x: d.minX + 12 + CGFloat(k) * 10, y: d.midY - 3 - lift, width: 7, height: 7))
        }
    }

    // Polaroid (Chroma): a dark screen, the cover as an instant photo tilted a little under the clock, the line written
    // on its white strip by hand.
    private static func polaroid(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        let grad = CGGradient(colorsSpace: nil, colors: [UIColor(white: 0.2, alpha: 1).cgColor, UIColor(white: 0.1, alpha: 1).cgColor] as CFArray, locations: [0, 1])!
        g.drawLinearGradient(grad, start: .zero, end: CGPoint(x: 0, y: H), options: [])
        g.saveGState()
        g.translateBy(x: 300, y: 165); g.rotate(by: 0.045 + 0.012 * CGFloat(sin(t / 3.4 * 2 * .pi)))
        let card = CGRect(x: -118, y: 0, width: 236, height: 306)
        g.setShadow(offset: CGSize(width: 0, height: 12), blur: 24, color: UIColor.black.withAlphaComponent(0.55).cgColor)
        UIColor(red: 0.97, green: 0.96, blue: 0.94, alpha: 1).setFill(); g.fill(card)
        g.setShadow(offset: .zero, blur: 0, color: nil)
        cover(g, a.cover, CGRect(x: card.minX + 14, y: card.minY + 14, width: card.width - 28, height: card.width - 28))
        let hand = UIFont(name: "Noteworthy-Bold", size: 17) ?? serif(17, italic: true)
        let strip = CGRect(x: card.minX + 14, y: card.minY + card.width - 6, width: card.width - 28, height: card.height - card.width - 8)
        let reveal = ease(t / max(0.6, dur * 0.7))
        g.saveGState(); g.clip(to: CGRect(x: strip.minX, y: strip.minY, width: strip.width * reveal + 2, height: strip.height))
        say(i.line, hand, UIColor(white: 0.14, alpha: 1), in: strip)
        g.restoreGState()
        g.restoreGState()
    }

    // Stickers (Chroma): the cover fills the screen; each word lands as a cut-out label, white with black type or black
    // with white type, slightly askew.
    private static func stickers(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        fullCover(g, a, t, dim: 0.2)
        let words = Array(i.line.lowercased().split(separator: " ").map(String.init).prefix(14))
        let fonts = [rounded(30, .heavy), UIFont.systemFont(ofSize: 30, weight: .black), serif(32, italic: false, weight: .heavy)]
        var seed: UInt32 = 2166136261
        for u in i.line.unicodeScalars { seed = (seed ^ u.value) &* 16777619 }
        seed |= 1
        func rnd() -> CGFloat { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return CGFloat(seed % 1000) / 1000 }
        var x: CGFloat = zx, y: CGFloat = 215, rowH: CGFloat = 0
        for (k, w) in words.enumerated() {
            let f = fonts[Int(rnd() * 3) % 3], dark = (k + Int(rnd() * 2)) % 2 == 0, rot = (rnd() - 0.5) * 0.12
            let sz = (w as NSString).size(withAttributes: [.font: f])
            let bw = min(zw, sz.width + 16), bh = sz.height + 4
            if x + bw > zx + zw { x = zx; y += rowH + 8; rowH = 0 }
            if y + bh > zb { break }
            let p = t - appear(k, words.count, dur)
            if p > 0 {
                let sc = 1 + 0.5 * (1 - ease(p / 0.15)), al = min(1, CGFloat(p) / 0.05)
                g.saveGState()
                g.translateBy(x: x + bw / 2, y: y + bh / 2); g.rotate(by: rot); g.scaleBy(x: sc, y: sc)
                let r = CGRect(x: -bw / 2, y: -bh / 2, width: bw, height: bh)
                g.setShadow(offset: CGSize(width: 2, height: 3), blur: 4, color: UIColor.black.withAlphaComponent(0.4 * al).cgColor)
                (dark ? UIColor(white: 0.06, alpha: al) : UIColor(white: 1, alpha: al)).setFill(); g.fill(r)
                g.setShadow(offset: .zero, blur: 0, color: nil)
                (w as NSString).draw(at: CGPoint(x: r.minX + 8, y: r.minY + 2), withAttributes: [.font: f, .foregroundColor: dark ? UIColor(white: 1, alpha: al) : UIColor(white: 0.04, alpha: al)])
                g.restoreGState()
            }
            x += bw + 8; rowH = max(rowH, bh)
        }
    }

    // Moving cover (between lines, songs without lyrics, or the Cover style): the cover floats and turns a little in
    // light, a glint passes across it, the title and artist under it. One clip per song, an exact 6 s loop.
    private static func coverMotion(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.28)
        let ph = t / dur * 2 * .pi
        let side: CGFloat = 300, c = CGPoint(x: CGFloat(W) / 2, y: 330 + 6 * CGFloat(sin(ph)))
        let turn = CGFloat(sin(ph)) * 0.09
        g.saveGState()
        g.translateBy(x: c.x, y: c.y)
        var tr = CATransform3DIdentity; tr.m34 = -1 / 900
        tr = CATransform3DRotate(tr, turn, 0, 1, 0)
        tr = CATransform3DRotate(tr, CGFloat(cos(ph)) * 0.05, 1, 0, 0)
        g.concatenate(CATransform3DGetAffineTransform(tr))
        g.scaleBy(x: cos(turn), y: 1)
        let r = CGRect(x: -side / 2, y: -side / 2, width: side, height: side)
        g.setShadow(offset: CGSize(width: -turn * 140, height: 22), blur: 40, color: UIColor.black.withAlphaComponent(0.65).cgColor)
        UIColor.black.setFill(); UIBezierPath(roundedRect: r, cornerRadius: 10).fill()
        g.setShadow(offset: .zero, blur: 0, color: nil)
        cover(g, a.cover, r, radius: 10)
        // the glint: a soft diagonal band crossing once per loop
        let gx = CGFloat((t / dur).truncatingRemainder(dividingBy: 1)) * (side * 2.4) - side * 1.2
        g.saveGState(); UIBezierPath(roundedRect: r, cornerRadius: 10).addClip()
        let band = CGGradient(colorsSpace: nil, colors: [UIColor(white: 1, alpha: 0).cgColor, UIColor(white: 1, alpha: 0.28).cgColor, UIColor(white: 1, alpha: 0).cgColor] as CFArray, locations: [0, 0.5, 1])!
        g.drawLinearGradient(band, start: CGPoint(x: gx - 90, y: -side / 2), end: CGPoint(x: gx + 90, y: side / 2), options: [])
        g.restoreGState()
        g.restoreGState()
        // (the title and artist are on the Lock Screen's own player just below)
    }
}

private extension UIColor {
    // a mix of two colours (k = how much of `other`)
    func blended(with other: UIColor, by k: CGFloat) -> UIColor {
        var r1: CGFloat = 0, g1: CGFloat = 0, b1: CGFloat = 0, a1: CGFloat = 0, r2: CGFloat = 0, g2: CGFloat = 0, b2: CGFloat = 0, a2: CGFloat = 0
        getRed(&r1, green: &g1, blue: &b1, alpha: &a1); other.getRed(&r2, green: &g2, blue: &b2, alpha: &a2)
        let t = max(0, min(1, k))
        return UIColor(red: r1 + (r2 - r1) * t, green: g1 + (g2 - g1) * t, blue: b1 + (b2 - b1) * t, alpha: a1 + (a2 - a1) * t)
    }
}
