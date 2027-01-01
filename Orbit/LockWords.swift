import Foundation

// A song's timed lyrics for the Lock Screen when the page is asleep: LRCLIB (lrclib.net), the free lyrics database the page
// uses too (Web/core-lyrics.js). Only title and artist are sent.
enum LockWords {
    private struct Hit: Decodable { let duration: Double?; let syncedLyrics: String? }

    static func find(_ t: Track) async -> [(t: Double, text: String)]? {
        guard let artist = t.artists?.first?.name, !artist.isEmpty else { return nil }
        var title = t.title.replacingOccurrences(of: #"\s*[(\[](feat\.?|ft\.?|with|prod\.?|official|lyric|audio|video|remaster)[^)\]]*[)\]]"#, with: "", options: [.regularExpression, .caseInsensitive])
        title = title.replacingOccurrences(of: #"\s+-\s+[^-]*(remaster|version|edit|mix|live|mono|stereo)[^-]*$"#, with: "", options: [.regularExpression, .caseInsensitive])
        var c = URLComponents(string: "https://lrclib.net/api/search")!
        c.queryItems = [.init(name: "track_name", value: title), .init(name: "artist_name", value: artist)]
        guard let url = c.url else { return nil }
        var r = URLRequest(url: url, timeoutInterval: 15)
        r.setValue("Orbit (personal music player)", forHTTPHeaderField: "User-Agent")
        guard let (d, res) = try? await URLSession.shared.data(for: r), (res as? HTTPURLResponse)?.statusCode == 200,
              let hits = try? JSONDecoder().decode([Hit].self, from: d) else { return nil }
        let length = t.duration ?? 0
        let good = hits.filter { h in h.syncedLyrics?.isEmpty == false && (length <= 0 || abs((h.duration ?? length) - length) <= 4) }
            .min { a, b in abs((a.duration ?? length + 1) - length) < abs((b.duration ?? length + 1) - length) }
        guard let text = good?.syncedLyrics else { return nil }
        let l = lines(text)
        return l.isEmpty ? nil : l
    }

    /// "[01:02.34] words": several times on one line repeat it.
    static func lines(_ lrc: String) -> [(t: Double, text: String)] {
        let stamp = try! NSRegularExpression(pattern: #"\[(\d{1,3}):(\d{1,2}(?:\.\d{1,3})?)\]"#)
        var out: [(t: Double, text: String)] = []
        for row in lrc.components(separatedBy: .newlines) {
            let s = row as NSString, all = stamp.matches(in: row, range: NSRange(location: 0, length: s.length))
            guard let last = all.last else { continue }
            let text = String(s.substring(from: last.range.upperBound).trimmingCharacters(in: .whitespaces).prefix(140))
            for m in all { out.append((Double(s.substring(with: m.range(at: 1)))! * 60 + Double(s.substring(with: m.range(at: 2)))!, text)) }
        }
        return Array(out.sorted { $0.t < $1.t }.prefix(500))
    }
}
