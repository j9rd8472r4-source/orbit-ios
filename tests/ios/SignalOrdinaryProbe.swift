import UIKit
import WebKit

@main
final class SignalOrdinaryProbe: UIResponder, UIApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    var window: UIWindow?
    private let root = UIViewController()
    private let pool = WKProcessPool()
    private let fixture = "http://127.0.0.1:18357"
    private let fixtureStore = WKWebsiteDataStore.nonPersistent()
    private var observed: [String: Any]?
    private var progress: [String: Any]?
    private var native: [String: Double] = [:]
    private weak var testedView: WKWebView?
    private let script = try! String(contentsOf: Bundle.main.url(forResource: "ordinary-playback-page", withExtension: "js")!, encoding: .utf8)
    private func clock() -> Double { Date().timeIntervalSince1970 * 1000 }

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        window.makeKeyAndVisible()
        self.window = window
        Task { await run() }
        return true
    }

    private func makeView(variant: String? = nil, fixtureSession: Bool = false) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.processPool = pool
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        config.websiteDataStore = fixtureSession ? fixtureStore : .nonPersistent()
        config.userContentController.add(self, name: "ordinary")
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let variant, let url = Bundle.main.url(forResource: variant, withExtension: "js"),
           let bundle = try? String(contentsOf: url, encoding: .utf8) {
            let flags = """
            window.NouTubeIOS = true;
            window.SignalPreloadEnabled = false;
            window.NouTubeNoAdRequests = false;
            window.NouTubeInitialSettings = { blockAds: false };
            """
            let mark = "\n;window.ordinaryBundleEnd = performance.timeOrigin + performance.now();"
            config.userContentController.addUserScript(WKUserScript(source: flags + "\n" + bundle + mark, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let view = WKWebView(frame: root.view.bounds, configuration: config)
        view.navigationDelegate = self
        root.view.addSubview(view)
        return view
    }

    private func remove(_ view: WKWebView) {
        view.stopLoading()
        view.navigationDelegate = nil
        view.configuration.userContentController.removeScriptMessageHandler(forName: "ordinary")
        view.removeFromSuperview()
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.webView === testedView, observed == nil, let result = message.body as? [String: Any] else { return }
        if result["status"] as? String == "progress" { progress = result }
        else { observed = result }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        if webView === testedView { native["navigationStart"] = clock() }
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if webView === testedView { native["navigationCommit"] = clock() }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if webView === testedView, response.isForMainFrame {
            native["response"] = clock()
            if let http = response.response as? HTTPURLResponse, http.statusCode >= 400 {
                observed = ["status": "http-error", "code": http.statusCode]
            }
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === testedView, observed == nil { observed = ["status": "navigation-error", "code": (error as NSError).code] }
    }

    @discardableResult
    private func collect(tap: Double, group: String, iteration: Int, seconds: Double) async -> Bool {
        let deadline = ProcessInfo.processInfo.systemUptime + seconds
        while observed == nil && ProcessInfo.processInfo.systemUptime < deadline {
            try? await Task.sleep(nanoseconds: 25_000_000)
        }
        var item = observed ?? progress ?? [:]
        if observed == nil { item["status"] = "timeout" }
        item["group"] = group
        item["iteration"] = iteration
        item["tap"] = tap
        item["native"] = native
        if let data = try? JSONSerialization.data(withJSONObject: item, options: [.sortedKeys]),
           let text = String(data: data, encoding: .utf8) {
            print("ORDINARY_PROBE \(text)")
            fflush(stdout)
        }
        testedView = nil
        observed = nil
        progress = nil
        native = [:]
        return item["status"] as? String == "http-error" && [401, 403, 429].contains(item["code"] as? Int ?? 0)
    }

    private func runLocal() async {
        let warm = makeView(fixtureSession: true)
        let reload = makeView(fixtureSession: true)
        warm.load(URLRequest(url: URL(string: fixture + "/shell")!))
        reload.load(URLRequest(url: URL(string: fixture + "/shell")!))
        try? await Task.sleep(nanoseconds: 1_500_000_000)
        let cases = ["fresh-view", "warm-document", "warm-reload"]
        for i in 0..<18 {
            let delay = i.isMultiple(of: 2) ? 100 : 400
            for offset in cases.indices {
                let group = cases[(i + offset) % cases.count]
                let query = "?run=\(group)-\(i)&delay=\(delay)"
                let tap = clock()
                let view = group == "fresh-view" ? makeView(fixtureSession: true) : group == "warm-reload" ? reload : warm
                testedView = view
                root.view.bringSubviewToFront(view)
                if group == "warm-document" {
                    view.evaluateJavaScript("window.ordinarySelect?.('\(query)', false)", completionHandler: nil)
                } else {
                    view.load(URLRequest(url: URL(string: fixture + "/ordinary" + query)!))
                }
                await collect(tap: tap, group: group, iteration: i, seconds: 5)
                if group == "fresh-view" { remove(view) }
            }
        }
        remove(warm)
        remove(reload)
    }

    private func runPublicWeb() async {
        let ids = ["jNQXAC9IVRw", "aqz-KE-bpKQ"]
        let variants = ["plain-web", "pristine", "signal50", "signal51"]
        for (i, id) in ids.enumerated() {
            for variant in i.isMultiple(of: 2) ? variants : variants.reversed().map({ $0 }) {
                let view = makeView(variant: variant == "plain-web" ? nil : variant)
                testedView = view
                let tap = clock()
                let url = URL(string: "https://m.youtube.com/watch?v=\(id)")!
                view.load(URLRequest(url: url))
                let restricted = await collect(tap: tap, group: variant, iteration: i, seconds: 10)
                remove(view)
                if restricted { return }
                try? await Task.sleep(nanoseconds: 1_000_000_000)
            }
        }
    }

    private func run() async {
        if ProcessInfo.processInfo.arguments.contains("--public-web") { await runPublicWeb() }
        else { await runLocal() }
        print("ORDINARY_PROBE_DONE")
        fflush(stdout)
        exit(0)
    }
}
