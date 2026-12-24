import UIKit

// Orbit Lab: Lock Screen styles. The line being sung is drawn into the Now Playing artwork (the Lock Screen's big
// picture), in one of seven looks: Vinyl, Poster, Messages, Polaroid, Stickers, Bold, Plain. Drawn natively, so it
// keeps working while the phone is locked and the page is asleep. One square image per line change (a few a minute),
// cached per song, made off the main thread. Original drawing code.
enum LockArt {
    static let styles: Set<String> = ["prompt", "log", "vinyl", "poster", "messages", "polaroid", "stickers", "bold", "plain"]
    static let side: CGFloat = 1000

    struct Input {
        var style: String
        var cover: UIImage?
        var line: String
        var prev: String?
        var next: String?
        var title: String
        var artist: String
        var tint: UIColor
    }

    static func render(_ i: Input) -> UIImage {
        let f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        return UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: f).image { ctx in
            let g = ctx.cgContext
            switch i.style {
            case "poster": poster(g, i)
            case "messages": messages(g, i)
            case "polaroid": polaroid(g, i)
            case "stickers": stickers(g, i)
            case "vinyl": vinyl(g, i)
            default: plain(g, i, bold: i.style == "bold")
            }
        }
    }

    // MARK: - pieces

    private static func blurred(_ img: UIImage?, dim: CGFloat) -> UIImage? {
        guard let img, let ci = CIImage(image: img) else { return nil }
        let clamp = ci.clampedToExtent()
        guard let blur = CIFilter(name: "CIGaussianBlur", parameters: [kCIInputImageKey: clamp, kCIInputRadiusKey: 36]),
              let out = blur.outputImage?.cropped(to: ci.extent) else { return nil }
        let sat = CIFilter(name: "CIColorControls", parameters: [kCIInputImageKey: out, kCIInputSaturationKey: 1.4, kCIInputBrightnessKey: -dim])?.outputImage ?? out
        guard let cg = CIContext(options: [.useSoftwareRenderer: false]).createCGImage(sat, from: ci.extent) else { return nil }
        return UIImage(cgImage: cg)
    }
    private static func fill(_ g: CGContext, _ img: UIImage?, _ r: CGRect) {
        guard let img else { return }
        let s = max(r.width / img.size.width, r.height / img.size.height)
        let w = img.size.width * s, h = img.size.height * s
        g.saveGState(); g.clip(to: r)
        img.draw(in: CGRect(x: r.midX - w / 2, y: r.midY - h / 2, width: w, height: h))
        g.restoreGState()
    }
    private static func background(_ g: CGContext, _ i: Input, dim: CGFloat = 0.22) {
        UIColor(white: 0.06, alpha: 1).setFill(); g.fill(CGRect(x: 0, y: 0, width: side, height: side))
        fill(g, blurred(i.cover, dim: dim), CGRect(x: 0, y: 0, width: side, height: side))
    }
    @discardableResult
    private static func text(_ s: String, font: UIFont, color: UIColor, in r: CGRect, align: NSTextAlignment = .left, lineHeight: CGFloat = 1.05, shadow: NSShadow? = nil, kern: CGFloat = 0, fit: Bool = true) -> CGRect {
        var f = font
        func attrs(_ f: UIFont) -> [NSAttributedString.Key: Any] {
            let p = NSMutableParagraphStyle(); p.alignment = align; p.lineHeightMultiple = lineHeight; p.lineBreakMode = .byWordWrapping
            var a: [NSAttributedString.Key: Any] = [.font: f, .foregroundColor: color, .paragraphStyle: p, .kern: kern]
            if let shadow { a[.shadow] = shadow }
            return a
        }
        var box = (s as NSString).boundingRect(with: CGSize(width: r.width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin], attributes: attrs(f), context: nil)
        while fit, box.height > r.height, f.pointSize > 18 {
            f = f.withSize(f.pointSize * 0.92)
            box = (s as NSString).boundingRect(with: CGSize(width: r.width, height: .greatestFiniteMagnitude), options: [.usesLineFragmentOrigin], attributes: attrs(f), context: nil)
        }
        let out = CGRect(x: r.minX, y: r.minY, width: r.width, height: min(r.height, ceil(box.height)))
        (s as NSString).draw(with: out, options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: attrs(f), context: nil)
        return out
    }
    private static func font(_ name: String, _ size: CGFloat, fallback: UIFont.Weight = .bold, italic: Bool = false) -> UIFont {
        if let f = UIFont(name: name, size: size) { return f }
        var base = UIFont.systemFont(ofSize: size, weight: fallback)
        if italic, let d = base.fontDescriptor.withSymbolicTraits(.traitItalic) { base = UIFont(descriptor: d, size: size) }
        return base
    }
    private static func serif(_ size: CGFloat, italic: Bool) -> UIFont {
        let d = UIFont.systemFont(ofSize: size, weight: .regular).fontDescriptor.withDesign(.serif) ?? UIFont.systemFont(ofSize: size).fontDescriptor
        let di = italic ? (d.withSymbolicTraits(.traitItalic) ?? d) : d
        return UIFont(descriptor: di, size: size)
    }
    private static func condensed(_ size: CGFloat) -> UIFont {
        let base = UIFont.systemFont(ofSize: size, weight: .black)
        if let d = base.fontDescriptor.withSymbolicTraits(.traitCondensed) { return UIFont(descriptor: d, size: size) }
        return base
    }
    private static func coverSquare(_ g: CGContext, _ img: UIImage?, _ r: CGRect, radius: CGFloat = 0) {
        g.saveGState()
        if radius > 0 { UIBezierPath(roundedRect: r, cornerRadius: radius).addClip() }
        if let img { fill(g, img, r) } else { UIColor(white: 0.15, alpha: 1).setFill(); g.fill(r) }
        g.restoreGState()
    }

    // MARK: - styles

    // Plain / Bold: the cover blurred, the line large; the next line small and dim under it
    private static func plain(_ g: CGContext, _ i: Input, bold: Bool) {
        background(g, i, dim: 0.28)
        let r = text(i.line, font: .systemFont(ofSize: bold ? 92 : 74, weight: bold ? .heavy : .semibold), color: .white, in: CGRect(x: 70, y: 300, width: side - 140, height: 420), lineHeight: 1.02)
        if let n = i.next, !n.isEmpty { text(n, font: .systemFont(ofSize: 40, weight: .semibold), color: UIColor(white: 1, alpha: 0.45), in: CGRect(x: 70, y: r.maxY + 26, width: side - 140, height: 160)) }
    }

    // Vinyl: the cover as a record label on a black disc, the line in italic serif under it
    private static func vinyl(_ g: CGContext, _ i: Input) {
        UIColor(white: 0.05, alpha: 1).setFill(); g.fill(CGRect(x: 0, y: 0, width: side, height: side))
        fill(g, blurred(i.cover, dim: 0.45), CGRect(x: 0, y: 0, width: side, height: side))
        let c = CGPoint(x: side / 2, y: 330), R: CGFloat = 250
        g.saveGState()
        g.setShadow(offset: CGSize(width: 0, height: 18), blur: 40, color: UIColor.black.withAlphaComponent(0.7).cgColor)
        UIColor(white: 0.04, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R))
        g.restoreGState()
        for k in stride(from: R - 10, to: R * 0.42, by: -7) {   // grooves
            UIColor(white: 1, alpha: k.truncatingRemainder(dividingBy: 21) < 7 ? 0.07 : 0.035).setStroke()
            g.setLineWidth(1.2); g.strokeEllipse(in: CGRect(x: c.x - k, y: c.y - k, width: 2 * k, height: 2 * k))
        }
        g.saveGState()   // a soft sheen across the grooves
        g.addEllipse(in: CGRect(x: c.x - R, y: c.y - R, width: 2 * R, height: 2 * R)); g.clip()
        let sheen = CGGradient(colorsSpace: nil, colors: [UIColor(white: 1, alpha: 0).cgColor, UIColor(white: 1, alpha: 0.12).cgColor, UIColor(white: 1, alpha: 0).cgColor] as CFArray, locations: [0.35, 0.5, 0.65])!
        g.drawLinearGradient(sheen, start: CGPoint(x: c.x - R, y: c.y - R), end: CGPoint(x: c.x + R, y: c.y + R), options: [])
        g.restoreGState()
        let lr: CGFloat = R * 0.4
        g.saveGState(); g.addEllipse(in: CGRect(x: c.x - lr, y: c.y - lr, width: 2 * lr, height: 2 * lr)); g.clip()
        coverSquare(g, i.cover, CGRect(x: c.x - lr, y: c.y - lr, width: 2 * lr, height: 2 * lr)); g.restoreGState()
        UIColor(white: 0.04, alpha: 1).setFill(); g.fillEllipse(in: CGRect(x: c.x - 9, y: c.y - 9, width: 18, height: 18))
        let r = text(i.line, font: serif(66, italic: true), color: .white, in: CGRect(x: 90, y: 630, width: side - 180, height: 230), align: .center, lineHeight: 0.98)
        if let n = i.next, !n.isEmpty { text(n, font: serif(34, italic: false), color: UIColor(white: 1, alpha: 0.5), in: CGRect(x: 90, y: r.maxY + 18, width: side - 180, height: 90), align: .center) }
    }

    // Poster: a flat field in the cover's colour, the line huge in condensed black capitals, song credit under it
    private static func poster(_ g: CGContext, _ i: Input) {
        var h: CGFloat = 0, s: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        i.tint.getHue(&h, saturation: &s, brightness: &b, alpha: &a)
        let field = UIColor(hue: h, saturation: max(0.55, s), brightness: max(0.72, b), alpha: 1)
        let light = UIColor(hue: h, saturation: max(0.45, s * 0.8), brightness: 1, alpha: 1)
        let grad = CGGradient(colorsSpace: nil, colors: [light.cgColor, field.cgColor, UIColor(hue: h, saturation: min(1, s + 0.1), brightness: max(0.35, b * 0.55), alpha: 1).cgColor] as CFArray, locations: [0, 0.55, 1])!
        g.drawLinearGradient(grad, start: .zero, end: CGPoint(x: 0, y: side), options: [])
        // ink: dark on light fields, white on dark ones
        let lum = 0.299 * Double(field.rgba.r) + 0.587 * Double(field.rgba.g) + 0.114 * Double(field.rgba.b)
        let ink = lum > 0.55 ? UIColor(white: 0.07, alpha: 1) : UIColor.white
        let r = text(i.line.uppercased(), font: condensed(120), color: ink, in: CGRect(x: 64, y: 150, width: side - 128, height: 640), lineHeight: 0.84, kern: -2)
        text("\(i.title.uppercased()) — \(i.artist.uppercased())", font: .systemFont(ofSize: 26, weight: .bold), color: ink, in: CGRect(x: 66, y: r.maxY + 34, width: side - 132, height: 40), kern: 3, fit: false)
    }

    // Messages: the previous line as a grey bubble, the current one as a blue reply, a typing indicator below
    private static func messages(_ g: CGContext, _ i: Input) {
        background(g, i, dim: 0.42)
        text("\(i.title) · \(i.artist)", font: .systemFont(ofSize: 26, weight: .medium), color: UIColor(white: 1, alpha: 0.6), in: CGRect(x: 0, y: 150, width: side, height: 40), align: .center, fit: false)
        var y: CGFloat = 230
        func bubble(_ s: String, mine: Bool) {
            let f = UIFont.systemFont(ofSize: 44, weight: .regular), maxW: CGFloat = 640
            let p = NSMutableParagraphStyle(); p.lineBreakMode = .byWordWrapping
            let att: [NSAttributedString.Key: Any] = [.font: f, .foregroundColor: UIColor.white, .paragraphStyle: p]
            let b = (s as NSString).boundingRect(with: CGSize(width: maxW, height: 400), options: [.usesLineFragmentOrigin], attributes: att, context: nil)
            let w = ceil(b.width) + 64, hgt = min(400, ceil(b.height)) + 40
            let x = mine ? side - 70 - w : 70
            let rect = CGRect(x: x, y: y, width: w, height: hgt)
            (mine ? UIColor(red: 0.16, green: 0.42, blue: 1, alpha: 1) : UIColor(white: 1, alpha: 0.18)).setFill()
            UIBezierPath(roundedRect: rect, cornerRadius: 40).fill()
            (s as NSString).draw(with: rect.insetBy(dx: 32, dy: 20), options: [.usesLineFragmentOrigin, .truncatesLastVisibleLine], attributes: att, context: nil)
            y += hgt + 22
        }
        if let p = i.prev, !p.isEmpty { bubble(p, mine: false) }
        bubble(i.line, mine: true)
        let dots = CGRect(x: 70, y: y + 6, width: 130, height: 76)
        UIColor(white: 1, alpha: 0.18).setFill(); UIBezierPath(roundedRect: dots, cornerRadius: 38).fill()
        UIColor(white: 1, alpha: 0.65).setFill()
        for k in 0..<3 { g.fillEllipse(in: CGRect(x: dots.minX + 30 + CGFloat(k) * 26, y: dots.midY - 8, width: 16, height: 16)) }
    }

    // Polaroid: the cover as an instant photo pinned at an angle, the line handwritten on its strip
    private static func polaroid(_ g: CGContext, _ i: Input) {
        background(g, i, dim: 0.5)
        g.saveGState()
        g.translateBy(x: side / 2, y: side / 2 - 20); g.rotate(by: -0.045)
        let card = CGRect(x: -330, y: -360, width: 660, height: 760)
        g.setShadow(offset: CGSize(width: 0, height: 22), blur: 44, color: UIColor.black.withAlphaComponent(0.6).cgColor)
        UIColor(red: 0.97, green: 0.96, blue: 0.93, alpha: 1).setFill(); g.fill(card)
        g.setShadow(offset: .zero, blur: 0, color: nil)
        coverSquare(g, i.cover, CGRect(x: card.minX + 36, y: card.minY + 36, width: card.width - 72, height: card.width - 72))
        UIColor(white: 1, alpha: 0.55).setFill()   // tape
        g.saveGState(); g.translateBy(x: 0, y: card.minY + 4); g.rotate(by: 0.06); g.fill(CGRect(x: -90, y: -24, width: 180, height: 46)); g.restoreGState()
        let hand = font("PermanentMarker-Regular", 46, fallback: .medium, italic: true)
        text(i.line, font: hand, color: UIColor(white: 0.12, alpha: 1), in: CGRect(x: card.minX + 40, y: card.minY + card.width - 20, width: card.width - 80, height: card.height - card.width), align: .center, lineHeight: 0.95)
        g.restoreGState()
    }

    // Stickers: the cover blurred and darkened, each word a cut-out sticker in alternating colours, slightly rotated
    private static func stickers(_ g: CGContext, _ i: Input) {
        background(g, i, dim: 0.18)
        UIColor(white: 0, alpha: 0.18).setFill(); g.fill(CGRect(x: 0, y: 0, width: side, height: side))
        let words = i.line.split(separator: " ").map(String.init).prefix(14)
        let palette: [(UIColor, UIColor)] = [(.white, .black), (UIColor(white: 0.08, alpha: 1), .white), (UIColor(red: 1, green: 0.18, blue: 0.53, alpha: 1), .white), (UIColor(red: 0.78, green: 1, blue: 0.18, alpha: 1), .black), (UIColor(red: 0.24, green: 0.36, blue: 1, alpha: 1), .white)]
        var x: CGFloat = 80, y: CGFloat = 200, rowH: CGFloat = 0
        let fonts = [font("ArchivoBlack-Regular", 68, fallback: .black), UIFont.systemFont(ofSize: 66, weight: .heavy), serif(74, italic: true), font("PermanentMarker-Regular", 64, fallback: .bold)]
        var seed = UInt32(truncatingIfNeeded: i.line.hashValue & 0xffff) | 1
        func rnd() -> CGFloat { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return CGFloat(seed % 1000) / 1000 }
        for (k, w) in words.enumerated() {
            let f = fonts[Int(rnd() * 4) % 4], (bg, fg) = palette[(k + Int(rnd() * 5)) % palette.count]
            let att: [NSAttributedString.Key: Any] = [.font: f, .foregroundColor: fg]
            let sz = (w as NSString).size(withAttributes: att)
            let box = CGSize(width: sz.width + 34, height: sz.height + 14)
            if x + box.width > side - 70 { x = 80; y += rowH + 18; rowH = 0 }
            if y + box.height > side - 80 { break }
            g.saveGState()
            g.translateBy(x: x + box.width / 2, y: y + box.height / 2); g.rotate(by: (rnd() - 0.5) * 0.14)
            let r = CGRect(x: -box.width / 2, y: -box.height / 2, width: box.width, height: box.height)
            g.setShadow(offset: CGSize(width: 3, height: 6), blur: 6, color: UIColor.black.withAlphaComponent(0.45).cgColor)
            bg.setFill(); g.fill(r)
            g.setShadow(offset: .zero, blur: 0, color: nil)
            (w as NSString).draw(at: CGPoint(x: r.minX + 17, y: r.minY + 7), withAttributes: att)
            g.restoreGState()
            x += box.width + 14; rowH = max(rowH, box.height)
        }
    }
}

