import UIKit
import WebKit

@main
final class Probe: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = PlaybackLab()
        window.makeKeyAndVisible()
        self.window = window
        return true
    }
}

private final class PlaybackLab: UIViewController, WKNavigationDelegate, WKScriptMessageHandler {
    private enum Mode: Int { case watch, embed }
    private static let film = [("Zoo", "jNQXAC9IVRw"), ("Animation", "aqz-KE-bpKQ"), ("Space", "4czjS9h4Fpg"), ("Education", "aircAruvnKk")]
    private let mode = UISegmentedControl(items: ["Desktop watch", "Official embed"])
    private let titles = UISegmentedControl(items: PlaybackLab.film.map { $0.0 })
    private let player = UIView()
    private let status = UILabel()
    private let clock = UILabel()
    private let store = WKWebsiteDataStore.nonPersistent()
    private let watchWorld = WKContentWorld.world(name: "SignalWatchProbe")
    private var browser: WKWebView?
    private var path: Mode?
    private var target: String?
    private var tap = 0.0
    private var firstPlaying = false
    private var firstFrame = false
    private var halted = false
    private var deadline: Timer?
    private var measurements = [[String: Any]]()

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        mode.selectedSegmentIndex = 0
        titles.selectedSegmentIndex = 0
        status.numberOfLines = 0
        status.text = "Choose a route and a video, then tap Load. The player's own controls stay visible."
        clock.font = .monospacedDigitSystemFont(ofSize: 13, weight: .regular)
        clock.text = "Swipe the position row to seek on desktop watch."
        clock.isUserInteractionEnabled = true
        clock.accessibilityHint = "Use the minus ten and plus ten buttons to seek."
        let swipeBack = UISwipeGestureRecognizer(target: self, action: #selector(back))
        swipeBack.direction = .left
        clock.addGestureRecognizer(swipeBack)
        let swipeForward = UISwipeGestureRecognizer(target: self, action: #selector(forward))
        swipeForward.direction = .right
        clock.addGestureRecognizer(swipeForward)
        player.backgroundColor = .black
        let commands = UIStackView(arrangedSubviews: [button("-10", #selector(back)), button("Play", #selector(play)),
                                                       button("Pause", #selector(pause)), button("+10", #selector(forward))])
        commands.distribution = .fillEqually
        let stack = UIStackView(arrangedSubviews: [mode, titles, button("Load selected video", #selector(loadVideo)),
                                                    player, commands, clock, status, button("Share measurements", #selector(share))])
        stack.axis = .vertical
        stack.spacing = 10
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        status.setContentHuggingPriority(.required, for: .vertical)
        let safe = view.safeAreaLayoutGuide
        NSLayoutConstraint.activate([
            stack.leadingAnchor.constraint(equalTo: safe.leadingAnchor, constant: 12),
            stack.trailingAnchor.constraint(equalTo: safe.trailingAnchor, constant: -12),
            stack.topAnchor.constraint(equalTo: safe.topAnchor, constant: 8),
            stack.bottomAnchor.constraint(equalTo: safe.bottomAnchor, constant: -8),
            player.heightAnchor.constraint(greaterThanOrEqualToConstant: 200)
        ])
    }

    private func button(_ title: String, _ selector: Selector) -> UIButton {
        let button = UIButton(type: .system)
        button.setTitle(title, for: .normal)
        button.addTarget(self, action: selector, for: .touchUpInside)
        return button
    }

    private func resource(_ name: String, _ type: String) -> String {
        guard let url = Bundle.main.url(forResource: name, withExtension: type),
              let text = try? String(contentsOf: url, encoding: .utf8) else { preconditionFailure("Missing playback resource") }
        return text
    }

    private func openBrowser(for route: Mode) -> WKWebView {
        if let browser, path == route { return browser }
        browser?.stopLoading()
        browser?.removeFromSuperview()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = store
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        if #available(iOS 16.4, *) { config.preferences.isElementFullscreenEnabled = true }
        config.mediaTypesRequiringUserActionForPlayback = []
        if route == .watch {
            config.defaultWebpagePreferences.preferredContentMode = .desktop
            config.userContentController.add(self, contentWorld: watchWorld, name: "signalWatch")
            config.userContentController.addUserScript(WKUserScript(source: resource("watch", "js"),
                injectionTime: .atDocumentStart, forMainFrameOnly: true, in: watchWorld))
        } else {
            config.userContentController.add(self, name: "signalEmbed")
        }
        let next = WKWebView(frame: player.bounds, configuration: config)
        next.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        next.navigationDelegate = self
        player.addSubview(next)
        browser = next
        path = route
        return next
    }

    @objc private func loadVideo() {
        guard !halted, let route = Mode(rawValue: mode.selectedSegmentIndex), Self.film.indices.contains(titles.selectedSegmentIndex) else { return }
        let id = Self.film[titles.selectedSegmentIndex].1
        tap = Date().timeIntervalSince1970 * 1_000
        target = id
        firstPlaying = false
        firstFrame = false
        let web = openBrowser(for: route)
        status.text = "Loading. If the provider shows Play, tap it."
        clock.text = "Waiting for playback position."
        log("selection")
        deadline?.invalidate()
        deadline = Timer.scheduledTimer(withTimeInterval: 15, repeats: false) { [weak self] _ in
            guard let self, !self.halted, !self.firstFrame, !(self.path == .embed && self.firstPlaying) else { return }
            self.log("timeout")
            self.status.text = "No confirmed start within 15 seconds. Check the player's visible message."
        }
        switch route {
        case .watch:
            var url = URLComponents(string: "https://www.youtube.com/watch")!
            url.queryItems = [URLQueryItem(name: "v", value: id)]
            web.load(URLRequest(url: url.url!))
        case .embed:
            let identifier = Bundle.main.bundleIdentifier!
            web.loadHTMLString(resource("embed", "html").replacingOccurrences(of: "__VIDEO_ID__", with: id),
                               baseURL: URL(string: "https://" + identifier.lowercased() + "/"))
        }
    }

    @objc private func play() { command("play") }
    @objc private func pause() { command("pause") }
    @objc private func back() { command("skip", -10) }
    @objc private func forward() { command("skip", 10) }
    private func command(_ command: String, _ value: Double = 0) {
        guard !halted, let browser, let path else { return }
        let function = path == .watch ? "signalWatchCommand" : "signalEmbedCommand"
        browser.callAsyncJavaScript("return window.\(function)?.(kind, value) === true", arguments: ["kind": command, "value": value],
                                    in: nil, in: path == .watch ? watchWorld : .page) { [weak self] result in
            if (try? result.get() as? Bool) != true { self?.status.text = "That command is unavailable here. Use YouTube's visible player controls." }
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !halted, message.webView === browser, message.frameInfo.isMainFrame,
              let body = message.body as? [String: Any], let event = body["event"] as? String,
              let document = body["document"] as? Double, document >= tap - 2,
              let id = body["id"] as? String, id == target else { return }
        let host = message.frameInfo.securityOrigin.host
        if path == .watch {
            guard ["www.youtube.com", "m.youtube.com"].contains(host), message.name == "signalWatch" else { return }
        } else {
            guard host == Bundle.main.bundleIdentifier?.lowercased(), message.name == "signalEmbed" else { return }
        }
        if let position = body["position"] as? Double, position.isFinite,
           let duration = body["duration"] as? Double, duration.isFinite {
            clock.text = "Position \(Int(position)) s of \(Int(duration)) s"
        }
        if event == "progress" { return }
        let elapsed = log(event, code: body["code"] as? Int, at: body["at"] as? Double, surface: body["surface"] as? String)
        switch event {
        case "content-frame" where !firstFrame && elapsed != nil:
            firstFrame = true
            deadline?.invalidate()
            status.text = "First content frame in \(elapsed!) ms."
        case "playing" where !firstPlaying:
            firstPlaying = true
            if path == .embed {
                deadline?.invalidate()
                status.text = "Embed reported playing in \(elapsed ?? 0) ms. Frame timing is unavailable."
            }
        case "restriction": halt("YouTube requires verification. The probe has stopped.")
        case "embed-error", "embed-script-error":
            deadline?.invalidate()
            status.text = "The embed reported an error. Share the measurements for the error code."
        case "play-rejected": status.text = "Tap Play on YouTube's player to continue."
        default: break
        }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { log("navigation-start") }
    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) { log("navigation-commit") }
    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse {
            log("response", code: http.statusCode)
            if [401, 403, 429].contains(http.statusCode) || http.url?.host?.hasPrefix("consent.") == true || http.url?.host?.hasPrefix("accounts.") == true {
                halt("YouTube restricted playback or needs sign-in. The probe has stopped.")
                decisionHandler(.cancel)
                return
            }
        }
        decisionHandler(.allow)
    }

    private func halt(_ message: String) {
        halted = true
        deadline?.invalidate()
        browser?.stopLoading()
        status.text = message
    }

    @discardableResult private func log(_ event: String, code: Int? = nil, at: Double? = nil, surface: String? = nil) -> Int? {
        guard measurements.count < 350, let path, tap > 0 else { return nil }
        let raw = (at ?? Date().timeIntervalSince1970 * 1_000) - tap
        guard raw.isFinite, raw >= 0, raw < 600_000 else { return nil }
        let elapsed = Int(raw.rounded())
        var row: [String: Any] = ["route": path == .watch ? "desktop-watch" : "embed", "event": event, "elapsedMs": elapsed]
        row["label"] = Self.film.first { $0.1 == target }?.0
        row["code"] = code
        if let surface, ["mobile", "desktop", "unknown"].contains(surface) { row["surface"] = surface }
        measurements.append(row)
        return elapsed
    }

    @objc private func share() {
        guard let data = try? JSONSerialization.data(withJSONObject: measurements, options: [.prettyPrinted, .sortedKeys]),
              let text = String(data: data, encoding: .utf8) else { return }
        let sheet = UIActivityViewController(activityItems: [text], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = status
        present(sheet, animated: true)
    }
}
