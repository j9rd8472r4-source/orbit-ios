import Foundation

// What may leave the phone in a log: no logins, codes, e-mail or network addresses, and no web address past its path (YouTube's
// carry your IP address). Song, artist and playlist names stay, because the log is about them; Nozza pastes it himself.
enum Redact {
    private static let rules: [(NSRegularExpression, String)] = [
        (#"(https?://[^\s"'<>?#]+)[?#][^\s"'<>]*"#, "$1"),
        (#"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}"#, "[email]"),
        (#"(?i)\bbearer\s+[^\s"',;]+"#, "Bearer [hidden]"),
        (#"(?i)(["']?[\w.-]*(?:token|secret|passw|cookie|authori[sz]ation|api_?key|session_?id|pairing|\bcode\b)[\w.-]*["']?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;}\]]+)"#, "$1[hidden]"),
        (#"\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b"#, "[address]"),
        (#"\b(?:[0-9a-fA-F]{1,4}:){4,7}[0-9a-fA-F]{1,4}\b"#, "[address]"),
        // long mixed strings are keys of some kind; YouTube's own ids (11, or 24 from UC) are needed to find the song or artist
        (#"\b(?!UC[\w-]{22}\b)(?=[\w-]*\d)(?=[\w-]*[A-Za-z])[\w-]{26,}\b"#, "[long id]"),
    ].map { (try! NSRegularExpression(pattern: $0.0), $0.1) }

    static func clean(_ s: String) -> String {
        rules.reduce(s) { t, r in r.0.stringByReplacingMatches(in: t, range: NSRange(t.startIndex..., in: t), withTemplate: r.1) }
    }

    /// When this install stops opening: the date in the paper Sideloadly signed it with. nil: not known (the simulator, the App Store).
    static func expiry(in profile: Data) -> Date? {
        guard let a = profile.range(of: Data("<?xml".utf8)), let b = profile.range(of: Data("</plist>".utf8), in: a.lowerBound..<profile.endIndex),
              let p = try? PropertyListSerialization.propertyList(from: profile.subdata(in: a.lowerBound..<b.upperBound), format: nil) as? [String: Any] else { return nil }
        return p["ExpirationDate"] as? Date
    }
}
