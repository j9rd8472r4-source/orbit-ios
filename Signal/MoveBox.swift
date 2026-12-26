import Security
import WebKit

// Moving from the old, separate Signal into Magneto. Apps signed with one Apple ID can share the iPhone's keychain, so the old app
// (version 3.22.1, built with this same file: tools/old-signal) leaves its library and its YouTube sign-in there, on this phone only,
// and Magneto's Signal takes them out and empties the box. The sign-in never reaches a page, the clipboard or a file.
enum MoveBox {
    private static func item(_ what: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.signal.move", kSecAttrAccount as String: what]
    }
    private static func put(_ what: String, _ data: Data) -> Bool {
        SecItemDelete(item(what) as CFDictionary)
        var add = item(what)
        add[kSecValueData as String] = data
        add[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(add as CFDictionary, nil) == errSecSuccess
    }
    private static func get(_ what: String) -> Data? {
        var q = item(what), out: AnyObject?
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        return SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess ? out as? Data : nil
    }
    static func empty() { for what in ["library", "session"] { SecItemDelete(item(what) as CFDictionary) } }

    private static func ours(_ c: HTTPCookie) -> Bool {
        ["youtube.com", "google.com"].contains { c.domain == $0 || c.domain.hasSuffix("." + $0) }
    }
    private static func signedIn(_ all: [HTTPCookie]) -> Bool {
        all.contains { $0.domain.hasSuffix("youtube.com") && ($0.name == "SAPISID" || $0.name == "__Secure-3PAPISID") }
    }

    /// The old app: true when the library is in the box, and whether a sign-in went with it.
    @MainActor static func fill(library: String, from store: WKHTTPCookieStore) async -> (library: Bool, session: Bool) {
        let all = await store.allCookies().filter(ours)
        let cookies: [[String: Any]] = signedIn(all) ? all.map { c in
            var d: [String: Any] = ["name": c.name, "value": c.value, "domain": c.domain, "path": c.path, "secure": c.isSecure, "http": c.isHTTPOnly]
            if let end = c.expiresDate { d["end"] = end.timeIntervalSince1970 }
            return d
        } : []
        let session = !cookies.isEmpty && (try? JSONSerialization.data(withJSONObject: cookies)).map { put("session", $0) } == true
        return (put("library", Data(library.utf8)), session)
    }

    /// Magneto: signs in with what is in the box, unless someone is signed in already. True when it did.
    @MainActor static func signIn(to store: WKHTTPCookieStore) async -> Bool {
        guard let data = get("session"), let list = (try? JSONSerialization.jsonObject(with: data)) as? [[String: Any]] else { return false }
        guard !signedIn(await store.allCookies()) else { return false }
        for d in list {
            guard let name = d["name"] as? String, let value = d["value"] as? String, let domain = d["domain"] as? String else { continue }
            var p: [HTTPCookiePropertyKey: Any] = [.name: name, .value: value, .domain: domain, .path: d["path"] as? String ?? "/"]
            if d["secure"] as? Bool == true { p[.secure] = "TRUE" }
            if d["http"] as? Bool == true { p[HTTPCookiePropertyKey("HttpOnly")] = "TRUE" }
            if let end = d["end"] as? Double { p[.expires] = Date(timeIntervalSince1970: end) }
            if let c = HTTPCookie(properties: p), ours(c) { await store.setCookie(c) }
        }
        return signedIn(await store.allCookies())
    }

    /// The library text ("SIGNAL1:…", bring.js) without its first word, or nil. Only the letters base64 uses, so it is safe in a script.
    static func library() -> String? { get("library").flatMap { String(data: $0, encoding: .utf8) }.flatMap(clean) }
    static func clean(_ text: String) -> String? {
        guard text.hasPrefix("SIGNAL1:"), text.utf8.count < 4_000_000 else { return nil }
        let s = text.dropFirst(8)
        return !s.isEmpty && s.utf8.allSatisfy { (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 43 || $0 == 47 || $0 == 61 } ? String(s) : nil
    }
}