private extension UIColor {
    var rgba: (r: CGFloat, g: CGFloat, b: CGFloat) { var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0; getRed(&r, green: &g, blue: &b, alpha: &a); return (r, g, b) }
}

// Orbit Lab: official album covers. YouTube's video thumbnails (i.ytimg.com) are replaced by the album's cover from
// Apple's public iTunes Search API (artist + title), cached for the session. nil when no confident match.
enum OfficialArt {
    private static var cache: [String: URL?] = [:]
    private static let lock = NSLock()
    static func isThumb(_ s: String?) -> Bool { (s ?? "").contains("ytimg.com") }
    static func clean(_ t: String) -> String {
        var s = t
        for p in [#"\s*[\(\[][^\)\]]*(official|video|audio|lyric|visuali[sz]er|mv|hd|4k|remaster)[^\)\]]*[\)\]]"#, #"\s*-\s*(official|lyric|audio).*$"#] {
            s = s.replacingOccurrences(of: p, with: "", options: [.regularExpression, .caseInsensitive])
        }
        return s.trimmingCharacters(in: .whitespaces)
    }
    static func resolve(title: String, artist: String, _ done: @escaping (URL?) -> Void) {
        let key = "\(artist.lowercased())|\(clean(title).lowercased())"
        lock.lock(); let hit = cache[key]; lock.unlock()
        if let hit { return done(hit) }
        var c = URLComponents(string: "https://itunes.apple.com/search")!
        c.queryItems = [URLQueryItem(name: "term", value: "\(artist) \(clean(title))"), URLQueryItem(name: "entity", value: "song"), URLQueryItem(name: "limit", value: "15")]
        guard let url = c.url else { return done(nil) }
        URLSession.shared.dataTask(with: url) { data, _, _ in
            var out: URL? = nil
            if let data, let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let rs = j["results"] as? [[String: Any]] {
                let a0 = artist.lowercased().split(separator: ",").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? ""
                let tt = clean(title).lowercased()
                let variant = try? NSRegularExpression(pattern: "\\b(remix|mix|feat|ft|with|version|live|acoustic|sped|slowed|instrumental|karaoke|edit|demo|reprise)\\b", options: [.caseInsensitive])
                func isVar(_ s: String) -> Bool { variant?.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)) != nil }
                let want = isVar(title)
                func score(_ r: [String: Any]) -> Int {
                    let tn = (r["trackName"] as? String ?? ""), cn = (r["collectionName"] as? String ?? "")
                    var s = tn.lowercased() == tt ? 0 : 1
                    if !want && isVar(tn) { s += 4 }
                    if !want && isVar(cn) { s += 2 }
                    if cn.lowercased().hasSuffix("- single") || cn.lowercased().hasSuffix("- ep") || (r["trackCount"] as? Int ?? 99) <= 3 { s += 1 }
                    return s
                }
                let ok = rs.filter { r in
                    let an = (r["artistName"] as? String ?? "").lowercased(), tn = (r["trackName"] as? String ?? "").lowercased()
                    return !a0.isEmpty && (an.contains(a0) || a0.contains(an)) && (tn.hasPrefix(tt) || tt.hasPrefix(tn) || tn.contains(tt))
                }.min { score($0) < score($1) } ?? rs.first { r in let an = (r["artistName"] as? String ?? "").lowercased(); return !a0.isEmpty && an.contains(a0) }
                if let s = ok?["artworkUrl100"] as? String { out = URL(string: s.replacingOccurrences(of: "100x100bb", with: "1200x1200bb")) }
            }
            lock.lock(); cache[key] = out; lock.unlock()
            done(out)
        }.resume()
    }
}
