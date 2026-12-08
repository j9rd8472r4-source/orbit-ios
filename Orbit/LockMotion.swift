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
        let L = layout(i.line, font: .systemFont(ofSize: bold ? 64 : 52, weight: bold ? .heavy : .semibold), width: 500, origin: CGPoint(x: 50, y: 0), align: .left, lineH: 1.04)
        let top = (CGFloat(H) - L.height) / 2 - 30
        for (k, w) in L.words.enumerated() {
            let p = ease((t - appear(k, L.words.count, dur)) / 0.42)
            guard p > 0 else { continue }
            let att: [NSAttributedString.Key: Any] = [.font: L.font, .foregroundColor: UIColor(white: 1, alpha: p)]
            (w.s as NSString).draw(at: CGPoint(x: w.r.minX, y: top + w.r.minY + (1 - p) * 26), withAttributes: att)
        }
        if let n = i.next, !n.isEmpty {
            say(n, .systemFont(ofSize: 26, weight: .semibold), UIColor(white: 1, alpha: 0.38), in: CGRect(x: 50, y: top + L.height + 26, width: 500, height: 70), align: .left)
        }
    }

    // Poster: a colour field from the cover, words slam in huge and condensed, a credit strip at the foot
    private static func poster(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, al: CGFloat = 0
        a.tint.getHue(&h, saturation: &s, brightness: &b, alpha: &al)
        let shift = 0.02 * CGFloat(sin(t / 6 * 2 * .pi))
        let top = UIColor(hue: (h + shift + 1).truncatingRemainder(dividingBy: 1), saturation: max(0.5, s * 0.85), brightness: 1, alpha: 1)
        let mid = UIColor(hue: h, saturation: max(0.6, s), brightness: max(0.75, b), alpha: 1)
        let low = UIColor(hue: h, saturation: min(1, s + 0.1), brightness: max(0.32, b * 0.5), alpha: 1)
        let grad = CGGradient(colorsSpace: nil, colors: [top.cgColor, mid.cgColor, low.cgColor] as CFArray, locations: [0, 0.55, 1])!
        g.drawLinearGradient(grad, start: .zero, end: CGPoint(x: 0, y: H), options: [])
        // halftone dots drifting
        UIColor(white: 0, alpha: 0.07).setFill()
        let off = CGFloat(t * 6).truncatingRemainder(dividingBy: 24)
        for yy in stride(from: CGFloat(-24), to: CGFloat(H), by: 24) { for xx in stride(from: CGFloat(-24), to: CGFloat(W), by: 24) { g.fillEllipse(in: CGRect(x: xx + off, y: yy + off, width: 6, height: 6)) } }
        var r: CGFloat = 0, gg: CGFloat = 0, bb: CGFloat = 0
        mid.getRed(&r, green: &gg, blue: &bb, alpha: &al)
        let ink = 0.299 * r + 0.587 * gg + 0.114 * bb > 0.55 ? UIColor(white: 0.06, alpha: 1) : UIColor.white
        let L = layout(i.line.uppercased(), font: condensed(96), width: 520, origin: CGPoint(x: 40, y: 0), align: .left, lineH: 0.86, kern: -1.5, maxLines: 6)
        let y0 = max(90, (CGFloat(H) - L.height) / 2 - 40)
        for (k, w) in L.words.enumerated() {
            let p = t - appear(k, L.words.count, dur)
            guard p > 0 else { continue }
            let sc = 1 + 0.35 * (1 - back(p / 0.28)) * -1 + 0.35 * (1 - ease(p / 0.2))
            g.saveGState()
            g.translateBy(x: w.r.midX, y: y0 + w.r.midY); g.scaleBy(x: sc, y: sc)
            (w.s as NSString).draw(at: CGPoint(x: -w.r.width / 2, y: -w.r.height / 2), withAttributes: [.font: L.font, .foregroundColor: ink.withAlphaComponent(min(1, CGFloat(p) / 0.08)), .kern: -1.5])
            g.restoreGState()
        }
        ink.withAlphaComponent(0.9).setFill(); g.fill(CGRect(x: 40, y: CGFloat(H) - 96, width: 520, height: 3))
        say("\(i.title.uppercased()) — \(i.artist.uppercased())", .systemFont(ofSize: 18, weight: .bold), ink, in: CGRect(x: 40, y: CGFloat(H) - 82, width: 520, height: 26), align: .left, kern: 2.5)
    }

    // Vinyl: the record spins under a fixed sheen; the line appears word by word in serif italics
    private static func vinyl(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.5)
        let c = CGPoint(x: CGFloat(W) / 2, y: 268), R: CGFloat = 200
        g.saveGState()
        g.setShadow(offset: CGSize(width: 0, height: 16), blur: 34, color: UIColor.black.withAlphaComponent(0.7).cgColor)
        UIColor(white: 0.035, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R))
        g.restoreGState()
        for k in stride(from: R - 8, to: R * 0.42, by: -6) {
            UIColor(white: 1, alpha: k.truncatingRemainder(dividingBy: 18) < 6 ? 0.075 : 0.035).setStroke()
            g.setLineWidth(1); g.strokeEllipse(in: CGRect(x: c.x - k, y: c.y - k, width: 2 * k, height: 2 * k))
        }
        let ang = CGFloat(t / 1.8 * 2 * .pi)   // 33⅓ rpm
        let lr = R * 0.4
        g.saveGState(); g.translateBy(x: c.x, y: c.y); g.rotate(by: ang)
        g.addEllipse(in: CGRect(x: -lr, y: -lr, width: 2 * lr, height: 2 * lr)); g.clip()
        cover(g, a.cover, CGRect(x: -lr, y: -lr, width: 2 * lr, height: 2 * lr))
        g.restoreGState()
        UIColor(white: 0.04, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - 7, y: c.y - 7, width: 14, height: 14))
        g.saveGState()
        g.addEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R)); g.clip()
        let sheen = CGGradient(colorsSpace: nil, colors: [UIColor(white: 1, alpha: 0).cgColor, UIColor(white: 1, alpha: 0.13).cgColor, UIColor(white: 1, alpha: 0).cgColor] as CFArray, locations: [0.38, 0.5, 0.62])!
        g.drawLinearGradient(sheen, start: CGPoint(x: c.x - R, y: c.y - R), end: CGPoint(x: c.x + R, y: c.y + R), options: [])
        g.restoreGState()
        let L = layout(i.line, font: serif(48, italic: true), width: 500, origin: CGPoint(x: 50, y: 520), align: .center, lineH: 1.0, maxLines: 4)
        for (k, w) in L.words.enumerated() {
            let p = ease((t - appear(k, L.words.count, dur)) / 0.5)
            guard p > 0 else { continue }
            (w.s as NSString).draw(at: CGPoint(x: w.r.minX, y: w.r.minY + (1 - p) * 10), withAttributes: [.font: L.font, .foregroundColor: UIColor(white: 1, alpha: p)])
        }
        if let n = i.next, !n.isEmpty { say(n, serif(22, italic: false), UIColor(white: 1, alpha: 0.45), in: CGRect(x: 50, y: 520 + L.height + 14, width: 500, height: 56)) }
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

    // Messages: the last line sits as a grey bubble; dots type for a moment, then the line pops in as a blue reply
    private static func messages(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.5)
        say("\(i.title) · \(i.artist)", .systemFont(ofSize: 18, weight: .medium), UIColor(white: 1, alpha: 0.6), in: CGRect(x: 0, y: 130, width: CGFloat(W), height: 26))
        let f = UIFont.systemFont(ofSize: 32, weight: .regular)
        func box(_ s: String) -> CGSize {
            let b = (s as NSString).boundingRect(with: CGSize(width: 400, height: 400), options: [.usesLineFragmentOrigin], attributes: [.font: f], context: nil)
            return CGSize(width: ceil(b.width) + 44, height: min(400, ceil(b.height)) + 28)
        }
        func bubble(_ s: String, _ r: CGRect, mine: Bool, scale: CGFloat = 1, alpha: CGFloat = 1) {
            g.saveGState()
            let anchor = CGPoint(x: mine ? r.maxX : r.minX, y: r.maxY)
            g.translateBy(x: anchor.x, y: anchor.y); g.scaleBy(x: scale, y: scale); g.translateBy(x: -anchor.x, y: -anchor.y)
            (mine ? UIColor(red: 0.16, green: 0.45, blue: 1, alpha: alpha) : UIColor(white: 1, alpha: 0.2 * alpha)).setFill()
            UIBezierPath(roundedRect: r, cornerRadius: 26).fill()
            (s as NSString).draw(with: r.insetBy(dx: 22, dy: 14), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: [.font: f, .foregroundColor: UIColor(white: 1, alpha: alpha)], context: nil)
            g.restoreGState()
        }
        var y: CGFloat = 190
        if let p = i.prev, !p.isEmpty { let b = box(p); bubble(p, CGRect(x: 40, y: y, width: b.width, height: b.height), mine: false); y += b.height + 16 }
        let b = box(i.line), typing = min(0.7, dur * 0.18)
        if t < typing {
            let d = CGRect(x: CGFloat(W) - 40 - 96, y: y, width: 96, height: 54)
            UIColor(red: 0.16, green: 0.45, blue: 1, alpha: 0.9).setFill(); UIBezierPath(roundedRect: d, cornerRadius: 27).fill()
            for k in 0..<3 {
                let bob = CGFloat(sin((t * 7) - Double(k) * 0.8)) * 4
                UIColor(white: 1, alpha: 0.85).setFill(); g.fillEllipse(in: CGRect(x: d.minX + 22 + CGFloat(k) * 20, y: d.midY - 6 + bob, width: 12, height: 12))
            }
        } else {
            let p = t - typing
            bubble(i.line, CGRect(x: CGFloat(W) - 40 - b.width, y: y, width: b.width, height: b.height), mine: true, scale: back(p / 0.32) * 0.15 + 0.85 + 0.0, alpha: min(1, CGFloat(p) / 0.1))
            if p > 0.4 { say("Delivered", .systemFont(ofSize: 15, weight: .medium), UIColor(white: 1, alpha: 0.5 * min(1, CGFloat(p - 0.4) / 0.3)), in: CGRect(x: 40, y: y + b.height + 6, width: CGFloat(W) - 80, height: 20), align: .right) }
        }
    }

    // Polaroid: the photo sways on its tape; the line writes itself on the strip from left to right
    private static func polaroid(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.55)
        g.saveGState()
        g.translateBy(x: CGFloat(W) / 2, y: 120); g.rotate(by: -0.04 + 0.025 * CGFloat(sin(t / 3.2 * 2 * .pi)))
        let card = CGRect(x: -230, y: 20, width: 460, height: 560)
        g.setShadow(offset: CGSize(width: 0, height: 18), blur: 36, color: UIColor.black.withAlphaComponent(0.6).cgColor)
        UIColor(red: 0.97, green: 0.96, blue: 0.93, alpha: 1).setFill(); g.fill(card)
        g.setShadow(offset: .zero, blur: 0, color: nil)
        cover(g, a.cover, CGRect(x: card.minX + 26, y: card.minY + 26, width: card.width - 52, height: card.width - 52))
        UIColor(white: 1, alpha: 0.55).setFill()
        g.saveGState(); g.translateBy(x: 0, y: card.minY + 2); g.rotate(by: 0.06); g.fill(CGRect(x: -64, y: -18, width: 128, height: 34)); g.restoreGState()
        let hand = UIFont(name: "Noteworthy-Bold", size: 34) ?? serif(34, italic: true)
        let strip = CGRect(x: card.minX + 26, y: card.minY + card.width - 14, width: card.width - 52, height: 120)
        let reveal = ease(t / max(0.6, dur * 0.7))
        g.saveGState(); g.clip(to: CGRect(x: strip.minX, y: strip.minY, width: strip.width * reveal + 4, height: strip.height))
        say(i.line, hand, UIColor(white: 0.12, alpha: 1), in: strip)
        g.restoreGState()
        g.restoreGState()
    }

    // Stickers: every word is slapped on as a cut-out sticker, one after another
    private static func stickers(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.3)
        let words = Array(i.line.split(separator: " ").map(String.init).prefix(14))
        let palette: [(UIColor, UIColor)] = [(.white, .black), (UIColor(white: 0.08, alpha: 1), .white), (UIColor(red: 1, green: 0.18, blue: 0.53, alpha: 1), .white),
                                             (UIColor(red: 0.78, green: 1, blue: 0.18, alpha: 1), .black), (UIColor(red: 0.24, green: 0.36, blue: 1, alpha: 1), .white), (UIColor(red: 1, green: 0.62, blue: 0.1, alpha: 1), .black)]
        let fonts = [UIFont.systemFont(ofSize: 50, weight: .black), serif(54, italic: true, weight: .bold), rounded(50, .heavy), condensed(58)]
        var seed: UInt32 = 2166136261
        for u in i.line.unicodeScalars { seed = (seed ^ u.value) &* 16777619 }
        seed |= 1
        func rnd() -> CGFloat { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return CGFloat(seed % 1000) / 1000 }
        var x: CGFloat = 50, y: CGFloat = 170, rowH: CGFloat = 0
        for (k, w) in words.enumerated() {
            let f = fonts[Int(rnd() * 4) % 4], (bg, fg) = palette[(k + Int(rnd() * 6)) % palette.count], rot = (rnd() - 0.5) * 0.18
            let sz = (w as NSString).size(withAttributes: [.font: f])
            let bw = sz.width + 26, bh = sz.height + 10
            if x + bw > CGFloat(W) - 44 { x = 50; y += rowH + 14; rowH = 0 }
            if y + bh > CGFloat(H) - 70 { break }
            let p = t - appear(k, words.count, dur)
            if p > 0 {
                let sc = 1 + 0.6 * (1 - ease(p / 0.16)), al = min(1, CGFloat(p) / 0.06)
                g.saveGState()
                g.translateBy(x: x + bw / 2, y: y + bh / 2); g.rotate(by: rot + (1 - ease(p / 0.16)) * 0.25); g.scaleBy(x: sc, y: sc)
                let r = CGRect(x: -bw / 2, y: -bh / 2, width: bw, height: bh)
                g.setShadow(offset: CGSize(width: 3, height: 5 * sc), blur: 5 * sc, color: UIColor.black.withAlphaComponent(0.45 * al).cgColor)
                bg.withAlphaComponent(al).setFill(); g.fill(r)
                g.setShadow(offset: .zero, blur: 0, color: nil)
                (w as NSString).draw(at: CGPoint(x: r.minX + 13, y: r.minY + 5), withAttributes: [.font: f, .foregroundColor: fg.withAlphaComponent(al)])
                g.restoreGState()
            }
            x += bw + 12; rowH = max(rowH, bh)
        }
    }

    // Moving cover (between lines, songs without lyrics, or the Cover style): the cover floats and turns a little in
    // light, a glint passes across it, the title and artist under it. One clip per song, an exact 6 s loop.
    private static func coverMotion(_ g: CGContext, _ i: LockArt.Input, _ a: Assets, _ t: Double, _ dur: Double) {
        backdrop(g, a, t, dim: 0.28)
        let ph = t / dur * 2 * .pi
        let side: CGFloat = 440, c = CGPoint(x: CGFloat(W) / 2, y: 330 + 8 * CGFloat(sin(ph)))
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
        say(i.title, .systemFont(ofSize: 30, weight: .heavy), .white, in: CGRect(x: 40, y: 590, width: 520, height: 40))
        say(i.artist, .systemFont(ofSize: 22, weight: .semibold), UIColor(white: 1, alpha: 0.6), in: CGRect(x: 40, y: 632, width: 520, height: 30))
    }
}
