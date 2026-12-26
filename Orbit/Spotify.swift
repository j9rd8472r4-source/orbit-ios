#if !SIGNAL && !VIDEOS
import UIKit
import AuthenticationServices
import CryptoKit
import Security

// Spotify sign-in, to import your playlists (Library › Create › Import from Spotify). Orbit reads your playlists' names
// and songs; the page then finds each song on YouTube Music and makes an Orbit playlist. Nothing is written to Spotify.
// - Authorization Code with PKCE: a public client, no secret on the phone. Your own Spotify app's Client ID (made once
//   at developer.spotify.com) with the Redirect URI below.
// - Sign-in is Apple's secure web sheet (ASWebAuthenticationSession), not a page inside Orbit: Orbit never sees your password.
// - Tokens live in the Keychain (this device only) and never reach the page; the page gets only names and song details.
// - Read-only scopes. Every request goes to api.spotify.com/v1 with values checked here.
@MainActor
enum Spotify {
    static let redirect = "orbit-spotify://callback"
    private static let scopes = "playlist-read-private playlist-read-collaborative user-library-read"
    private static var session: ASWebAuthenticationSession?
    private static let anchor = Anchor()

    final class Anchor: NSObject, ASWebAuthenticationPresentationContextProviding {
        func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
        }
    }

    // ---- the page's requests (AppScheme /spotify)
    static func handle(_ kind: String, _ params: [String: String]) async throws -> Any {
        switch kind {
        case "status":
            guard load() != nil else { return ["signedIn": false] }
            // signed in once, but Spotify says no now: that is an answer too, not a failed request
            do { return try await me() } catch { Diary.note("spotify", "not signed in: \(error.localizedDescription)"); return ["signedIn": false] }
        case "signin": return try await signIn(client: params["client"] ?? "")
        case "signout": store(nil); return ["signedIn": false]
        case "playlists": return ["playlists": try await playlists()]
        case "tracks": return ["tracks": try await tracks(params["id"] ?? "")]
        case "link": return try await fromLink(params["url"] ?? "")
        default: throw BackendError.message("Unknown Spotify request.")
        }
    }

    // ---- sign-in
    static func isClientId(_ s: String) -> Bool { s.range(of: #"^[0-9a-fA-F]{32}$"#, options: .regularExpression) != nil }

    private static func signIn(client: String) async throws -> [String: Any] {
        guard isClientId(client) else { throw BackendError.message("That isn't a Spotify Client ID (32 letters and numbers).") }
        let verifier = random(64), state = random(24)
        let challenge = Data(SHA256.hash(data: Data(verifier.utf8))).base64EncodedString()
            .replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
        var c = URLComponents(string: "https://accounts.spotify.com/authorize")!
        c.queryItems = [.init(name: "client_id", value: client), .init(name: "response_type", value: "code"),
                        .init(name: "redirect_uri", value: redirect), .init(name: "code_challenge_method", value: "S256"),
                        .init(name: "code_challenge", value: challenge), .init(name: "scope", value: scopes), .init(name: "state", value: state)]
        let callback: URL = try await withCheckedThrowingContinuation { cont in
            let s = ASWebAuthenticationSession(url: c.url!, callbackURLScheme: "orbit-spotify") { url, error in
                if let url { return cont.resume(returning: url) }
                let cancelled = (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin
                cont.resume(throwing: BackendError.message(cancelled ? "Spotify sign-in was cancelled." : "Spotify sign-in didn't finish."))
            }
            s.presentationContextProvider = anchor
            session = s
            if !s.start() { session = nil; cont.resume(throwing: BackendError.message("Couldn't open Spotify's sign-in.")) }
        }
        session = nil
        let items = URLComponents(url: callback, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if let err = items.first(where: { $0.name == "error" })?.value {
            throw BackendError.message(err == "access_denied" ? "You didn't allow Orbit to read your Spotify playlists." : "Spotify said: \(err)")
        }
        guard items.first(where: { $0.name == "state" })?.value == state, let code = items.first(where: { $0.name == "code" })?.value else {
            throw BackendError.message("Spotify's answer didn't match the sign-in. Try again.")
        }
        store(try await token(["grant_type": "authorization_code", "code": code, "redirect_uri": redirect,
                               "client_id": client, "code_verifier": verifier], client: client, old: nil))
        return try await me()
    }

    private static func me() async throws -> [String: Any] {
        let j = try await get("https://api.spotify.com/v1/me")
        return ["signedIn": true, "name": (j["display_name"] as? String) ?? (j["id"] as? String) ?? "Spotify"]
    }

    // ---- your playlists, then a playlist's songs (or your Liked Songs, id "liked")
    private static func playlists() async throws -> [[String: Any]] {
        var out: [[String: Any]] = [], next: String? = "https://api.spotify.com/v1/me/playlists?limit=50"
        while let url = next, out.count < 1000 {
            let j = try await get(url)
            for p in j["items"] as? [[String: Any]] ?? [] {
                guard let id = p["id"] as? String else { continue }
                let images = p["images"] as? [[String: Any]] ?? []
                let count = ((p["tracks"] as? [String: Any])?["total"] as? Int) ?? ((p["items"] as? [String: Any])?["total"] as? Int) ?? 0
                out.append(["id": id, "name": p["name"] as? String ?? "Playlist", "count": count,
                            "image": images.first?["url"] as? String ?? "", "owner": (p["owner"] as? [String: Any])?["display_name"] as? String ?? ""])
            }
            next = j["next"] as? String
        }
        let liked = try? await get("https://api.spotify.com/v1/me/tracks?limit=1")
        out.insert(["id": "liked", "name": "Liked Songs", "count": liked?["total"] as? Int ?? 0, "image": "", "owner": ""], at: 0)
        return out
    }

    private static func tracks(_ id: String) async throws -> [[String: Any]] {
        if id == "liked" { return try await songs(from: "https://api.spotify.com/v1/me/tracks?limit=50") }
        guard id.range(of: #"^[A-Za-z0-9]{22}$"#, options: .regularExpression) != nil else { throw BackendError.message("Invalid playlist.") }
        // Spotify moved a playlist's songs to /items (2025-26); apps made since get errors from the old /tracks. Both, newest first.
        if let found = try? await songs(from: "https://api.spotify.com/v1/playlists/\(id)/items?limit=100"), !found.isEmpty { return found }
        return try await songs(from: "https://api.spotify.com/v1/playlists/\(id)/tracks?limit=100")
    }

    private static func songs(from first: String) async throws -> [[String: Any]] {
        var out: [[String: Any]] = [], next: String? = first
        while let url = next, out.count < 5000 {
            let j = try await get(url)
            for item in j["items"] as? [[String: Any]] ?? [] {
                // songs only: not podcast episodes or files that live only on someone's computer
                guard let t = (item["track"] ?? item["item"]) as? [String: Any], (t["type"] as? String ?? "track") == "track",
                      t["is_local"] as? Bool != true, let name = t["name"] as? String else { continue }
                let album = t["album"] as? [String: Any] ?? [:], images = album["images"] as? [[String: Any]] ?? []
                out.append(["title": name, "artists": (t["artists"] as? [[String: Any]] ?? []).compactMap { $0["name"] as? String },
                            "album": album["name"] as? String ?? "", "duration": ((t["duration_ms"] as? Double) ?? 0) / 1000,
                            "art": images.first?["url"] as? String ?? ""])
            }
            next = j["next"] as? String
        }
        return out
    }

    // ---- Orbit 4.2: a public playlist or album from its link, with no sign-in (Spotify's own embed page, the one any
    // website shows). Works for Spotify's playlists too. The embed lists up to about 100 songs.
    static func linkId(_ s: String) -> (kind: String, id: String)? {
        let pattern = #"(playlist|album)[/:]([A-Za-z0-9]{22})"#
        guard let re = try? NSRegularExpression(pattern: pattern), let m = re.firstMatch(in: s, range: NSRange(s.startIndex..., in: s)),
              let k = Range(m.range(at: 1), in: s), let i = Range(m.range(at: 2), in: s) else { return nil }
        return (String(s[k]), String(s[i]))
    }
    private static func fromLink(_ link: String) async throws -> [String: Any] {
        guard let (kind, id) = linkId(link) else { throw BackendError.message("That isn't a Spotify playlist or album link. In Spotify: ••• › Share › Copy link.") }
        var req = URLRequest(url: URL(string: "https://open.spotify.com/embed/\(kind)/\(id)")!, timeoutInterval: 20)
        req.setValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", forHTTPHeaderField: "User-Agent")
        let (data, response) = try await URLSession.shared.data(for: req)
        guard (response as? HTTPURLResponse)?.statusCode == 200, let html = String(data: data, encoding: .utf8),
              let a = html.range(of: #"<script id="__NEXT_DATA__" type="application/json">"#),
              let b = html.range(of: "</script>", range: a.upperBound..<html.endIndex),
              let j = try? JSONSerialization.jsonObject(with: Data(html[a.upperBound..<b.lowerBound].utf8)) as? [String: Any],
              let entity = (((j["props"] as? [String: Any])?["pageProps"] as? [String: Any])?["state"] as? [String: Any]).flatMap({ (($0["data"] as? [String: Any])?["entity"]) as? [String: Any] })
        else { throw BackendError.message("Spotify didn't show that \(kind). Check it's public.") }
        let name = entity["name"] as? String ?? entity["title"] as? String ?? "Spotify \(kind)"
        let sources = ((entity["coverArt"] as? [String: Any])?["sources"] as? [[String: Any]]) ?? []
        let image = (sources.max { ($0["width"] as? Int ?? 0) < ($1["width"] as? Int ?? 0) }?["url"] as? String) ?? ""
        let albumArtist = entity["subtitle"] as? String ?? ""
        let list = (entity["trackList"] as? [[String: Any]] ?? []).compactMap { t -> [String: Any]? in
            guard (t["entityType"] as? String ?? "track") == "track", let title = t["title"] as? String else { return nil }
            let sub = (t["subtitle"] as? String ?? albumArtist).replacingOccurrences(of: "\u{00a0}", with: " ")
            let artists = sub.components(separatedBy: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            return ["title": title, "artists": artists, "album": kind == "album" ? name : "", "duration": ((t["duration"] as? Double) ?? 0) / 1000, "art": kind == "album" ? image : ""]
        }
        if list.isEmpty { throw BackendError.message("That \(kind) has no songs Orbit can read.") }
        return ["id": "\(kind)-\(id)", "name": name, "image": image, "tracks": list]
    }

    // ---- tokens
    struct Tokens: Codable { var access: String; var refresh: String; var expires: Date; var client: String }

    private static func token(_ form: [String: String], client: String, old: Tokens?) async throws -> Tokens {
        var req = URLRequest(url: URL(string: "https://accounts.spotify.com/api/token")!, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.setValue("application/x-www-form-urlencoded", forHTTPHeaderField: "Content-Type")
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-._~"))
        req.httpBody = Data(form.map { "\($0.key)=\($0.value.addingPercentEncoding(withAllowedCharacters: allowed) ?? $0.value)" }.joined(separator: "&").utf8)
        let (data, response) = try await URLSession.shared.data(for: req)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any], let access = j["access_token"] as? String else {
            if old != nil { store(nil) }   // a refresh Spotify refused: signed out, so the next try starts clean
            throw BackendError.message(old == nil
                ? "Spotify didn't accept the sign-in. Check the Client ID, and that \(redirect) is a Redirect URI of your Spotify app."
                : "Spotify signed you out. Sign in again.")
        }
        let seconds = (j["expires_in"] as? Double) ?? 3600
        return Tokens(access: access, refresh: j["refresh_token"] as? String ?? old?.refresh ?? "",
                      expires: Date().addingTimeInterval(seconds - 60), client: client)
    }

    private static func valid() async throws -> Tokens {
        guard var t = load() else { throw BackendError.message("Sign in to Spotify first.") }
        if t.expires < Date() {
            t = try await token(["grant_type": "refresh_token", "refresh_token": t.refresh, "client_id": t.client], client: t.client, old: t)
            store(t)
        }
        return t
    }

    private static func get(_ url: String, retried: Bool = false) async throws -> [String: Any] {
        guard url.hasPrefix("https://api.spotify.com/v1/"), let u = URL(string: url) else { throw BackendError.message("Invalid Spotify request.") }
        var req = URLRequest(url: u, timeoutInterval: 25)
        req.setValue("Bearer \(try await valid().access)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        let http = response as? HTTPURLResponse, code = http?.statusCode ?? 0
        if code == 429 && !retried {   // too many requests: wait as Spotify asks (at most 10 s), once
            let wait = min(10, Double(http?.value(forHTTPHeaderField: "Retry-After") ?? "") ?? 2)
            try await Task.sleep(nanoseconds: UInt64(wait * 1_000_000_000))
            return try await get(url, retried: true)
        }
        guard code == 200, let j = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            if code == 401 { store(nil); throw BackendError.message("Spotify signed you out. Sign in again.") }
            if code == 403 { throw BackendError.message("Spotify blocked this sign-in (its developer rules since Feb 2026). Fix: developer.spotify.com › Dashboard › your Orbit app › Settings › User Management › add your Spotify name and email. The app's owner also needs Spotify Premium. Or use Import from a link, which needs no sign-in.") }
            if code == 404 { throw BackendError.message("Spotify couldn't find that playlist (Spotify's own playlists can't be read by other apps).") }
            throw BackendError.message("Spotify answered \(code).")
        }
        return j
    }

    // ---- Keychain (this device only)
    #if SPUTNIK
    private static let service = "app.orbit.sputnik.spotify"   // apps installed with one Apple ID can share a keychain: signing out here must not sign Orbit out
    #else
    private static let service = "app.orbit.spotify"
    #endif
    private static let keychain: [String: Any] = [kSecClass as String: kSecClassGenericPassword,
                                                  kSecAttrService as String: service, kSecAttrAccount as String: "tokens"]
    private static func load() -> Tokens? {
        var q = keychain; q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return try? JSONDecoder().decode(Tokens.self, from: d)
    }
    private static func store(_ t: Tokens?) {
        SecItemDelete(keychain as CFDictionary)
        guard let t, let d = try? JSONEncoder().encode(t) else { return }
        var add = keychain
        add[kSecValueData as String] = d
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
        SecItemAdd(add as CFDictionary, nil)
    }

    private static func random(_ n: Int) -> String {
        let chars = Array("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~")
        var bytes = [UInt8](repeating: 0, count: n)
        _ = SecRandomCopyBytes(kSecRandomDefault, n, &bytes)
        return String(bytes.map { chars[Int($0) % chars.count] })
    }
}
#endif
