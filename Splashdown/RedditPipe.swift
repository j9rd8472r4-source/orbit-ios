import UIKit
import WebKit

// How Splashdown reads Reddit. There is no official way for a personal app, so it uses your own sign-in from Reddit's own
// page, the way the website does. Reddit closes ways in now and then, and it does so one address at a time, so each
// request has several ways to go and the one that worked last is tried first:
//   app + www, app + old    the app asks, with your sign-in
//   page + old, page + www  a hidden page of Reddit's asks, exactly like the site itself
// Seen on the phone on 26 December 2026: Home, inbox and "who are you" answer as data. Every community's list and post search
// refuse to (403), whichever community it is; there the site's own old pages are read instead (want: "html"), and the posts
// on them asked for by name. Settings > Connection check shows it for today. Cookies never reach the pages, logs or messages.
@MainActor
final class RedditPipe: NSObject {
    static let shared = RedditPipe()
    nonisolated static let agent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.6 Safari/605.1.15"
    // Reddit's sign-in has a store of its own, away from the other sides' (iOS 17 and up)
    static let store: WKWebsiteDataStore = {
        if #available(iOS 17.0, *) { return WKWebsiteDataStore(forIdentifier: UUID(uuidString: "5B1A5D0E-1957-4C00-9A0B-0000000C0DE5")!) }
        return .default()
    }()

