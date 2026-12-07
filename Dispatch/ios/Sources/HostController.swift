import UIKit
import WebKit
import AuthenticationServices
import Security

/// Hosts the web UI and answers its bridge calls: window.webkit.messageHandlers.host.postMessage({id, cmd, args}).
/// Replies go back through window.__dispatchHostReply(id, ok, value).
final class HostController: UIViewController, WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, ASWebAuthenticationPresentationContextProviding {
    private var web: WKWebView!
    private let scheme = AppScheme()
    private var authSession: ASWebAuthenticationSession?
    private lazy var session: URLSession = {
        let cfg = URLSessionConfiguration.ephemeral          // no shared cookie/cache store for mail traffic
        cfg.timeoutIntervalForRequest = 60
        cfg.httpAdditionalHeaders = ["User-Agent": "Dispatch/\(Self.version) iOS"]
        return URLSession(configuration: cfg)
    }()

    static var version: String { Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0" }
    private static let allowedHosts: Set<String> = ["graph.microsoft.com", "login.microsoftonline.com", "gmail.googleapis.com", "oauth2.googleapis.com", "www.googleapis.com", "people.googleapis.com", "autoconfig.thunderbird.net"]

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black
        let config = WKWebViewConfiguration()
        config.setURLSchemeHandler(scheme, forURLScheme: "dispatch")
        config.userContentController.add(WeakHandler(self), name: "host")
        let info = Bundle.main.infoDictionary ?? [:]
        let boot: [String: Any] = [
            "version": Self.version,
            "bundleId": Bundle.main.bundleIdentifier ?? "app.dispatch.mail",
            "googleClientId": info["DispatchGoogleClientID"] as? String ?? "",
            "microsoftClientId": info["DispatchMicrosoftClientID"] as? String ?? "",
        ]
        let json = String(data: try! JSONSerialization.data(withJSONObject: boot), encoding: .utf8)!
        config.userContentController.addUserScript(WKUserScript(source: "window.__DISPATCH_IOS__ = \(json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: view.bounds, configuration: config)
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.scrollView.isScrollEnabled = false
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.uiDelegate = self
        if #available(iOS 16.4, *) { web.isInspectable = true }
        view.addSubview(web)
        web.load(URLRequest(url: URL(string: "dispatch://app/index.html")!))
    }

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    // Recover if iOS kills the web content process under memory pressure.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    // Links: only our own pages load in the web view; anything else opens in Safari.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.cancel) }
        if url.scheme == "dispatch" || url.scheme == "about" || url.scheme == "data" { return decisionHandler(.allow) }
        if ["http", "https", "mailto"].contains(url.scheme ?? "") { UIApplication.shared.open(url) }
        decisionHandler(.cancel)
    }

    // window.confirm / alert / prompt from the page (link confirmation, "send without subject?").
    func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        present(a, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        present(a, animated: true)
    }
    func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        let a = UIAlertController(title: nil, message: prompt, preferredStyle: .alert)
        a.addTextField { $0.text = defaultText; $0.keyboardType = .URL }
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
        present(a, animated: true)
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { view.window ?? ASPresentationAnchor() }

    // MARK: bridge

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let id = body["id"] as? Int, let cmd = body["cmd"] as? String else { return }
        let args = body["args"] as? [String: Any] ?? [:]
        let reply: (Bool, Any?) -> Void = { [weak self] ok, value in
            DispatchQueue.main.async { self?.reply(id: id, ok: ok, value: value) }
        }
        switch cmd {
        case "http": http(args["req"] as? [String: Any] ?? [:], reply)
        case "keychainGet": reply(true, Keychain.get(args["key"] as? String ?? ""))
        case "keychainSet": reply(Keychain.set(args["key"] as? String ?? "", args["value"] as? String ?? ""), nil)
        case "keychainDelete": Keychain.delete(args["key"] as? String ?? ""); reply(true, nil)
        case "dbLoad": reply(true, FileDB.shared.load(table: args["table"] as? String ?? ""))
        case "dbGet": reply(true, FileDB.shared.get(table: args["table"] as? String ?? "", key: args["key"] as? String ?? ""))
        case "dbWrite":
            do { try FileDB.shared.write(ops: args["ops"] as? [[String: Any]] ?? []); reply(true, nil) } catch { reply(false, error.localizedDescription) }
        case "dbClear": FileDB.shared.clear(); reply(true, nil)
        case "authorize": authorize(url: args["url"] as? String ?? "", scheme: args["scheme"] as? String ?? "", reply)
        case "openExternal":
            if let s = args["url"] as? String, let u = URL(string: s), ["http", "https", "mailto"].contains(u.scheme ?? "") { UIApplication.shared.open(u) }
            reply(true, nil)
        case "notify": Notifier.post(title: args["title"] as? String ?? "", body: args["body"] as? String ?? ""); reply(true, nil)
        case "shareFile": shareFile(name: args["name"] as? String ?? "attachment", base64: args["base64"] as? String ?? "", reply)
        case "socketOpen":
            SocketPool.shared.open(host: args["host"] as? String ?? "", port: args["port"] as? Int ?? 0, tls: args["tls"] as? Bool ?? true) { r in
                switch r { case .success(let id): reply(true, id); case .failure(let e): reply(false, e.localizedDescription) }
            }
        case "socketWrite": SocketPool.shared.write(id: args["id"] as? Int ?? 0, base64: args["data"] as? String ?? "") { e in reply(e == nil, e?.localizedDescription) }
        case "socketRead":
            SocketPool.shared.read(id: args["id"] as? Int ?? 0, timeoutMs: args["timeoutMs"] as? Int ?? 30000) { r in
                switch r { case .success(let s): reply(true, s); case .failure(let e): reply(false, e.localizedDescription) }
            }
        case "socketStartTls": SocketPool.shared.startTLS(id: args["id"] as? Int ?? 0) { e in reply(e == nil, e?.localizedDescription) }
        case "socketClose": SocketPool.shared.close(id: args["id"] as? Int ?? 0); reply(true, nil)
        default: reply(false, "unknown command \(cmd)")
        }
    }

