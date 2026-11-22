#if SIGNAL
import SwiftUI
import WebKit
import CryptoKit

// TEST: sign in to YouTube with your own Google account (Library › YouTube sign-in). Proves the one risky step before any
// signed-in feature is built: will Google's sign-in page work inside the app?
// - Uses WebKit's normal user agent. Google may reject embedded sign-in; this test reports that result.
// - Cookies stay in WebKit's own store (WKWebsiteDataStore.default), NOT in the relay's URLSession storage, so streaming
//   and every existing YouTube Music request stay anonymous. Only `check()` sends them, by hand.
// - Signed-in YouTube requests = the cookies + "Authorization: SAPISIDHASH <time>_<sha1(time SAPISID origin)>", as
//   youtube.com's own scripts (and ytmusicapi's browser auth) do.
@MainActor   // WebKit's cookie store and UIKit live on the main thread
enum GoogleSignIn {
    static weak var page: WKWebView?
    static func changed() { page?.evaluateJavaScript("window.signalAccountChanged && window.signalAccountChanged()", completionHandler: nil) }
    private static weak var sheet: UIViewController?
    private static let origin = "https://www.youtube.com"
    private static var store: WKHTTPCookieStore { WKWebsiteDataStore.default().httpCookieStore }

    // From the page: already signed in -> show the account; otherwise open Google's sign-in.
    static func start() {
        Task {
            if let name = try? await check() { return alert("Signed in", "YouTube sees you as \(name).", signOut: true) }
            let vc = UIHostingController(rootView: SignInSheet())
            sheet = vc
            present(vc)
        }
    }

