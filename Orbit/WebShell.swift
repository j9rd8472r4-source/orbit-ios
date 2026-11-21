import SwiftUI
import WebKit
import Combine

// The app's screens are web pages served by Orbit on the PC (orbit-app/phone/, at /app/), shown full screen here.
// The same pages run in the desktop's iPhone preview, so what you try on the laptop is what the phone shows, and a
// screen change reaches the phone the next time the app opens, without reinstalling.
// Audio stays native (Player.swift: background audio, lock screen): the page sends commands to `orbit` and gets the
// player state back through window.orbitState().
struct WebShell: UIViewRepresentable {
    let server: Server
    let player: Player

    func makeCoordinator() -> Bridge { Bridge(server: server, player: player) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "orbit")
        config.allowsInlineMediaPlayback = true
        config.websiteDataStore = .nonPersistent()   // always the PC's current screens, never a stale copy
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = UIColor(Color.orbitBg)
        web.scrollView.backgroundColor = UIColor(Color.orbitBg)
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the notch and home bar itself
        web.scrollView.bounces = false
        web.navigationDelegate = context.coordinator
        context.coordinator.web = web
        context.coordinator.load()
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Bridge) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "orbit")
    }
}

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    weak var web: WKWebView?
    private let server: Server
    private let player: Player
    private var watch: AnyCancellable?
    private var sentQueue = "\u{0}"

    init(server: Server, player: Player) {
        self.server = server
        self.player = player
        super.init()
        // Player state to the page whenever it changes (position updates twice a second while playing).
        watch = player.objectWillChange
            .debounce(for: .milliseconds(60), scheduler: RunLoop.main)
            .sink { [weak self] _ in self?.pushState() }
    }

    func load() {
        guard let url = server.appURL else { return }
        sentQueue = "\u{0}"
        web?.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10))
    }

    // MARK: page -> player

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let int = { (key: String) -> Int? in (body[key] as? NSNumber)?.intValue }
        switch cmd {
        case "ready": sentQueue = "\u{0}"; pushState()
        case "play": if let tracks = decode([Track].self, body["tracks"]) { player.play(tracks, at: int("index") ?? 0) }
        case "toggle": player.toggle()
        case "next": player.next()
        case "previous": player.previous()
        case "seek": if let s = (body["seconds"] as? NSNumber)?.doubleValue { player.seek(s) }
        case "jump": if let i = int("index") { player.jump(to: i) }
        case "remove": if let i = int("index") { player.remove(at: i) }
        case "playNext": if let t = decode(Track.self, body["track"]) { player.playNext(t) }
        case "addToQueue": if let t = decode(Track.self, body["track"]) { player.addToQueue(t) }
        case "radio": if let t = decode(Track.self, body["track"]) { player.startRadio(t) }
        case "shuffle": player.toggleShuffle()
        case "repeat": player.cycleRepeat()
        case "open":
            if let s = body["url"] as? String, let u = URL(string: s), u.scheme == "https" { UIApplication.shared.open(u) }
        case "retry": load()
        case "unpair":
            player.stop()
            Task { @MainActor in self.server.unpair() }
        default: break
        }
    }

    private func decode<T: Decodable>(_ type: T.Type, _ value: Any?) -> T? {
        guard let value, JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    // MARK: player -> page

    private struct State: Encodable {
        let queue: [Track]?       // only sent when it changed
        let index: Int
        let playing: Bool
        let loading: Bool
        let position: Double
        let duration: Double
        let shuffle: Bool
        let `repeat`: String
        let error: String
    }

    private func pushState() {
        guard let web else { return }
        let ids = player.queue.map { $0.id }.joined(separator: ",")
        let state = State(queue: ids == sentQueue ? nil : player.queue,
                          index: player.index ?? -1,
                          playing: player.isPlaying,
                          loading: player.isLoading,
                          position: player.position.isFinite ? player.position : 0,
                          duration: player.duration.isFinite ? player.duration : 0,
                          shuffle: player.shuffle,
                          repeat: player.repeatMode == .one ? "one" : player.repeatMode == .all ? "all" : "off",
                          error: player.error ?? "")
        guard let data = try? JSONEncoder().encode(state), let json = String(data: data, encoding: .utf8) else { return }
        sentQueue = ids
        web.evaluateJavaScript("window.orbitState && window.orbitState(\(json))", completionHandler: nil)
    }

    // MARK: loading

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        // A PC with an older Orbit has no phone screens to serve.
        webView.evaluateJavaScript("typeof window.orbitState === 'function' || document.body.dataset.orbitError === '1'") { [weak self] result, _ in
            if (result as? Bool) != true { self?.showError("Orbit on your PC needs updating: it has no phone screens yet.") }
        }
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        showError(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        showError(error.localizedDescription)
    }

    private func showError(_ message: String) {
        let safe = message.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
        let button = "display:block;width:100%;margin:12px 0 0;padding:15px;border:0;font:800 14px -apple-system;letter-spacing:.06em;text-transform:uppercase"
        let html = """
        <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
        <body data-orbit-error="1" style="margin:0;min-height:100vh;box-sizing:border-box;display:flex;flex-direction:column;justify-content:center;padding:0 28px;background:#070707;color:#ece6d6;font:17px/1.4 -apple-system">
        <h1 style="margin:0 0 12px;font:900 30px/1.05 -apple-system;text-transform:uppercase">Can't reach your PC</h1>
        <p style="color:#a29c8c;margin:0 0 6px">\(safe)</p>
        <p style="color:#a29c8c;margin:0 0 18px">Make sure the PC is on, Orbit is open, and Settings › iPhone access is turned on. Away from home, use Tailscale.</p>
        <button style="\(button);background:#ff3322;color:#0a0a0a" onclick="webkit.messageHandlers.orbit.postMessage({cmd:'retry'})">Try again</button>
        <button style="\(button);background:#151514;color:#ece6d6" onclick="webkit.messageHandlers.orbit.postMessage({cmd:'unpair'})">Connect to a different PC</button>
        </body>
        """
        web?.loadHTMLString(html, baseURL: nil)
    }
}