    enum Way: String, CaseIterable { case appWww = "app www", appOld = "app old", pageOld = "page old", pageWww = "page www"
        var host: String { self == .appWww || self == .pageWww ? "www.reddit.com" : "old.reddit.com" }
        var inPage: Bool { self == .pageOld || self == .pageWww }
    }
    struct Answer { var status = 0; var body = ""; var url = ""; var type = ""; var wait = 0
        // Reddit itself answered (even if it said no), not the wall in front of it
        var real: Bool { let c = body.first { !$0.isWhitespace }; return c == "{" || c == "[" }
        // One of Reddit's own pages (a list, or its note about a private or 18+ community), not the wall in front of it
        var page: Bool { body.contains("id=\"siteTable\"") || body.contains("search-result") || body.contains("class=\"interstitial") || body.contains("<feed ") || url.contains("/over18") || url.contains("/quarantine") }
        var toLogin: Bool { URL(string: url)?.path.hasPrefix("/login") == true || URL(string: url)?.path.hasPrefix("/account/login") == true }
    }

    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.default
        c.httpCookieStorage = nil
        c.httpShouldSetCookies = false
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 20
        return URLSession(configuration: c)
    }()
    private static let noNetwork: Set<URLError.Code> = [.notConnectedToInternet, .dataNotAllowed, .cannotFindHost, .networkConnectionLost, .internationalRoamingOff]
    private var worked = [String: Way]()          // kind of address -> the way that last worked
    private var shut = [String: Date]()           // kind of address + way -> refused then: left alone for ten minutes
    private var slow = Date.distantPast           // Reddit asked for a pause until then
    private var hidden = [String: WKWebView]()    // host -> Reddit's own page, made only when it is needed
    private var opening = [String: CheckedContinuation<Bool, Never>]()

    // MARK: Asking

    private static func family(_ method: String, _ path: String) -> String {
        if method == "POST" { return "write" }
        // Lists and faces can be refused on their own: that must not close the way for what still works
        if path.hasPrefix("/api/user_data") { return "faces" }
        if path.range(of: #"^/r/[^/]+/(hot|new|top|best|rising|controversial)\.json"#, options: .regularExpression) != nil { return "list" }
        return path.hasPrefix("/api/") ? "api" : path.contains("/api/") ? "subapi" : path.hasPrefix("/message") ? "inbox" : path.contains("/search") ? "search" : path.hasPrefix("/user/") ? "user" : "read"
    }
    private func ways(_ family: String) -> [Way] {
        var usual: [Way] = ["write", "api", "search", "faces"].contains(family) ? [.appOld, .pageOld, .appWww, .pageWww] : [.appWww, .appOld, .pageWww, .pageOld]
        if family == "html" { usual = [.appOld, .pageOld] }
        if let first = worked[family] { usual = [first] + usual.filter { $0 != first } }
        // asking again at a closed door only uses up the number of requests Reddit allows
        let open = usual.filter { way in (shut[family + way.rawValue].map { $0.timeIntervalSinceNow < -600 }) ?? true }
        return open.isEmpty ? [usual[0]] : open
    }

    // want "html": one of Reddit's old pages instead of data. The answer's `wait` is how many seconds Reddit wants before the next try.
    func ask(method: String, path: String, form: String, want: String = "") async -> [String: Any] {
        guard path.hasPrefix("/"), !path.hasPrefix("//"), method == "GET" || method == "POST" else { return ["status": 400, "body": "", "url": ""] }
        guard await signedIn() else { return ["why": "signedOut"] }
        let html = want == "html", family = html ? "html" : Self.family(method, path)
        let pause = slow.timeIntervalSinceNow
        if pause > 0, method == "GET" { return ["status": 429, "body": "", "url": "", "wait": Int(pause.rounded(.up))] }
        var last = Answer(), tried = [String]()
        for way in ways(family) {
            do {
                let a = try await go(way, method, path, form)
                tried.append("\(way.rawValue) \(a.status)")
                if a.toLogin { last = a; continue }
                if a.status == 429 {
                    slow = Date().addingTimeInterval(Double(min(max(a.wait, 5), 600)))
                    return ["status": 429, "body": "", "url": a.url, "wait": min(max(a.wait, 5), 600), "detail": tried.joined(separator: ", ")]
                }
                // "Taken" without a word (reading all messages answers 202 like this)
                if method == "POST", a.status == 202 || ((200..<300).contains(a.status) && a.body.allSatisfy(\.isWhitespace)) {
                    worked[family] = way
                    return ["status": a.status, "body": "{}", "url": a.url]
                }
                // A no that names its reason (a private community) is Reddit's answer; a bare 403 is the wall, so the next way gets a turn
                if html ? a.page || a.status == 404 : a.real && (a.status != 403 || a.body.contains("\"reason\"")) {
                    worked[family] = way
                    shut[family + way.rawValue] = nil
                    return ["status": a.status, "body": a.body, "url": a.url, "detail": tried.joined(separator: ", ")]
                }
                if a.status == 403 { shut[family + way.rawValue] = Date() }
                last = a
                // something may have been written: never send it a second time after an unclear answer
                if method == "POST", a.status != 403, a.status != 404, !(300..<400).contains(a.status) { break }
            } catch {
                let code = (error as? URLError)?.code
                if code.map(Self.noNetwork.contains) == true || method == "POST" { return ["why": "offline"] }
                tried.append("\(way.rawValue) \(code == .timedOut ? "timed out" : "failed")")
            }
        }
        if last.toLogin { return ["why": "signedOut"] }
        return ["status": last.status, "body": last.real ? last.body : "", "url": last.url, "detail": tried.joined(separator: ", ")]
    }

    private func go(_ way: Way, _ method: String, _ path: String, _ form: String) async throws -> Answer {
        guard let url = URL(string: "https://\(way.host)\(path)") else { return Answer(status: 400) }
        return way.inPage ? await pageGo(way, method, url, form) : try await appGo(method, url, form)
    }

    private func appGo(_ method: String, _ url: URL, _ form: String) async throws -> Answer {
        var r = URLRequest(url: url)
        r.httpMethod = method
        let host = url.host ?? ""
        r.setValue(await cookies(for: url), forHTTPHeaderField: "Cookie")
        r.setValue(Self.agent, forHTTPHeaderField: "User-Agent")
        r.setValue("application/json, text/plain, */*", forHTTPHeaderField: "Accept")
        r.setValue("en-US,en;q=0.9", forHTTPHeaderField: "Accept-Language")
        r.setValue("https://\(host)/", forHTTPHeaderField: "Referer")
        if method == "POST" {
            r.httpBody = Data(form.utf8)
            r.setValue("application/x-www-form-urlencoded; charset=UTF-8", forHTTPHeaderField: "Content-Type")
            r.setValue("https://\(host)", forHTTPHeaderField: "Origin")
        }
        let (data, response) = try await session.data(for: r, delegate: RedditRedirects(cookie: r.value(forHTTPHeaderField: "Cookie") ?? "", follow: method == "GET"))
        guard let http = response as? HTTPURLResponse else { return Answer() }
        await keep(http)
        let rest = http.value(forHTTPHeaderField: "Retry-After") ?? http.value(forHTTPHeaderField: "X-Ratelimit-Reset") ?? ""
        return Answer(status: http.statusCode, body: String(decoding: data, as: UTF8.self), url: http.url?.absoluteString ?? "", type: http.mimeType ?? "", wait: Int(Double(rest) ?? 0))
    }

    private func pageGo(_ way: Way, _ method: String, _ url: URL, _ form: String) async -> Answer {
        guard let web = await page(way.host) else { return Answer() }
        let js = """
        const stop = new AbortController(), t = setTimeout(() => stop.abort(), 20000);
        try {
          const r = await fetch(url, method === 'POST' ? { method, credentials: 'include', signal: stop.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }, body: form } : { credentials: 'include', signal: stop.signal });
          return { status: r.status, body: await r.text(), url: r.url };
        } catch (e) { return { status: 0, body: '', url: '' }; } finally { clearTimeout(t); }
        """
        let got = try? await web.callAsyncJavaScript(js, arguments: ["url": url.absoluteString, "method": method, "form": form], in: nil, contentWorld: .defaultClient)
        guard let a = got as? [String: Any] else { return Answer() }
        return Answer(status: (a["status"] as? NSNumber)?.intValue ?? 0, body: a["body"] as? String ?? "", url: a["url"] as? String ?? "")
    }

    // A small page on that host, so its own requests count as Reddit's
    private func page(_ host: String) async -> WKWebView? {
        if let web = hidden[host] { return web }
        if opening[host] != nil { try? await Task.sleep(nanoseconds: 1_500_000_000); return hidden[host] }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = Self.store
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 10, height: 10), configuration: config)
        web.customUserAgent = Self.agent
        web.navigationDelegate = self
        web.accessibilityIdentifier = host
        let ok = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
            opening[host] = c
            web.load(URLRequest(url: URL(string: "https://\(host)/robots.txt")!, timeoutInterval: 15))
        }
        guard ok else { return nil }
        hidden[host] = web
        return web
    }

    // MARK: The sign-in

    private func all() async -> [HTTPCookie] {
        await withCheckedContinuation { c in Self.store.httpCookieStore.getAllCookies { c.resume(returning: $0) } }
    }
    private static func isReddit(_ domain: String) -> Bool { let d = domain.hasPrefix(".") ? String(domain.dropFirst()) : domain; return d == "reddit.com" || d.hasSuffix(".reddit.com") }
    private func cookies(for url: URL) async -> String {
        let host = url.host ?? "", now = Date()
        return await all().filter { c in
            let d = c.domain.hasPrefix(".") ? String(c.domain.dropFirst()) : c.domain
            return Self.isReddit(c.domain) && (host == d || host.hasSuffix("." + d)) && url.path.hasPrefix(c.path) && (c.expiresDate.map { $0 > now } ?? true)
        }.map { "\($0.name)=\($0.value)" }.joined(separator: "; ")
    }
    // Reddit renews its cookies as it answers
    private func keep(_ http: HTTPURLResponse) async {
        guard let url = http.url, Self.isReddit(url.host ?? "") else { return }
        var fields = [String: String]()
        for (k, v) in http.allHeaderFields { if let k = k as? String, let v = v as? String { fields[k] = v } }
        for c in HTTPCookie.cookies(withResponseHeaderFields: fields, for: url) where Self.isReddit(c.domain) && c.name != "reddit_session" { await Self.store.httpCookieStore.setCookie(c) }
    }
    func signedIn() async -> Bool { let now = Date(); return await all().contains { $0.name == "reddit_session" && Self.isReddit($0.domain) && !$0.value.isEmpty && ($0.expiresDate.map { $0 > now } ?? true) } }
    // The name Reddit gives this sign-in; nil when it doesn't know it, "" when Reddit couldn't be asked
    func name() async -> String? {
        let a = await ask(method: "GET", path: "/api/me.json", form: "")
        if a["why"] as? String == "signedOut" { return nil }
        guard let body = a["body"] as? String, let j = try? JSONSerialization.jsonObject(with: Data(body.utf8)) as? [String: Any] else { return "" }
        return (j["data"] as? [String: Any])?["name"] as? String
    }
    func signOut() async {
        for c in await all() where Self.isReddit(c.domain) { await Self.store.httpCookieStore.deleteCookie(c) }
        hidden.removeAll()
        worked.removeAll()
        shut.removeAll()
        let records = await Self.store.dataRecords(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes()).filter { $0.displayName.contains("reddit") }
        await Self.store.removeData(ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), for: records)
    }

    // MARK: Other requests

    // Where a short share link (/r/x/s/...) leads
    func follow(_ path: String) async -> [String: Any] {
        guard path.hasPrefix("/r/"), let url = URL(string: "https://www.reddit.com\(path)"), let a = try? await appGo("GET", url, "") else { return [:] }
        return ["url": a.url]
    }

    // The sites Reddit videos are kept on
    private static let sites: Set<String> = ["api.redgifs.com", "api.imgur.com", "api.streamable.com"]
    func outside(_ address: String, headers: [String: String]) async -> [String: Any] {
        guard let url = URL(string: address), url.scheme == "https", Self.sites.contains(url.host ?? "") else { return ["status": 400, "body": ""] }
        var r = URLRequest(url: url)
        if let pass = headers["Authorization"] { r.setValue(pass, forHTTPHeaderField: "Authorization") }
        r.setValue(Self.agent, forHTTPHeaderField: "User-Agent")
        if url.host == "api.redgifs.com" { r.setValue("https://www.redgifs.com/", forHTTPHeaderField: "Referer"); r.setValue("https://www.redgifs.com", forHTTPHeaderField: "Origin") }
        guard let (data, response) = try? await session.data(for: r) else { return ["status": 0, "body": ""] }
        return ["status": (response as? HTTPURLResponse)?.statusCode ?? 0, "body": String(decoding: data, as: UTF8.self)]
    }

    // What each part of the app relies on, one request at a time with a breath in between: only answers' numbers and kinds, nothing about you
    func check() async -> String {
        var out = ["Splashdown on iOS \(UIDevice.current.systemVersion)", "signed in: \(await signedIn() ? "yes" : "no")"]
        let parts: [(String, String, [Way], Bool)] = [
            ("who you are", "/api/me.json", [.appOld], false), ("home", "/best.json?limit=1", [.appWww, .appOld], false), ("inbox", "/message/inbox.json?limit=1&mark=false", [.appWww, .appOld], false),
            ("community page", "/r/popular/hot/?limit=5", [.appOld, .pageOld], true), ("community feed", "/r/popular/hot/.rss?limit=5", [.appOld, .appWww], true), ("community data", "/r/popular/hot.json?limit=1", [.appWww, .appOld], false), ("posts by name", "/api/info.json?id=t3_15bfi0", [.appOld, .appWww], false),
            ("search page", "/search/?q=moon&limit=5", [.appOld, .pageOld], true), ("find communities", "/subreddits/search.json?q=moon&limit=1", [.appOld, .appWww], false), ("suggestions", "/api/subreddit_autocomplete_v2.json?query=moon&limit=1", [.appOld, .appWww], false),
        ]
        for (title, path, ways, html) in parts {
            var line = [String]()
            for way in ways {
                try? await Task.sleep(nanoseconds: 700_000_000)
                guard let a = try? await go(way, "GET", path, "") else { line.append("\(way.rawValue) failed"); continue }
                let posts = a.body.components(separatedBy: "data-fullname=\"t3_").count - 1 + a.body.components(separatedBy: "<id>t3_").count - 1
                let good = html ? a.page : a.real
                line.append("\(way.rawValue) " + (a.toLogin ? "asks to sign in" : a.status == 429 ? "429 wait \(a.wait) s" : good ? "\(a.status) ok" + (html ? ", \(posts) posts" : "") : "\(a.status) no data"))
                if good, a.status == 200 { break }
            }
            out.append("\(title): \(line.joined(separator: " · "))")
        }
        return out.joined(separator: "\n")
    }
}

