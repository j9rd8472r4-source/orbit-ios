import Foundation

// The backup file: one JSON document with the library (playlists, covers, likes, plays) and the page's own settings. Logins and
// the link with the laptop stay out, so a copy in another app can never write into the real library's laptop.
enum LibraryFile {
    struct Summary: Equatable { var playlists = 0, songs = 0, covers = 0, likes = 0, plays = 0
        var text: String { "\(playlists) playlist\(playlists == 1 ? "" : "s"), \(covers) cover\(covers == 1 ? "" : "s"), \(likes) like\(likes == 1 ? "" : "s"), \(plays) play\(plays == 1 ? "" : "s")" }
    }
    static let ending = "orbitbackup"
    private static let secret = try! NSRegularExpression(pattern: "token|secret|passw|cookie|auth|pairing|orbitLibrary", options: .caseInsensitive)
    static func isSecret(_ key: String) -> Bool { secret.firstMatch(in: key, range: NSRange(key.startIndex..., in: key)) != nil }

    static func summary(_ library: [String: Any]) -> Summary {
        let p = library["playlists"] as? [[String: Any]] ?? []
        return Summary(playlists: p.count, songs: p.reduce(0) { $0 + (($1["tracks"] as? [Any])?.count ?? 0) }, covers: p.filter { ($0["cover"] as? String)?.isEmpty == false }.count,
                       likes: (library["likes"] as? [Any])?.count ?? 0, plays: (library["history"] as? [Any])?.count ?? 0)
    }
    static func pack(library: String, page: [String: String], app: String, at: Date) -> Data? {
        guard var l = try? JSONSerialization.jsonObject(with: Data(library.utf8)) as? [String: Any] else { return nil }
        for k in ["pc", "base", "outbox", "pcCursor2", "cache"] { l[k] = nil }   // the laptop link, and Home's pages, which are fetched again
        let settings = page.filter { !isSecret($0.key) && $0.value.utf8.count < 1_000_000 }
        return try? JSONSerialization.data(withJSONObject: ["orbitBackup": 1, "app": app, "made": ISO8601DateFormatter().string(from: at), "library": l, "page": settings] as [String: Any])
    }
    struct Opened { var library: String; var page: [String: String]; var made: String; var app: String; var summary: Summary }
    /// nil: this isn't an Orbit backup. forTests: the copy for the test app, which doesn't download the whole library again.
    static func open(_ data: Data, forTests: Bool) -> Opened? {
        guard let o = try? JSONSerialization.jsonObject(with: data) as? [String: Any], o["orbitBackup"] != nil, var l = o["library"] as? [String: Any], (l["v"] as? NSNumber)?.intValue == 1 else { return nil }
        for k in ["pc", "base", "outbox", "pcCursor2"] { l[k] = nil }
        if forTests { for k in ["offlineAll", "offlinePl", "offlineSkip"] { l[k] = nil } }
        guard let d = try? JSONSerialization.data(withJSONObject: l), let s = String(data: d, encoding: .utf8) else { return nil }
        let page = (o["page"] as? [String: String] ?? [:]).filter { !isSecret($0.key) }
        return Opened(library: s, page: page, made: o["made"] as? String ?? "", app: o["app"] as? String ?? "", summary: summary(l))
    }
}
