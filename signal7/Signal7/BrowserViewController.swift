import UIKit
import WebKit

/// WKWebKit keeps its message handlers strongly; this breaks the cycle.
private final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(c, didReceive: m)
    }
}

/// One WKWebView on mobile YouTube, created once at launch and kept for the whole session.
/// Every video tap stays inside YouTube's own page router (no new document, no new view).
final class BrowserViewController: UIViewController, WKNavigationDelegate, WKUIDelegate, WKScriptMessageHandler {
    private var webView: WKWebView!
    private let status = UILabel()
    private let diag = Diagnostics.shared
    private let home = URL(string: "https://m.youtube.com/")!
    private var homeLoaded = false
    private lazy var pageScript: String = {
        guard let url = Bundle.main.url(forResource: "signal7", withExtension: "js"),
              let js = try? String(contentsOf: url) else { return "" }
        return js
    }()

    override var preferredStatusBarStyle: UIStatusBarStyle { .lightContent }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .black

        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true                // m.youtube.com plays inline, never AVKit fullscreen
        config.mediaTypesRequiringUserActionForPlayback = []   // the page may start playback right after the tap
        config.allowsPictureInPictureMediaPlayback = true
        config.websiteDataStore = .default()                   // keep YouTube's cookies/consent between launches
        // Same identity as Safari on this iPhone (WebKit's default ends at "Mobile/15E148").
        let v = UIDevice.current.systemVersion.split(separator: ".")
        let safari = v.count >= 2 ? "\(v[0]).\(v[1])" : String(v.first ?? "18")
        config.applicationNameForUserAgent = "Version/\(safari) Mobile/15E148 Safari/604.1"
        config.userContentController.add(WeakHandler(self), name: "s7")

        webView = WKWebView(frame: .zero, configuration: config)
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.allowsBackForwardNavigationGestures = true
        webView.backgroundColor = .black
        webView.isOpaque = false
        if #available(iOS 16.4, *) { webView.isInspectable = true }
        installScripts()
        diag.launchMark("webview")

        let bar = makeBar()
        webView.translatesAutoresizingMaskIntoConstraints = false
        bar.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(webView)
        view.addSubview(bar)
        NSLayoutConstraint.activate([
            webView.topAnchor.constraint(equalTo: view.safeAreaLayoutGuide.topAnchor),
            webView.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: bar.topAnchor),
            bar.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            bar.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            bar.bottomAnchor.constraint(equalTo: view.safeAreaLayoutGuide.bottomAnchor),
            bar.heightAnchor.constraint(equalToConstant: 44),
        ])

        diag.onChange = { [weak self] in self?.refreshStatus() }
        refreshStatus()
        webView.load(URLRequest(url: home))
    }

    private func installScripts() {
        let c = webView.configuration.userContentController
        c.removeAllUserScripts()
        c.addUserScript(WKUserScript(source: Settings.js + pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    /// Settings apply at once to the open page, and to every page loaded afterwards.
    func settingsChanged() {
        installScripts()
        webView.evaluateJavaScript(Settings.js, completionHandler: nil)
    }

    // MARK: bar

    private func makeBar() -> UIView {
        let bar = UIStackView()
        bar.axis = .horizontal
        bar.distribution = .fill
        bar.alignment = .center
        bar.spacing = 4
        bar.isLayoutMarginsRelativeArrangement = true
        bar.layoutMargins = UIEdgeInsets(top: 0, left: 8, bottom: 0, right: 8)
        bar.backgroundColor = UIColor(white: 0.06, alpha: 1)

        func button(_ symbol: String, _ action: Selector) -> UIButton {
            let b = UIButton(type: .system)
            b.setImage(UIImage(systemName: symbol), for: .normal)
            b.tintColor = .white
            b.addTarget(self, action: action, for: .touchUpInside)
            b.widthAnchor.constraint(equalToConstant: 44).isActive = true
            return b
        }
        status.textColor = UIColor(white: 0.85, alpha: 1)
        status.font = .monospacedDigitSystemFont(ofSize: 13, weight: .medium)
        status.textAlignment = .center
        status.setContentHuggingPriority(.defaultLow, for: .horizontal)
        let diagButton = UIButton(type: .system)
        diagButton.setTitle("Diagnostics", for: .normal)
        diagButton.tintColor = UIColor(red: 0.35, green: 0.75, blue: 1, alpha: 1)
        diagButton.titleLabel?.font = .systemFont(ofSize: 14, weight: .semibold)
        diagButton.addTarget(self, action: #selector(openDiagnostics), for: .touchUpInside)

        bar.addArrangedSubview(button("chevron.left", #selector(goBack)))
        bar.addArrangedSubview(button("house", #selector(goHome)))
        bar.addArrangedSubview(status)
        bar.addArrangedSubview(diagButton)
        return bar
    }

    private func refreshStatus() {
        status.text = "7.0 · " + diag.statusLine
    }

    @objc private func goBack() { if webView.canGoBack { webView.goBack() } }
    @objc private func goHome() { webView.load(URLRequest(url: home)) }
    @objc private func openDiagnostics() {
        let vc = DiagnosticsViewController()
        vc.onSettingsChanged = { [weak self] in self?.settingsChanged() }
        let nav = UINavigationController(rootViewController: vc)
        present(nav, animated: true)
    }

    // MARK: page messages

    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        diag.handle(body)
    }

    // MARK: navigation

    private static func isInApp(_ host: String?) -> Bool {
        guard let h = host?.lowercased() else { return false }
        return h == "youtube.com" || h.hasSuffix(".youtube.com") || h == "youtu.be"
            || h.hasPrefix("accounts.google.") || h.hasSuffix(".google.com") || h.hasPrefix("consent.")
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { return decisionHandler(.allow) }
        let mainFrame = action.targetFrame?.isMainFrame ?? true
        guard mainFrame else { return decisionHandler(.allow) }
        let scheme = url.scheme?.lowercased() ?? ""
        if scheme == "about" || scheme == "blob" || scheme == "data" { return decisionHandler(.allow) }
        if (scheme == "http" || scheme == "https") && BrowserViewController.isInApp(url.host) {
            // A whole-document watch load (not YouTube's in-page router): start the clock here.
            if url.path == "/watch", let v = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "v" })?.value {
                diag.handle(["type": "nav", "v": v, "t": Diagnostics.nowMs()])
            }
            return decisionHandler(.allow)
        }
        decisionHandler(.cancel)
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if !homeLoaded { diag.launchMark("home-commit") }
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if !homeLoaded { homeLoaded = true; diag.launchMark("home-ready") }
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        webView.reload()
    }

    // target=_blank: open in place
    func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                 for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let url = action.request.url {
            if BrowserViewController.isInApp(url.host) { webView.load(action.request) } else { UIApplication.shared.open(url) }
        }
        return nil
    }
}