extension RedditPipe: WKNavigationDelegate {
    private func opened(_ web: WKWebView, _ ok: Bool) { if let host = web.accessibilityIdentifier { opening.removeValue(forKey: host)?.resume(returning: ok) } }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { opened(webView, true) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { opened(webView, false) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { opened(webView, false) }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { opened(webView, false); if let host = webView.accessibilityIdentifier { hidden[host] = nil } }
}

// Your sign-in only ever goes to reddit.com: a redirect anywhere else, or to the sign-in page, stops there.
private final class RedditRedirects: NSObject, URLSessionTaskDelegate {
    let cookie: String, follow: Bool
    init(cookie: String, follow: Bool) { self.cookie = cookie; self.follow = follow }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        let host = request.url?.host ?? ""
        guard follow, request.url?.scheme == "https", host == "reddit.com" || host.hasSuffix(".reddit.com") else { return completionHandler(nil) }
        var next = request
        next.setValue(cookie, forHTTPHeaderField: "Cookie")
        completionHandler(next)
    }
}

// Reddit's own pages, full screen with a bar on top: signing in, chat, and what Splashdown doesn't do itself.
@MainActor
final class RedditBrowser: UIViewController, WKNavigationDelegate, WKUIDelegate, WKHTTPCookieStoreObserver {
    private var web: WKWebView!
    private var popups = [WKWebView]()   // "Continue with Google" opens one
    private let start: URL, name: String
    private var done: ((Bool) -> Void)?
    private var closed: (() -> Void)?
    private var checking = false
    private let spinner = UIActivityIndicatorView(style: .medium)

