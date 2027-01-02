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
