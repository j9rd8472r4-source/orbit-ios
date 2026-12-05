import UIKit
import WebKit

@main
final class Host: UIResponder, UIApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: UIWindow?
    private let controller = UIViewController()
    private let stateView = UILabel()
    private var view: WKWebView!
    private let env = ProcessInfo.processInfo.environment
    private var snapshot: [String: Any] = [:]
    private var breadcrumbs: [[String: Any]] = []
    private var transport: [[String: Any]] = []
    private var firstClick: Double?
    private var firstFrame: [String: Any]?
    private var blocked: String?
    private var polling = false
    private var mediaError: Int?
    private func now() -> Double { Date().timeIntervalSince1970 * 1_000 }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = controller
        window.makeKeyAndVisible()
        self.window = window

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let observer = script("live-player-observer")
        config.userContentController.add(self, name: "liveProbe")
        config.userContentController.addUserScript(WKUserScript(source: observer, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let arm = env["LIVE_ARM"], ["pristine", "signal51", "signalCurrent"].contains(arm) {
            // Compare application scripts on a common browser/session policy.
            // Historical arms remain unchanged. Current Signal exercises its
            // shipped request/response ad policy and Safari mobile user agent.
            let current = arm == "signalCurrent"
            if current {
                config.userContentController.addUserScript(WKUserScript(source: script("signal-bridge"), injectionTime: .atDocumentStart, forMainFrameOnly: true))
            }
            let prelude = """
            window.isAndroid = true;
            window.NouTubeIOS = true;
            window.SignalPreloadEnabled = false;
            window.NouTubeNoAdRequests = \(current);
            window.NouTubeInitialSettings = { blockAds: \(current) };
            window.signalLiveBundleStart = performance.timeOrigin + performance.now();
            """
            let bundle = script(arm)
            let finish = "\n;window.signalLiveBundleEnd = performance.timeOrigin + performance.now();"
            config.userContentController.addUserScript(WKUserScript(source: prelude + "\n" + bundle + finish, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        view = WKWebView(frame: .zero, configuration: config)
        if env["LIVE_ARM"] == "signalCurrent" {
            view.customUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Mobile/15E148 Safari/604.1"
        }
        view.navigationDelegate = self
        view.accessibilityIdentifier = "live-browser"
        view.translatesAutoresizingMaskIntoConstraints = false
        stateView.translatesAutoresizingMaskIntoConstraints = false
        stateView.accessibilityIdentifier = "live-state"
        stateView.isAccessibilityElement = true
        stateView.text = "Playback measurement"
        controller.view.addSubview(stateView)
        controller.view.addSubview(view)
        NSLayoutConstraint.activate([
            stateView.topAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.topAnchor),
            stateView.leftAnchor.constraint(equalTo: controller.view.leftAnchor),
            stateView.rightAnchor.constraint(equalTo: controller.view.rightAnchor),
            stateView.heightAnchor.constraint(equalToConstant: 24),
            view.topAnchor.constraint(equalTo: stateView.bottomAnchor),
            view.leftAnchor.constraint(equalTo: controller.view.leftAnchor),
            view.rightAnchor.constraint(equalTo: controller.view.rightAnchor),
            view.bottomAnchor.constraint(equalTo: controller.view.safeAreaLayoutGuide.bottomAnchor)
        ])
        guard let id = env["LIVE_ID"], id.range(of: "^[A-Za-z0-9_-]{11}$", options: .regularExpression) != nil else { return true }
        var url = URLComponents(string: "https://m.youtube.com/watch")!
        url.queryItems = [URLQueryItem(name: "v", value: id)]
        if let query = env["LIVE_QUERY"] {
            url.path = "/results"
            url.queryItems = [URLQueryItem(name: "search_query", value: query)]
        }
        transport.append(["event": "nativeLoadIssued", "at": now()])
        view.load(URLRequest(url: url.url!))
        Timer.scheduledTimer(withTimeInterval: 0.45, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.poll(id) }
        }
        publish()
        return true
    }

    private func script(_ name: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: "js"), let source = try? String(contentsOf: url, encoding: .utf8) else {
            fatalError("Missing bundled probe resource \(name)")
        }
        return source
    }

    private func publish() {
        var report: [String: Any] = ["snapshot": snapshot, "transport": transport, "events": breadcrumbs]
        report["firstClick"] = firstClick
        report["frame"] = firstFrame
        report["blocked"] = blocked
        report["mediaError"] = mediaError
        if let json = try? JSONSerialization.data(withJSONObject: report, options: .sortedKeys) {
            stateView.accessibilityValue = String(data: json, encoding: .utf8)
        }
    }

    private func poll(_ id: String) {
        guard !polling, blocked == nil else { return }
        polling = true
        let query = env["LIVE_QUERY"] != nil
        view.evaluateJavaScript("window.signalLiveSnapshot?.('\(id)', \(query))") { [weak self] result, _ in
            guard let self else { return }
            self.polling = false
            if let value = result as? [String: Any] {
                self.snapshot = value
                if let reason = value["restriction"] as? String, reason != "player-unavailable" { self.blocked = reason }
            }
            self.publish()
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              ["m.youtube.com", "www.youtube.com"].contains(message.frameInfo.securityOrigin.host),
              let value = message.body as? [String: Any], let type = value["type"] as? String else { return }
        if breadcrumbs.count < 16 { breadcrumbs.append(value) }
        if type == "trusted", firstClick == nil { firstClick = value["at"] as? Double }
        if type == "media-error" { mediaError = value["code"] as? Int }
        if type == "player-restriction", let code = value["code"] as? Int, [401, 403, 429].contains(code) {
            blocked = "player-http-\(code)"
            view.stopLoading()
        }
        if type == "frame", value["selected"] as? String == env["LIVE_ID"], firstFrame == nil { firstFrame = value }
        publish()
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { log("provisional") }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { log("commit") }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { log("finish") }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { log("web-process-ended") }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        log("navigation-error", code: (error as NSError).code)
    }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse {
            log("headers", code: http.statusCode)
            if [401, 403, 429].contains(http.statusCode) { blocked = "http-\(http.statusCode)" }
        }
        decisionHandler(blocked == nil ? .allow : .cancel)
    }
    private func log(_ event: String, code: Int? = nil) {
        var row: [String: Any] = ["event": event, "at": now()]
        row["code"] = code
        if transport.count < 18 { transport.append(row) }
        publish()
    }
}