    static func show(_ url: URL, title: String, closed: (() -> Void)? = nil) {
        guard let top = SplashPage.top() else { closed?(); return }
        let page = RedditBrowser(url, title, nil)
        page.closed = closed
        top.present(page, animated: true)
    }
    static func signIn(_ done: @escaping (Bool) -> Void) {
        guard let top = SplashPage.top() else { return done(false) }
        let page = RedditBrowser(URL(string: "https://www.reddit.com/login/")!, "Sign in to Reddit", done)
        top.present(page, animated: true)
    }

    private init(_ url: URL, _ title: String, _ done: ((Bool) -> Void)?) {
        start = url; name = title; self.done = done
        super.init(nibName: nil, bundle: nil)
        modalPresentationStyle = .fullScreen
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    override func viewDidLoad() {
        super.viewDidLoad()
        let tangerine = UIColor(red: 1, green: 160 / 255, blue: 46 / 255, alpha: 1)
        view.backgroundColor = tangerine
        let config = WKWebViewConfiguration()
        config.websiteDataStore = RedditPipe.store
        config.allowsInlineMediaPlayback = true
        web = made(config)
        let close = UIButton(type: .system), label = UILabel()
        close.setImage(UIImage(systemName: "xmark"), for: .normal)
        close.tintColor = .black
        close.accessibilityLabel = "Close"
        close.addAction(UIAction { [weak self] _ in self?.leave() }, for: .touchUpInside)
        label.text = name
        label.textColor = .black
        label.font = .systemFont(ofSize: 17, weight: .semibold)
        label.textAlignment = .center
        spinner.color = .black
        spinner.hidesWhenStopped = true
        for v in [close, label, spinner, web!] as [UIView] { v.translatesAutoresizingMaskIntoConstraints = false; view.addSubview(v) }
        let top = view.safeAreaLayoutGuide.topAnchor
        NSLayoutConstraint.activate([
            close.leadingAnchor.constraint(equalTo: view.leadingAnchor, constant: 8), close.topAnchor.constraint(equalTo: top), close.widthAnchor.constraint(equalToConstant: 48), close.heightAnchor.constraint(equalToConstant: 48),
            label.centerXAnchor.constraint(equalTo: view.centerXAnchor), label.centerYAnchor.constraint(equalTo: close.centerYAnchor), label.widthAnchor.constraint(lessThanOrEqualTo: view.widthAnchor, constant: -120),
            spinner.trailingAnchor.constraint(equalTo: view.trailingAnchor, constant: -20), spinner.centerYAnchor.constraint(equalTo: close.centerYAnchor),
            web.topAnchor.constraint(equalTo: close.bottomAnchor), web.leadingAnchor.constraint(equalTo: view.leadingAnchor), web.trailingAnchor.constraint(equalTo: view.trailingAnchor), web.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        if done != nil { RedditPipe.store.httpCookieStore.add(self) }
        web.load(URLRequest(url: start))
    }

    private func made(_ config: WKWebViewConfiguration) -> WKWebView {
        let w = WKWebView(frame: .zero, configuration: config)
        w.customUserAgent = RedditPipe.agent   // Reddit's phone site only shows "get the app"
        w.navigationDelegate = self
        w.uiDelegate = self
        w.allowsBackForwardNavigationGestures = true
        return w
    }

    private func leave() {
        if let last = popups.popLast() { last.removeFromSuperview(); return }
        finish(false)
    }
    private func finish(_ ok: Bool) {
        guard presentingViewController != nil else { return }
        RedditPipe.store.httpCookieStore.remove(self)
        let tell = done, after = closed
        done = nil
        closed = nil
        dismiss(animated: true) { tell?(ok); after?() }
    }

    // Signed in as soon as Reddit's sign-in cookie is there and Reddit knows who it belongs to
    nonisolated func cookiesDidChange(in store: WKHTTPCookieStore) { Task { @MainActor in await self.look() } }
    private func look() async {
        guard done != nil, !checking else { return }
        checking = true
        defer { checking = false }
        guard await RedditPipe.shared.signedIn(), await RedditPipe.shared.name() != nil else { return }
        finish(true)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { spinner.startAnimating() }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { spinner.stopAnimating(); Task { await look() } }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { spinner.stopAnimating() }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        spinner.stopAnimating()
        guard (error as NSError).code != NSURLErrorCancelled, webView === web else { return }
        let alert = UIAlertController(title: "Reddit didn't open", message: error.localizedDescription, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Try again", style: .default) { [weak self] _ in guard let self else { return }; self.web.load(URLRequest(url: self.start)) })
        alert.addAction(UIAlertAction(title: "Close", style: .cancel) { [weak self] _ in self?.finish(false) })
        present(alert, animated: true)
    }
    // Stays on web pages: a link into another app is left alone
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(["https", "http", "about", "blob", "data"].contains(action.request.url?.scheme?.lowercased() ?? "") ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, createWebViewWith config: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        let w = made(config)
        w.frame = web.frame
        w.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.addSubview(w)
        popups.append(w)
        return w
    }
    func webViewDidClose(_ webView: WKWebView) { popups.removeAll { $0 === webView }; if webView !== web { webView.removeFromSuperview() } }
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(alert, animated: true)
    }
}
