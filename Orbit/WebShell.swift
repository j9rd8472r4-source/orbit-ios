import SwiftUI
import WebKit
import Combine

// The app's screens are web pages bundled inside the app (Web/, copied from orbit-app/phone by ios/sync-web.js) and shown
// full screen here, so Orbit works anywhere, with no PC. The same pages run in the desktop's iPhone preview.
// - orbit://app/<file>  the bundled screens
// - orbit://app/net     the page's HTTP requests (YouTube Music, lyrics, news, a linked PC), made here so the browser's
//                       cross-site rules don't apply; the page's backend (Web/local.js) builds them
// - the `orbit` bridge  player commands from the page, and `save` (the library, kept in a file: Library.json)
// Audio stays native (Player.swift: background audio, lock screen): the page gets the player state through window.orbitState().
struct WebShell: UIViewRepresentable {
    let player: Player
    let backend: Backend

    func makeCoordinator() -> Bridge { Bridge(player: player) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.userContentController.add(context.coordinator, name: "orbit")
        config.userContentController.addUserScript(WKUserScript(source: "window.orbitSaved = \(Library.load());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.setURLSchemeHandler(context.coordinator.scheme, forURLScheme: "orbit")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []   // Home's muted previews start by themselves, like YouTube's
        let web = WKWebView(frame: .zero, configuration: config)
        web.isOpaque = false
        web.backgroundColor = UIColor(Color.appBg)
        web.scrollView.backgroundColor = UIColor(Color.appBg)
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the notch and home bar itself
        web.scrollView.bounces = false
        // The page never moves as a whole (each screen scrolls inside itself), so the web view's own scrolling is off from
        // the start: no sideways wobble while the first screen is still loading.
        web.scrollView.isScrollEnabled = false
        // No pinch-zoom anywhere (the page, the mini player, picture in picture, the feed previews): the web view ignores
        // the page's own "no zoom" setting, so its pinch recognizer is switched off.
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.allowsLinkPreview = false   // no long-press previews or menus (the page also blocks them on pictures)
        web.scrollView.alwaysBounceHorizontal = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.scrollView.showsVerticalScrollIndicator = false
        context.coordinator.web = web
        backend.web = web
        web.load(URLRequest(url: URL(string: "orbit://app/index.html")!))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {}

    static func dismantleUIView(_ web: WKWebView, coordinator: Bridge) {
        web.configuration.userContentController.removeScriptMessageHandler(forName: "orbit")
    }
}

// The library file: one JSON document written by the page (local.js) whenever it changes.
enum Library {
    private static var file: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("Library.json")
    }

    // The saved library as a JS literal ("null" if there is none). A damaged file is set aside, never thrown away.
    static func load() -> String {
        guard let data = try? Data(contentsOf: file) else { return "null" }
        if (try? JSONSerialization.jsonObject(with: data)) != nil, let s = String(data: data, encoding: .utf8) { return s }
        try? FileManager.default.moveItem(at: file, to: file.deletingLastPathComponent().appendingPathComponent("Library-damaged-\(Int(Date().timeIntervalSince1970)).json"))
        return "null"
    }

    private static let queue = DispatchQueue(label: "orbit.library")
    static func save(_ json: String) {
        queue.async { try? Data(json.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
}

final class Bridge: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView? { didSet {
        video.web = web
        #if SIGNAL
        Task { @MainActor in GoogleSignIn.page = web }
        #endif
    } }
    let scheme = AppScheme()
    private let player: Player
    private lazy var video = VideoPlayer(music: player)
    private var watch: AnyCancellable?
    private var sentQueue = "\u{0}"

    private(set) var embed: WKWebView?   // YouTube's embedded player (videoEmbed), when the stream was refused
    private var watchRect: CGRect = .zero
    private func closeEmbed() { embed?.removeFromSuperview(); embed = nil }
    static let embedBase = URL(string: "https://\(Bundle.main.bundleIdentifier ?? "app.signal.videos")/")!

    init(player: Player) {
        self.player = player
        super.init()
        // Player state to the page whenever it changes (position updates twice a second while playing).
        watch = player.objectWillChange
            .debounce(for: .milliseconds(60), scheduler: RunLoop.main)
            .sink { [weak self] _ in self?.pushState() }
    }

    // MARK: page -> app

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let int = { (key: String) -> Int? in (body[key] as? NSNumber)?.intValue }
        switch cmd {
        case "ready": sentQueue = "\u{0}"; pushState()
        case "save": if let data = body["data"] as? String { Library.save(data) }
        case "play": if let tracks = decode([Track].self, body["tracks"]) { video.close(); player.play(tracks, at: int("index") ?? 0) }
        case "toggle": if !player.isPlaying { video.close() }; player.toggle()   // music starting ends a video
        case "next": player.next()
        case "previous": player.previous()
        case "seek": if let s = (body["seconds"] as? NSNumber)?.doubleValue { player.seek(s) }
        case "jump": if let i = int("index") { player.jump(to: i) }
        case "remove": if let i = int("index") { player.remove(at: i) }
        case "move": if let from = int("from"), let to = int("to") { player.move(from: from, to: to) }   // dragging in the queue
        case "playNext": if let t = decode(Track.self, body["track"]) { player.playNext(t) }
        case "addToQueue": if let t = decode(Track.self, body["track"]) { player.addToQueue(t) }
        case "radio": if let t = decode(Track.self, body["track"]) { video.close(); player.startRadio(t) }
        // A video (Web/video.js): its HLS address from YouTube, and where to start (resume point).
        case "playVideo":
            guard let v = body["video"] as? [String: Any], let id = v["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil,
                  let s = body["url"] as? String, let url = URL(string: s), url.scheme == "https" else { break }
            let info = VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "", art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: int("generation"))
            video.autoplay = body["autoplay"] as? Bool ?? true
            closeEmbed()
            video.play(info, url: url, start: (body["start"] as? NSNumber)?.doubleValue ?? 0, live: body["live"] as? Bool ?? false)
        // A likely next tap's stream (Web/video.js): its stream list loads now so playing it starts sooner.
        case "videoWarm":
            if let s = body["url"] as? String, let url = URL(string: s), url.scheme == "https", url.host?.hasSuffix(".googlevideo.com") == true { video.warmUp(url) }
        // Where the video goes (Web/video.js): "watch" (top of its page), "mini" (the bar above the tabs) or "hidden",
        // with the page's rectangle for it in points.
        case "videoLayout":
            let mode = VideoPlayer.Mode(rawValue: body["mode"] as? String ?? "") ?? .hidden
            let n = { (k: String) -> CGFloat in CGFloat((body[k] as? NSNumber)?.doubleValue ?? 0) }
            let rect = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
            video.setLayout(mode, rect: rect)
            if mode == .watch, rect.width > 10 { watchRect = rect }
            if let embed { if mode == .watch, rect.width > 10 { embed.frame = rect } else { closeEmbed() } }   // left the watch page: it stops
        // YouTube's own embedded player, for a video whose stream YouTube refused on this connection (its bot check): the
        // permitted way to play it. It sits in the watch page's video box; leaving the page, or playing another, closes it.
        // YouTube's player and its rules: no picture in picture, no background audio, no Signal controls, maybe ads.
        case "videoEmbed":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil, let web else { break }
            video.close(); closeEmbed()
            let config = WKWebViewConfiguration()
            config.allowsInlineMediaPlayback = true
            config.mediaTypesRequiringUserActionForPlayback = []
            let view = WKWebView(frame: watchRect, configuration: config)
            view.isOpaque = false
            view.backgroundColor = .black
            view.scrollView.isScrollEnabled = false
            view.navigationDelegate = self
            // The usual app embed: a tiny page holding YouTube's iframe, given an https address named after the app (its
            // bundle id), so the player sees who is embedding it (it refuses to play for a page with no origin).
            let html = """
            <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}iframe{border:0;width:100%;height:100%}</style>
            <iframe src="https://www.youtube.com/embed/\(id)?playsinline=1&autoplay=1&rel=0" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>
            """
            view.loadHTMLString(html, baseURL: Bridge.embedBase)
            web.addSubview(view)
            embed = view
        case "videoClose": video.close(); closeEmbed()
        case "videoChapters":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let list = (body["chapters"] as? [[String: Any]] ?? []).prefix(100).compactMap { c -> (String, Double)? in
                guard let start = (c["start"] as? NSNumber)?.doubleValue, start >= 0 else { return nil }
                return (String((c["title"] as? String ?? "").prefix(120)), start)
            }
            video.setChapters(id, Array(list))
        // "Most replayed" (Web/video.js, from YouTube's heatmap): intensities 0...1 spread evenly over the video, and the
        // moments labelled while you scrub near them.
        case "videoHeat":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let heat = (body["heat"] as? [NSNumber] ?? []).prefix(400).map { max(0, min(1, $0.doubleValue)) }
            let marks = (body["replayed"] as? [[String: Any]] ?? []).prefix(10).compactMap { m -> VideoPlayer.Replayed? in
                let n = { (k: String) in (m[k] as? NSNumber)?.doubleValue }
                guard let from = n("from"), let to = n("to"), let at = n("at"), to > from else { return nil }
                return VideoPlayer.Replayed(from: from, to: to, at: at, label: String((m["label"] as? String ?? "Most replayed").prefix(40)))
            }
            video.setHeat(id, heat, Array(marks))
        // Scrub previews (Web/video.js, from YouTube's storyboard): the sprite sheets and how frames sit in them.
        case "videoStoryboard":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let urls = (body["urls"] as? [String] ?? []).prefix(80).compactMap { s -> URL? in
                guard s.hasPrefix("https://i.ytimg.com/") else { return nil }
                return URL(string: s)
            }
            let n = { (k: String) in (body[k] as? NSNumber)?.intValue ?? 0 }
            guard !urls.isEmpty, n("w") > 0, n("h") > 0, n("count") > 0, n("cols") > 0, n("rows") > 0 else { break }
            video.setStoryboard(id, VideoPlayer.Storyboard(urls: Array(urls), w: n("w"), h: n("h"), count: n("count"), cols: n("cols"), rows: n("rows"),
                                                           interval: (body["interval"] as? NSNumber)?.doubleValue ?? 0))
        case "videoHold": video.hold(body["on"] as? Bool ?? false)
        case "playbackTimings":
            web?.evaluateJavaScript("window.orbitPlaybackTimings && window.orbitPlaybackTimings(\(player.timingsJSON()))", completionHandler: nil)
        case "copyText": if let text = body["text"] as? String { UIPasteboard.general.string = String(text.prefix(200_000)) }
        case "haptic": UIImpactFeedbackGenerator(style: body["style"] as? String == "medium" ? .medium : .light).impactOccurred()
        // "More videos" in full screen (Web/video.js sendMoreVideos): checked here, then shown over the video.
        case "videoMore":
            let sections = (body["sections"] as? [[String: Any]] ?? []).prefix(6).map { s -> MoreVideosView.Section in
                let items = (s["videos"] as? [[String: Any]] ?? []).prefix(40).compactMap { v -> MoreVideosView.Item? in
                    guard let id = v["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { return nil }
                    let link = { (k: String) -> URL? in (v[k] as? String).flatMap { URL(string: $0) }.flatMap { $0.scheme == "https" ? $0 : nil } }
                    return MoreVideosView.Item(id: id, title: String((v["title"] as? String ?? "").prefix(300)), channel: String((v["channel"] as? String ?? "").prefix(100)),
                                               meta: String((v["meta"] as? String ?? "").prefix(100)), duration: String((v["duration"] as? String ?? "").prefix(12)), art: link("art"), avatar: link("avatar"))
                }
                return MoreVideosView.Section(title: String((s["title"] as? String ?? "").prefix(60)), items: Array(items))
            }
            video.showMore(Array(sections))
        case "videoToggle": video.toggle()
        case "videoSeek": if let s = (body["seconds"] as? NSNumber)?.doubleValue { video.remote(.seek(s)) }
        case "shuffle": player.toggleShuffle()
        case "repeat": player.cycleRepeat()
        #if SIGNAL
        case "googleSignIn": Task { @MainActor in GoogleSignIn.start() }   // Signal-only test
        // The home-screen icon (You › App icon): one of the icon sets in Signal/Assets.xcassets, or "AppIcon" for the usual one.
        case "setIcon":
            guard let name = body["name"] as? String, name.range(of: #"^[A-Za-z]{2,20}$"#, options: .regularExpression) != nil,
                  UIApplication.shared.supportsAlternateIcons else { break }
            UIApplication.shared.setAlternateIconName(name == "AppIcon" ? nil : name) { [weak self] error in
                let ok = error == nil ? "true" : "false"
                DispatchQueue.main.async { self?.web?.evaluateJavaScript("window.signalIconSet && window.signalIconSet('\(name)', \(ok))", completionHandler: nil) }
            }
        #endif
        case "open":
            if let s = body["url"] as? String, let u = URL(string: s), u.scheme == "https" { UIApplication.shared.open(u) }
        case "share":
            if let id = body["videoId"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil,
               let url = URL(string: "https://www.youtube.com/watch?v=\(id)") {
                presentOnTop(UIActivityViewController(activityItems: [url], applicationActivities: nil))
            } else if let post = body["postId"] as? String, post.range(of: #"^Ug[A-Za-z0-9_-]{10,60}$"#, options: .regularExpression) != nil,
                      let url = URL(string: "https://www.youtube.com/post/\(post)") {   // a channel post
                presentOnTop(UIActivityViewController(activityItems: [url], applicationActivities: nil))
            }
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
}

// orbit://app/... : the bundled screens, and /net (see the top of this file).
// The embed stays on the video: a tap on YouTube's title or logo doesn't replace it with youtube.com.
extension Bridge: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        // the embed's own page and YouTube's player inside it load; anything replacing the page (a tapped link) doesn't
        guard webView === embed, action.targetFrame?.isMainFrame != false else { return decisionHandler(.allow) }
        decisionHandler(action.request.url?.host == Bridge.embedBase.host ? .allow : .cancel)
    }
}

final class AppScheme: NSObject, WKURLSchemeHandler {
    private var live = Set<ObjectIdentifier>()   // tasks still waiting: answering one WebKit cancelled would crash
    private var inFlight = [ObjectIdentifier: URLSessionDataTask]()   // their network requests, cancelled when WebKit gives up
    private let session = URLSession(configuration: .default)
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png"]
    // https anywhere; plain http only to the home network or Tailscale (a linked PC).
    private static let privateHttp = try! NSRegularExpression(pattern: #"^http://(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|[\w-]+\.ts\.net)"#, options: [.caseInsensitive])

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        live.insert(ObjectIdentifier(task))
        if url.path == "/net" { return relay(task, url) }
        #if SIGNAL
        if url.path == "/signed" { return signed(task, url) }
        #endif
        let name = url.path == "/" || url.path.isEmpty ? "index.html" : String(url.path.dropFirst())
        guard name.range(of: #"^[A-Za-z0-9_-]+\.[a-z]+$"#, options: .regularExpression) != nil,
              let file = Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "Web"),
              let data = try? Data(contentsOf: file) else { return reply(task, 404, "text/plain", Data("Not found".utf8)) }
        reply(task, 200, Self.types[file.pathExtension] ?? "application/octet-stream", data)
    }

    #if SIGNAL
    private func signed(_ task: WKURLSchemeTask, _ url: URL) {
        let params = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        let kind = params.first(where: { $0.name == "kind" })?.value ?? ""
        let id = params.first(where: { $0.name == "id" })?.value ?? ""
        // extra values for the account actions, as JSON (each is checked again in GoogleSignIn)
        let fields = (params.first(where: { $0.name == "data" })?.value).flatMap { $0.data(using: .utf8) }
            .flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        Task { @MainActor in
            do {
                let data: Data
                switch kind {
                case "status":
                    let name = try await GoogleSignIn.check()
                    data = try JSONSerialization.data(withJSONObject: ["name": name])
                case "page": data = try await GoogleSignIn.page(id)
                case "subs": data = try await GoogleSignIn.subscriptions()
                case "next": data = try await GoogleSignIn.next(videoId: fields["videoId"] as? String, continuation: fields["continuation"] as? String)
                case "rate": data = try await GoogleSignIn.rate(id, fields["rating"] as? String ?? "")
                case "comment", "reply": data = try await GoogleSignIn.comment(params: fields["params"] as? String ?? "", text: fields["text"] as? String ?? "", reply: kind == "reply")
                case "commentAction": data = try await GoogleSignIn.commentAction(fields["token"] as? String ?? "")
                case "subscribe", "unsubscribe":
                    try await GoogleSignIn.changeSubscription(id, subscribe: kind == "subscribe")
                    data = Data("{}".utf8)
                case "pageMore": data = try await GoogleSignIn.pageMore(fields["continuation"] as? String ?? "")
                default: throw BackendError.message("Unknown account request.")
                }
                self.reply(task, 200, "application/json", data)
            } catch {
                let data = (try? JSONSerialization.data(withJSONObject: ["error": error.localizedDescription])) ?? Data("{}".utf8)
                self.reply(task, 401, "application/json", data)
            }
        }
    }
    #endif

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
        inFlight.removeValue(forKey: ObjectIdentifier(task))?.cancel()   // nobody is waiting: stop using the network for it
    }

    private func relay(_ task: WKURLSchemeTask, _ url: URL) {
        struct Req: Decodable { let url: String; let method: String?; let headers: [String: String]?; let body: String?; let timeout: Double? }
        guard let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "r" })?.value,
              let r = try? JSONDecoder().decode(Req.self, from: Data(raw.utf8)),
              let target = URL(string: r.url),
              r.url.lowercased().hasPrefix("https://") || Self.privateHttp.firstMatch(in: r.url, range: NSRange(r.url.startIndex..., in: r.url)) != nil
        else { return reply(task, 400, "text/plain", Data("bad request".utf8)) }
        var req = URLRequest(url: target, timeoutInterval: min(60, r.timeout ?? 20))
        req.httpMethod = r.method == "POST" ? "POST" : "GET"
        r.headers?.forEach { req.setValue($0.value, forHTTPHeaderField: $0.key) }
        if r.method == "POST" { req.httpBody = Data((r.body ?? "").utf8) }
        let key = ObjectIdentifier(task)
        let request = session.dataTask(with: req) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.inFlight.removeValue(forKey: key)
                if (error as? URLError)?.code == .cancelled { return }   // WebKit stopped it (see stop)
                if let http = response as? HTTPURLResponse, let data {
                    self.reply(task, http.statusCode, http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream", data)
                } else {
                    let timedOut = (error as? URLError)?.code == .timedOut
                    self.reply(task, 599, "text/plain", Data((timedOut ? "Timed out." : "No connection.").utf8))
                }
            }
        }
        inFlight[key] = request
        request.resume()
    }

    private func reply(_ task: WKURLSchemeTask, _ status: Int, _ type: String, _ data: Data) {
        guard live.remove(ObjectIdentifier(task)) != nil, let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Cache-Control": "no-store"]) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
}
