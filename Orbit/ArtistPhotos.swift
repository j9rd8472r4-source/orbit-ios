import Foundation

// Where good pictures of an artist are online, for the top of their page when no video will do (ArtistLoop.swift): their page on Apple Music
// (found by Apple's own number for them, so never a namesake) and their picture on Deezer. Both are open to everybody, no key. Only the artist's name
// or number is sent. What comes back is checked like everything else: sharp, lit, whole and really them. Tested in tests/clip-check.swift.
enum ArtistPhotos {
    struct Picture: Equatable { let url: String; let own: Bool }   // own: the one they chose for themselves, so everybody in it belongs to it
    static func page(_ id: Int) -> String { "https://music.apple.com/au/artist/\(id)" }
    static func search(_ name: String) -> String {
        var c = URLComponents(string: "https://api.deezer.com/search/artist")!; c.queryItems = [URLQueryItem(name: "q", value: name), URLQueryItem(name: "limit", value: "5")]; return c.url?.absoluteString ?? ""
    }
    // MARK: what Apple already has moving

    /// A looping video Apple made, the still it starts from, and its playlist.
    struct Scene: Codable, Equatable { let still: String; let list: String; var video = ""; var small = ""; var cover = false; var open: String? }   // video, small: one stream of the list, for Wi-Fi and for mobile data; open: the one its opener is cut from (nil: looked up by 6.6.2)
    private static func sections(_ html: String) -> [[String: Any]] {
        guard let a = html.range(of: #"id="serialized-server-data"[^>]*>"#, options: .regularExpression), let b = html.range(of: "</script>", range: a.upperBound..<html.endIndex) else { return [] }
        let any = try? JSONSerialization.jsonObject(with: Data(html[a.upperBound..<b.lowerBound].utf8)), l = (any as? [String: Any])?["data"] as? [Any] ?? any as? [Any]
        return ((l?.first as? [String: Any])?["data"] as? [String: Any])?["sections"] as? [[String: Any]] ?? []
    }
    private static func theirs(_ u: String) -> Bool { guard let x = URL(string: u), x.scheme == "https", let h = x.host else { return false }; return h.hasSuffix(".apple.com") || h.hasSuffix(".mzstatic.com") }
    /// The video on top of an artist's page (album: an album's moving cover), square, since the top of Orbit's page nearly is.
    static func scene(_ html: String, album: Bool = false) -> Scene? {
        guard !album || html.contains("\"motionDetail") || html.contains("\"motionSquare") else { return nil }   // most albums have none, and taking a page apart is work
        guard let s = sections(html).first(where: { let id = $0["id"] as? String ?? ""; return album ? id.hasPrefix("album-detail-header") : id.contains("ArtistDetailHeader") }), let i = (s["items"] as? [[String: Any]])?.first else { return nil }
        for (place, kind) in album ? [("videoArtwork", "motionDetailSquare"), ("videoArtwork", "motionSquareVideo1x1")] : [("videoArtwork", "motionArtistSquare1x1"), ("wideVideoArtwork", "motionArtistWide16x9"), ("wideVideoArtwork", "motionArtistFullscreen16x9")] {
            guard let v = ((i[place] as? [String: Any])?["dictionary"] as? [String: Any])?[kind] as? [String: Any], let list = v["video"] as? String, let u = (v["previewFrame"] as? [String: Any])?["url"] as? String, theirs(list), theirs(u), let cut = u.range(of: "/{w}") else { continue }
            return Scene(still: String(u[..<cut.lowerBound]) + (place == "wideVideoArtwork" ? "/2133x1200bb.jpg" : "/1200x1200bb.jpg"), list: list, cover: album)
        }
        return nil
    }
    static func find(_ name: String) -> String { var c = URLComponents(string: "https://music.apple.com/au/search")!; c.queryItems = [URLQueryItem(name: "term", value: name)]; return c.url?.absoluteString ?? "" }
    /// Apple's number for an artist, from its search page: the name is in the link.
    static func number(_ html: String, _ same: (String) -> Bool) -> Int? {
        guard let r = try? NSRegularExpression(pattern: #"music\.apple\.com/[a-z]{2}/artist/([^/"?]+)/(\d+)"#) else { return nil }
        for m in r.matches(in: html, range: NSRange(html.startIndex..., in: html)) { if let a = Range(m.range(at: 1), in: html), let b = Range(m.range(at: 2), in: html), same(html[a].removingPercentEncoding ?? String(html[a])) { return Int(html[b]) } }
        return nil
    }
    /// Their albums, then their singles, in the order of their page.
    static func albums(_ html: String) -> [String] {
        let all = sections(html); var out = [String]()
        for kind in [".Albums-", ".ArtistSingles-"] {
            for i in all.first(where: { ($0["id"] as? String ?? "").contains(kind) })?["items"] as? [[String: Any]] ?? [] {
                guard let u = (i["contentDescriptor"] as? [String: Any])?["url"] as? String, u.hasPrefix("https://music.apple.com/"), u.contains("/album/"), !out.contains(u) else { continue }; out.append(u)
            }
        }
        return Array(out.prefix(24))
    }
    /// How many pixels wide a video has to be to look sharp on top of a page (1230 high on the largest phones; an album cover stands smaller).
    static func need(_ s: Scene) -> Int { s.still.hasSuffix("/2133x1200bb.jpg") ? 2187 : s.cover ? 920 : 1230 }
    /// Of the streams in a playlist the smallest that is sharp this wide, in ordinary colours, HEVC where there is a choice. light: as little of it as still looks good, to open with. nil: none to choose from.
    static func stream(_ text: String, _ base: URL, need: Int, light: Bool = false) -> String? {
        let l = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }; var all = [(w: Int, rate: Int, fine: Bool, url: String)]()
        func of(_ s: String, _ key: String) -> String? { s.range(of: "[:,]" + key + #"=("[^"]*"|[^,]*)"#, options: .regularExpression).map { String(s[$0].drop { $0 != "=" }.dropFirst()).replacingOccurrences(of: "\"", with: "") } }
        for (i, s) in l.enumerated() where s.hasPrefix("#EXT-X-STREAM-INF:") && i + 1 < l.count && !l[i + 1].hasPrefix("#") {
            guard let w = of(s, "RESOLUTION")?.split(separator: "x").first.flatMap({ Int($0) }), (of(s, "VIDEO-RANGE") ?? "SDR") == "SDR", let u = URL(string: l[i + 1], relativeTo: base)?.absoluteString, theirs(u) else { continue }
            all.append((w, Int(of(s, "AVERAGE-BANDWIDTH") ?? of(s, "BANDWIDTH") ?? "") ?? 0, (of(s, "CODECS") ?? "").hasPrefix("hvc1"), u))
        }
        let easy = all.filter { $0.rate <= 12_000_000 }; if !easy.isEmpty { all = easy }
        let w = all.map(\.w).filter { $0 * 100 >= need * 95 }.min() ?? all.map(\.w).max(), same = all.filter { $0.w == w }, kind = same.contains { $0.fine } ? same.filter(\.fine) : same
        if light { return (kind.filter { $0.rate >= 1_500_000 }.min { $0.rate < $1.rate } ?? kind.max { $0.rate < $1.rate })?.url }
        return (kind.filter { $0.rate <= 8_000_000 }.max { $0.rate < $1.rate } ?? kind.min { $0.rate < $1.rate })?.url
    }

    // MARK: the opener: the first seconds of a video, kept on the phone so that it moves the moment the page opens

    /// Where the first piece of a stream is: the file, the last byte of it and its seconds. nil: locked, not one MP4, or too large to keep.
    static func opener(_ text: String, _ base: URL) -> (url: String, end: Int, seconds: Double)? {
        let l = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }
        guard !l.contains(where: { $0.hasPrefix("#EXT-X-KEY:") && !$0.contains("METHOD=NONE") }), let map = l.first(where: { $0.hasPrefix("#EXT-X-MAP:") }),
              let u = map.range(of: #"URI="[^"]+""#, options: .regularExpression), let r = map.range(of: #"BYTERANGE="\d+@0""#, options: .regularExpression), let head = Int(map[r].filter { $0.isNumber || $0 == "@" }.split(separator: "@")[0]),
              let url = URL(string: String(map[u].dropFirst(5).dropLast()), relativeTo: base)?.absoluteString, theirs(url) else { return nil }
        var d = 0.0, range = [Int]()
        for s in l {
            if s.hasPrefix("#EXTINF:") { d = Double(s.dropFirst(8).prefix { $0 != "," }) ?? 0 } else if s.hasPrefix("#EXT-X-BYTERANGE:") { range = s.dropFirst(17).split(separator: "@").compactMap { Int($0) } }
            else if !s.isEmpty, !s.hasPrefix("#") { guard d > 0.4, let n = range.first, n > 0, (range.count < 2 || range[1] == head), head + n < 8_000_000, URL(string: s, relativeTo: base)?.absoluteString == url else { return nil }; return (url, head + n - 1, d) }
        }
        return nil
    }
    /// Apple's files start their clock at ten seconds: this one starts at nothing, and says how long it is. nil: not a piece of MP4 that can stand alone.
    static func unclock(_ data: Data, seconds: Double) -> Data? {
        var b = [UInt8](data), first: UInt64?, pictures = false
        func n(_ i: Int, _ k: Int) -> UInt64 { b[i..<(i + k)].reduce(0) { $0 << 8 | UInt64($1) } }
        func put(_ v: UInt64, _ i: Int, _ k: Int) { for j in 0..<k { b[i + j] = UInt8(truncatingIfNeeded: v >> UInt64(8 * (k - 1 - j))) } }
        var scale = 0.0
        func walk(_ from: Int, _ to: Int) -> Bool {
            var i = from
            while i < to {
                guard i + 8 <= to else { return false }; var size = Int(n(i, 4)), at = i + 8; let kind = String(decoding: b[(i + 4)..<(i + 8)], as: UTF8.self)
                if size == 1 { guard i + 16 <= to, n(i + 8, 8) < 1 << 40 else { return false }; size = Int(n(i + 8, 8)); at = i + 16 }
                guard size >= at - i, i + size <= to else { return false }; let end = i + size
                switch kind {
                case "moov", "mvex", "moof", "traf", "trak": if !walk(at, end) { return false }
                case "mvhd": let long = at < end && b[at] == 1; guard at + (long ? 32 : 20) <= end else { return false }; scale = Double(n(at + (long ? 20 : 12), 4)); put(UInt64(scale * seconds), at + (long ? 24 : 16), long ? 8 : 4)
                case "edts": if at + 28 <= end, n(at + 4, 4) == 0x656c7374, n(at + 12, 4) > 0 {   // a list that starts with an empty stretch holds the picture back: free space too
                    let long = b[at + 8] == 1; if n(at + 16 + (long ? 8 : 4), long && at + 32 <= end ? 8 : 4) == (long ? UInt64.max : 0xffffffff) { put(0x66726565, i + 4, 4) } }
                case "mehd": guard at + 8 <= end else { return false }; let k = b[at] == 1 ? 8 : 4; guard at + 4 + k <= end else { return false }; put(UInt64(scale * seconds), at + 4, k)
                case "sidx": put(0x66726565, i + 4, 4)   // an index of the whole video: free space now
                case "tfhd": if at + 4 <= end, b[at + 3] & 1 == 1 { return false }   // counts from the start of the whole file
                case "tfdt": guard at + 8 <= end else { return false }; let k = b[at] == 1 ? 8 : 4; guard at + 4 + k <= end else { return false }; let t = n(at + 4, k); if first == nil { first = t }; guard let f = first, t >= f else { return false }; put(t - f, at + 4, k)
                case "mdat": pictures = true
                default: break
                }
                i = end
            }
            return true
        }
        return walk(0, b.count) && first != nil && pictures && scale > 0 ? Data(b) : nil
    }

    /// Their own photo first, then large stills of their videos and the pictures of playlists and interviews about them.
    static func apple(_ html: String) -> [Picture] {
        guard let a = html.range(of: #"id="serialized-server-data"[^>]*>"#, options: .regularExpression), let b = html.range(of: "</script>", range: a.upperBound..<html.endIndex),
              let all = try? JSONSerialization.jsonObject(with: Data(html[a.upperBound..<b.lowerBound].utf8)) as? [String: Any],
              let sections = (((all["data"] as? [Any])?.first as? [String: Any])?["data"] as? [String: Any])?["sections"] as? [[String: Any]] else { return [] }
        var own = [String](), rest = [String]()
        for s in sections {
            let id = s["id"] as? String ?? "", theirs = id.contains("DetailHeader"); guard theirs || ["MusicVideos", "ArtistPlaylists", "MoreToSee"].contains(where: { id.contains(".\($0)-") }) else { continue }
            for i in s["items"] as? [[String: Any]] ?? [] {
                guard let art = i["artwork"] as? [String: Any], let u = ((art["dictionary"] as? [String: Any]) ?? art)["url"] as? String, u.hasPrefix("https://"), let cut = u.range(of: "/{w}") else { continue }
                let base = String(u[..<cut.lowerBound]); if own.contains(base) || rest.contains(base) { continue }
                if theirs { own.append(base) } else { rest.append(base) }
            }
        }
        return own.prefix(1).map { Picture(url: $0 + "/2400x2400bb.jpg", own: true) } + rest.prefix(16).map { Picture(url: $0 + "/1600x1600bb.jpg", own: false) }
    }
    /// The artist of exactly this name with the most listeners there. Without a photo the address has an empty place in it.
    static func deezer(_ d: Data, _ same: (String) -> Bool) -> Picture? {
        struct One: Decodable { let name: String?; let nb_fan: Int?; let picture_xl: String? }; struct All: Decodable { let data: [One]? }
        guard let u = (try? JSONDecoder().decode(All.self, from: d))?.data?.filter({ same($0.name ?? "") }).max(by: { ($0.nb_fan ?? 0) < ($1.nb_fan ?? 0) })?.picture_xl, u.hasPrefix("https://"), !u.contains("/artist//") else { return nil }
        return Picture(url: u.replacingOccurrences(of: "/1000x1000-", with: "/1200x1200-"), own: true)
    }
}
