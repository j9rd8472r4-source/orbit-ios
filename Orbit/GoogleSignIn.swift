import SwiftUI
import WebKit
import CryptoKit

// TEST: sign in to YouTube with your own Google account (Library › YouTube sign-in). Proves the one risky step before any
// signed-in feature is built: will Google's sign-in page work inside the app?
// - Google refuses app web views mostly by their user agent (it lacks Safari's "Version/x Safari/y"), so this one adds it.
// - Cookies stay in WebKit's own store (WKWebsiteDataStore.default), NOT in the relay's URLSession storage, so streaming
//   and every existing YouTube Music request stay anonymous. Only `check()` sends them, by hand.
// - Signed-in YouTube requests = the cookies + "Authorization: SAPISIDHASH <time>_<sha1(time SAPISID origin)>", as
//   youtube.com's own scripts (and ytmusicapi's browser auth) do.
@MainActor   // WebKit's cookie store and UIKit live on the main thread
enum GoogleSignIn {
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
                    if let name { GoogleSignIn.alert("Signed in", "It works: YouTube sees you as \(name).", signOut: true) }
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
        let v = ProcessInfo.processInfo.operatingSystemVersion
        config.applicationNameForUserAgent = "Version/\(v.majorVersion).\(v.minorVersion) Mobile/15E148 Safari/604.1"
        let web = WKWebView(frame: .zero, configuration: config)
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