    private func reply(id: Int, ok: Bool, value: Any?) {
        let payload: Any = value ?? NSNull()
        let data = (try? JSONSerialization.data(withJSONObject: [payload], options: [.fragmentsAllowed])) ?? Data("[null]".utf8)
        let json = String(data: data, encoding: .utf8) ?? "[null]"
        web.evaluateJavaScript("window.__dispatchHostReply(\(id), \(ok), \(json)[0])")
    }

    private func http(_ req: [String: Any], _ reply: @escaping (Bool, Any?) -> Void) {
        guard let s = req["url"] as? String, let url = URL(string: s), url.scheme == "https", let host = url.host, Self.allowedHosts.contains(host) else {
            return reply(false, "blocked host")
        }
        var r = URLRequest(url: url)
        r.httpMethod = req["method"] as? String ?? "GET"
        for (k, v) in req["headers"] as? [String: String] ?? [:] { r.setValue(v, forHTTPHeaderField: k) }
        if let b = req["body"] as? String { r.httpBody = Data(b.utf8) }
        session.dataTask(with: r) { data, res, err in
            if let err { return reply(false, err.localizedDescription) }
            let h = res as? HTTPURLResponse
            var headers: [String: String] = [:]
            for (k, v) in h?.allHeaderFields ?? [:] { headers[String(describing: k).lowercased()] = String(describing: v) }
            reply(true, ["status": h?.statusCode ?? 0, "headers": headers, "body": String(data: data ?? Data(), encoding: .utf8) ?? ""])
        }.resume()
    }

    private func authorize(url: String, scheme: String, _ reply: @escaping (Bool, Any?) -> Void) {
        guard let u = URL(string: url), u.scheme == "https" else { return reply(false, "bad sign-in URL") }
        let s = ASWebAuthenticationSession(url: u, callbackURLScheme: scheme) { callback, error in
            if let callback { reply(true, callback.absoluteString) }
            else { reply(false, (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin ? "Sign-in was cancelled." : error?.localizedDescription ?? "Sign-in failed") }
        }
        s.presentationContextProvider = self
        s.prefersEphemeralWebBrowserSession = false
        authSession = s
        DispatchQueue.main.async { s.start() }
    }

    private func shareFile(name: String, base64: String, _ reply: @escaping (Bool, Any?) -> Void) {
        guard let data = Data(base64Encoded: base64, options: .ignoreUnknownCharacters) else { return reply(false, "bad data") }
        let safe = name.replacingOccurrences(of: "/", with: "_")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(safe)
        do { try data.write(to: url, options: [.atomic, .completeFileProtection]) } catch { return reply(false, error.localizedDescription) }
        DispatchQueue.main.async {
            let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
            vc.popoverPresentationController?.sourceView = self.view
            vc.completionWithItemsHandler = { _, _, _, _ in try? FileManager.default.removeItem(at: url) }
            self.present(vc, animated: true)
            reply(true, nil)
        }
    }
}

/// Avoids a retain cycle between WKUserContentController and the controller.
final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { target?.userContentController(c, didReceive: m) }
}

/// Serves the bundled web app at dispatch://app/…
final class AppScheme: NSObject, WKURLSchemeHandler {
    private let root = Bundle.main.url(forResource: "Web", withExtension: nil)!
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        var path = url.path.isEmpty || url.path == "/" ? "/index.html" : url.path
        if path.contains("..") { path = "/index.html" }
        let file = root.appendingPathComponent(String(path.dropFirst()))
        guard let data = try? Data(contentsOf: file) else {
            task.didFailWithError(URLError(.fileDoesNotExist)); return
        }
        let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "svg": "image/svg+xml", "png": "image/png", "json": "application/json", "woff2": "font/woff2"]
        let mime = types[file.pathExtension] ?? "application/octet-stream"
        let res = HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": mime, "Content-Length": "\(data.count)", "Cache-Control": "no-store"])!
        task.didReceive(res); task.didReceive(data); task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

enum Keychain {
    private static func query(_ key: String) -> [String: Any] {
        [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.dispatch.tokens", kSecAttrAccount as String: key]
    }
    static func get(_ key: String) -> String? {
        var q = query(key); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    static func set(_ key: String, _ value: String) -> Bool {
        guard key.hasPrefix("dispatch.") else { return false }
        delete(key)
        var q = query(key)
        q[kSecValueData as String] = Data(value.utf8)
        q[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly   // readable for background refresh, never synced off the device
        return SecItemAdd(q as CFDictionary, nil) == errSecSuccess
    }
    static func delete(_ key: String) { SecItemDelete(query(key) as CFDictionary) }
}