    // The test itself: ask YouTube who's signed in. Returns the account name, or throws.
    static func check() async throws -> String {
        let cookies = await store.allCookies().filter { $0.domain.hasSuffix("youtube.com") }
        guard let sapisid = cookies.first(where: { $0.name == "SAPISID" || $0.name == "__Secure-3PAPISID" })?.value else {
            throw BackendError.message("No YouTube sign-in cookie yet.")
        }
        let time = Int(Date().timeIntervalSince1970)
        let hash = Insecure.SHA1.hash(data: Data("\(time) \(sapisid) \(origin)".utf8)).map { String(format: "%02x", $0) }.joined()
        var req = URLRequest(url: URL(string: "\(origin)/youtubei/v1/account/account_menu?prettyPrint=false")!, timeoutInterval: 20)
        req.httpMethod = "POST"
        req.httpShouldHandleCookies = false   // send exactly these cookies, keep nothing in URLSession's store
        req.setValue(cookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; "), forHTTPHeaderField: "Cookie")
        req.setValue("SAPISIDHASH \(time)_\(hash)", forHTTPHeaderField: "Authorization")
        req.setValue(origin, forHTTPHeaderField: "Origin")
        req.setValue(origin, forHTTPHeaderField: "X-Origin")
        req.setValue("0", forHTTPHeaderField: "X-Goog-AuthUser")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = Data(#"{"context":{"client":{"clientName":"WEB","clientVersion":"2.20250101.00.00","hl":"en"}}}"#.utf8)
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200, let json = try? JSONSerialization.jsonObject(with: data) else { throw BackendError.message("YouTube answered \(status).") }
        // shortcut: finds the first "accountName" anywhere in the answer; fine for a test, replace with a real path later
        guard let name = find("accountName", in: json) else { throw BackendError.message("YouTube doesn't see a signed-in account.") }
        return name
    }

    // Signal's page may request only these YouTube sections. Cookies and the authorization header never reach JavaScript.
    static func page(_ id: String) async throws -> Data {
        let allowed = ["FEwhat_to_watch", "FEsubscriptions", "FEhistory", "FEchannels", "FEshorts", "FEnotifications", "VLLL", "VLWL", "FEplaylist_aggregation"]
        guard allowed.contains(id) || id.range(of: #"^VL[A-Za-z0-9_-]{5,80}$"#, options: .regularExpression) != nil else {
            throw BackendError.message("Unknown YouTube section.")
        }
        return try await request("browse", ["browseId": id])
    }

    static func subscriptions() async throws -> Data { try await request("guide", [:]) }

    static func changeSubscription(_ id: String, subscribe: Bool) async throws {
        guard id.range(of: #"^UC[A-Za-z0-9_-]{22}$"#, options: .regularExpression) != nil else { throw BackendError.message("Invalid channel.") }
        // the params are what youtube.com sends with its own Subscribe / Unsubscribe buttons
        _ = try await request(subscribe ? "subscription/subscribe" : "subscription/unsubscribe", ["channelIds": [id], "params": subscribe ? "EgIIAhgA" : "CgIIAhgA"])
    }

    // ---- what Signal's page may also do with your account. Every value is checked here; nothing else is sent.
    private static func isVideo(_ s: String) -> Bool { s.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil }
    private static func isToken(_ s: String) -> Bool { s.range(of: #"^[A-Za-z0-9_%=+/-]{8,6000}$"#, options: .regularExpression) != nil }

    // A watch page or a page of comments / replies, as you see it (your like, your subscription, your comment buttons).
    static func next(videoId: String?, continuation: String?) async throws -> Data {
        if let v = videoId, isVideo(v) { return try await request("next", ["videoId": v]) }
        if let c = continuation, isToken(c) { return try await request("next", ["continuation": c]) }
        throw BackendError.message("Invalid request.")
    }

    // Like, dislike, or neither.
    static func rate(_ id: String, _ rating: String) async throws -> Data {
        guard isVideo(id), ["like", "dislike", "removelike"].contains(rating) else { throw BackendError.message("Invalid request.") }
        return try await request("like/\(rating)", ["target": ["videoId": id]])
    }

    // A comment, or a reply to one (the params come with the comments page).
    static func comment(params: String, text: String, reply: Bool) async throws -> Data {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard isToken(params), !t.isEmpty, t.count <= 10000 else { throw BackendError.message("Invalid comment.") }
        return try await request(reply ? "comment/create_comment_reply" : "comment/create_comment", [reply ? "createReplyParams" : "createCommentParams": params, "commentText": t])
    }

    // Like / dislike a comment (and undo): the token comes with the comment.
    static func commentAction(_ token: String) async throws -> Data {
        guard isToken(token) else { throw BackendError.message("Invalid request.") }
        return try await request("comment/perform_comment_action", ["actions": [token]])
    }

    // Signal plays streams without your account, so YouTube never heard what you watched here: its history and its
    // recommendations ignored Signal. This tells YouTube you watched `id` (up to `seconds`) the way its own player does: the
    // account's player answer carries the "videostats" addresses, which are then called with your cookies.
    static func markWatched(_ id: String, seconds: Double, visitor: String) async throws {
        guard isVideo(id) else { throw BackendError.message("Invalid video.") }
        // YouTube's WEB player now answers "page needs to be reloaded" without tracking; the visionOS client (the one Signal plays
        // through) still returns it, and the cookies + SAPISIDHASH tie it to your account.
        let data = try await playerRequest(id, visitor)
        guard let j = try JSONSerialization.jsonObject(with: data) as? [String: Any], let tracking = j["playbackTracking"] as? [String: Any] else {
            throw BackendError.message("YouTube sent no watch tracking.")
        }
        let cookies = await store.allCookies().filter { $0.domain == "youtube.com" || $0.domain.hasSuffix(".youtube.com") }
        let alphabet = Array("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
        let cpn = String((0..<16).map { _ in alphabet[Int.random(in: 0..<64)] })   // a playback session id, as YouTube's player makes
        for key in ["videostatsPlaybackUrl", "videostatsWatchtimeUrl"] {
            guard let base = (tracking[key] as? [String: Any])?["baseUrl"] as? String, var c = URLComponents(string: base),
                  c.scheme == "https", c.host == "s.youtube.com" || c.host == "www.youtube.com" else { continue }
            let length = Double(c.queryItems?.first(where: { $0.name == "len" })?.value ?? "") ?? seconds
            let at = String(format: "%.3f", max(1, min(seconds, length - 1)))
            var items = (c.queryItems ?? []).filter { !["ver", "cpn", "cmt", "el", "st", "et"].contains($0.name) }
            items += [URLQueryItem(name: "ver", value: "2"), URLQueryItem(name: "cpn", value: cpn), URLQueryItem(name: "cmt", value: at),
                      URLQueryItem(name: "el", value: "detailpage"), URLQueryItem(name: "st", value: "0"), URLQueryItem(name: "et", value: at)]
            c.queryItems = items
            guard let url = c.url else { continue }
            var req = URLRequest(url: url, timeoutInterval: 20)
            req.httpShouldHandleCookies = false
            req.setValue(cookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; "), forHTTPHeaderField: "Cookie")
            req.setValue(origin, forHTTPHeaderField: "Origin")
            _ = try? await URLSession.shared.data(for: req)
        }
    }

    // The same client Signal plays through (Web/yt.js VISION), keep the two in step.
    private static let visionAgent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"

    // The visionOS player request exactly as Web/yt.js sends it anonymously: its client context, the visitor id YouTube
    // handed out (the visionOS client answers 400 without it), its client-name header and its user agent.
    private static func playerRequest(_ id: String, _ visitor: String) async throws -> Data {
        var client: [String: Any] = ["clientName": "VISIONOS", "clientVersion": "1.02", "deviceMake": "Apple", "deviceModel": "RealityDevice17,1",
                                     "osName": "visionOS", "osVersion": "26.5.23O471", "hl": "en"]
        var headers = ["X-Youtube-Client-Name": "101", "X-Youtube-Client-Version": "1.02", "User-Agent": visionAgent]
        if visitor.range(of: #"^[A-Za-z0-9_%-]{4,200}$"#, options: .regularExpression) != nil {
            client["visitorData"] = visitor
            headers["X-Goog-Visitor-Id"] = visitor
        }
        return try await request("player", ["context": ["client": client], "videoId": id, "contentCheckOk": true, "racyCheckOk": true], headers: headers)
    }

    // A video's stream asked for with your account: used when YouTube stops answering anonymous plays ("Sign in to confirm
    // you're not a bot", age checks). Returns YouTube's player answer; Web/yt.js streamOf reads it.
    static func player(_ id: String, visitor: String) async throws -> Data {
        guard isVideo(id) else { throw BackendError.message("Invalid video.") }
        return try await playerRequest(id, visitor)
    }

    // The next page of a feed (Home, subscriptions …): its continuation token from the page before.
    static func pageMore(_ token: String) async throws -> Data {
        guard isToken(token) else { throw BackendError.message("Invalid request.") }
        return try await request("browse", ["continuation": token])
    }

    private static func request(_ endpoint: String, _ fields: [String: Any], headers extra: [String: String] = [:]) async throws -> Data {
        let cookies = await store.allCookies().filter { $0.domain == "youtube.com" || $0.domain.hasSuffix(".youtube.com") }
        guard let sapisid = cookies.first(where: { $0.name == "SAPISID" || $0.name == "__Secure-3PAPISID" })?.value else {
            throw BackendError.message("Sign in to YouTube first.")
        }
        let time = Int(Date().timeIntervalSince1970)
        let hash = Insecure.SHA1.hash(data: Data("\(time) \(sapisid) \(origin)".utf8)).map { String(format: "%02x", $0) }.joined()
        var req = URLRequest(url: URL(string: "\(origin)/youtubei/v1/\(endpoint)?prettyPrint=false")!, timeoutInterval: 25)
        req.httpMethod = "POST"
        req.httpShouldHandleCookies = false
        req.setValue(cookies.map { "\($0.name)=\($0.value)" }.joined(separator: "; "), forHTTPHeaderField: "Cookie")
        req.setValue("SAPISIDHASH \(time)_\(hash)", forHTTPHeaderField: "Authorization")
        req.setValue(origin, forHTTPHeaderField: "Origin")
        req.setValue(origin, forHTTPHeaderField: "X-Origin")
        req.setValue("0", forHTTPHeaderField: "X-Goog-AuthUser")   // which signed-in account: without it YouTube may refuse account actions
        if fields["context"] == nil {   // a caller's own client context must not be contradicted by the WEB headers
            req.setValue("1", forHTTPHeaderField: "X-Youtube-Client-Name")
            req.setValue("2.20251120.01.00", forHTTPHeaderField: "X-Youtube-Client-Version")
        }
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        for (name, value) in extra { req.setValue(value, forHTTPHeaderField: name) }
        var body: [String: Any] = ["context": ["client": ["clientName": "WEB", "clientVersion": "2.20251120.01.00", "hl": "en"]]]
        body.merge(fields) { _, new in new }
        req.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await URLSession.shared.data(for: req)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            // YouTube says why in its error message; passed on so a refusal can be read, not guessed at
            let why = ((try? JSONSerialization.jsonObject(with: data)) as? [String: Any]).flatMap { ($0["error"] as? [String: Any])?["message"] as? String } ?? ""
            throw BackendError.message("YouTube answered \(status)" + (why.isEmpty ? "." : ": \(String(why.prefix(160)))"))
        }
        return data
    }

    private static func find(_ key: String, in o: Any) -> String? {
        if let d = o as? [String: Any] {
            if let v = d[key] as? [String: Any], let s = (v["simpleText"] as? String) ?? (v["runs"] as? [[String: Any]])?.compactMap({ $0["text"] as? String }).joined() { return s }
            for v in d.values { if let s = find(key, in: v) { return s } }
        } else if let a = o as? [Any] {
            for v in a { if let s = find(key, in: v) { return s } }
        }
        return nil
    }

    static func signOut() async {
        for c in await store.allCookies() where c.domain.hasSuffix("youtube.com") || c.domain.hasSuffix("google.com") { await store.deleteCookie(c) }
        changed()
    }

    static func alert(_ title: String, _ message: String, signOut: Bool = false) {
        let a = UIAlertController(title: title, message: message, preferredStyle: .alert)
        if signOut { a.addAction(UIAlertAction(title: "Sign out", style: .destructive) { _ in Task { await GoogleSignIn.signOut() } }) }
        a.addAction(UIAlertAction(title: "OK", style: .cancel))
        present(a)
    }

    static func close() { sheet?.dismiss(animated: true) }

    static func present(_ vc: UIViewController) { presentOnTop(vc) }   // VideoPlayer.swift
}

private struct SignInSheet: View {
    var body: some View {
        NavigationView {
            SignInWeb { name, error in
                Task { @MainActor in
                    GoogleSignIn.close()
                    try? await Task.sleep(nanoseconds: 500_000_000)   // let the sheet close before the alert
                    if let name { GoogleSignIn.changed(); GoogleSignIn.alert("Signed in", "It works: YouTube sees you as \(name).", signOut: true) }
                    else { GoogleSignIn.alert("Sign-in test failed", error ?? "Unknown error.") }
                }
            }
            .navigationTitle("YouTube sign-in").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { GoogleSignIn.close() } } }
        }
    }
}

private struct SignInWeb: UIViewRepresentable {
    let done: (String?, String?) -> Void

    func makeCoordinator() -> Coordinator { Coordinator(done: done) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        let web = WKWebView(frame: .zero, configuration: config)
        // Google refuses sign-in in browsers whose user agent doesn't look like Safari ("This browser or app may not be secure").
        // WebKit's default agent omits the Safari token, so add it.
        let base = (web.value(forKey: "userAgent") as? String) ?? ""
        web.customUserAgent = base.contains("Safari/") ? base : base + " Version/18.0 Safari/604.1"
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: URL(string: "https://accounts.google.com/ServiceLogin?service=youtube&continue=https%3A%2F%2Fwww.youtube.com%2F")!))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    final class Coordinator: NSObject, WKNavigationDelegate {
        let done: (String?, String?) -> Void
        private var finished = false
        init(done: @escaping (String?, String?) -> Void) { self.done = done }

        // Back on youtube.com after Google's pages = sign-in finished (or skipped): run the check once.
        func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) {
            guard !finished, let host = web.url?.host, host.hasSuffix("youtube.com") else { return }
            finished = true
            Task { @MainActor in
                do { done(try await GoogleSignIn.check(), nil) } catch { done(nil, error.localizedDescription) }
            }
        }
    }
}

#endif
