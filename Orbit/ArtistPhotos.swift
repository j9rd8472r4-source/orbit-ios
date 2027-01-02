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
    struct Scene: Codable, Equatable { let still: String; let list: String; var video = ""; var small = ""; var cover = false }   // video, small: one stream of the list, for Wi-Fi and for mobile data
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
    /// Of the streams in a playlist the sharpest up to this width, in ordinary colours. nil: none to choose from.
    static func stream(_ text: String, _ base: URL, most: Int) -> String? {
        let l = text.components(separatedBy: .newlines).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }; var all = [(w: Int, rate: Int, url: String)]()
        func of(_ s: String, _ key: String) -> String? { s.range(of: "[:,]" + key + #"=("[^"]*"|[^,]*)"#, options: .regularExpression).map { String(s[$0].drop { $0 != "=" }.dropFirst()).replacingOccurrences(of: "\"", with: "") } }
        for (i, s) in l.enumerated() where s.hasPrefix("#EXT-X-STREAM-INF:") && i + 1 < l.count && !l[i + 1].hasPrefix("#") {
            guard let w = of(s, "RESOLUTION")?.split(separator: "x").first.flatMap({ Int($0) }), (of(s, "VIDEO-RANGE") ?? "SDR") == "SDR", let u = URL(string: l[i + 1], relativeTo: base)?.absoluteString, theirs(u) else { continue }
            all.append((w, Int(of(s, "AVERAGE-BANDWIDTH") ?? of(s, "BANDWIDTH") ?? "") ?? 0, u))
        }
        let fit = all.filter { $0.w <= most }, w = fit.map(\.w).max() ?? all.map(\.w).min(), same = all.filter { $0.w == w }
        return (same.filter { $0.rate <= 8_000_000 }.max { $0.rate < $1.rate } ?? same.min { $0.rate < $1.rate })?.url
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
