import SwiftUI
import WebKit
import Combine
import Network
import UserNotifications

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
        #if !SIGNAL && !VIDEOS
        // The page's touch events are not reliable for two fingers in
        // WKWebView when scrolling and zoom are disabled. Use UIKit to detect
        // a real native pinch and forward its scale to the slab controller.
        config.userContentController.addUserScript(WKUserScript(
            source: "window.orbitHasNativePinch = true;",
            injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        config.userContentController.addUserScript(WKUserScript(source: "window.orbitSaved = \(Library.load());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // The installed version and build (You > Settings shows them, so you can tell whether the phone is up to date)
        let info = Bundle.main.infoDictionary ?? [:]
        let digits = { (key: String) in String((info[key] as? String ?? "").filter { $0.isNumber || $0 == "." }) }
        // 2.29: also iOS and the phone model, for Settings › Diagnostics
        var sys = utsname(); uname(&sys)
        let model = withUnsafeBytes(of: &sys.machine) { raw in String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self) }.filter { $0.isLetter || $0.isNumber || $0 == "," }
        let os = UIDevice.current.systemVersion.filter { $0.isNumber || $0 == "." }
        config.userContentController.addUserScript(WKUserScript(source: "window.APP_INFO = { version: '\(digits("CFBundleShortVersionString"))', build: '\(digits("CFBundleVersion"))', os: '\(os)', device: '\(model)' };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.setURLSchemeHandler(context.coordinator.scheme, forURLScheme: "orbit")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []   // Home's muted previews start by themselves, like YouTube's
        let web = PageView(frame: .zero, configuration: config)
        #if !SIGNAL && !VIDEOS
        // Make the actual WebKit backing surface opaque ink. A transparent
        // WKWebView can expose white native compositor tiles during animated
        // canvas/FLIP transitions despite the HTML background being black.
        let ink = UIColor(red: 7.0 / 255.0, green: 7.0 / 255.0, blue: 7.0 / 255.0, alpha: 1)
        web.isOpaque = true
        web.backgroundColor = ink
        web.scrollView.backgroundColor = ink
        web.layer.backgroundColor = ink.cgColor
        web.scrollView.layer.backgroundColor = ink.cgColor
        #else
        web.isOpaque = false
        web.backgroundColor = UIColor(Color.appBg)
        web.scrollView.backgroundColor = UIColor(Color.appBg)
        #endif
        #if SIGNAL
        SignalAppearance.follow(web)
        #endif
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the notch and home bar itself
        web.scrollView.bounces = false
        // The page never moves as a whole (each screen scrolls inside itself), so the web view's own scrolling is off from
        // the start: no sideways wobble while the first screen is still loading.
        web.scrollView.isScrollEnabled = false
        // No pinch-zoom anywhere (the page, the mini player, picture in picture, the feed previews): the web view ignores
        // the page's own "no zoom" setting, so its pinch recognizer is switched off.
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        #if !SIGNAL && !VIDEOS
        let slabPinch = UIPinchGestureRecognizer(target: context.coordinator,
                                                 action: #selector(Bridge.handleSlabPinch(_:)))
        slabPinch.cancelsTouchesInView = false
        slabPinch.delaysTouchesBegan = false
        slabPinch.delaysTouchesEnded = false   // on the window it sees every touch: never hold back a tap's end
        slabPinch.delegate = context.coordinator
        // On the window, not the web view: WebKit defers (and then fails) gesture recognizers on the web view and its
        // subviews whenever the page handles the touch itself, which the slab's own touch code always does. That is
        // why the pinch was recognised in tests but never on the phone. PageView moves it to its window.
        web.slabPinch = slabPinch
        #endif
        web.allowsLinkPreview = false   // no long-press previews or menus (the page also blocks them on pictures)
        web.scrollView.alwaysBounceHorizontal = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.scrollView.showsVerticalScrollIndicator = false
        web.hideKeyboardBar()
        web.navigationDelegate = context.coordinator   // (only to recover if iOS stops the page: see webViewWebContentProcessDidTerminate)
        context.coordinator.web = web
        backend.web = web
        Downloads.shared.backend = backend
        Downloads.shared.onChange = { [weak coordinator = context.coordinator] in coordinator?.sendOffline(); coordinator?.analyzeCachedVibe() }
        #if SIGNAL
        VideoDownloads.shared.onChange = { [weak coordinator = context.coordinator] state in coordinator?.sendVideoOffline(state) }
        #endif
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
        if var root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            #if SIGNAL
            if let extra = try? Data(contentsOf: volatileFile),
               let state = (try? JSONSerialization.jsonObject(with: extra)) as? [String: Any] {
                for key in volatileKeys { if let value = state[key] { root[key] = value } }
            }
            #endif
            if let json = try? JSONSerialization.data(withJSONObject: root), let s = String(data: json, encoding: .utf8) { return s }
        }
        try? FileManager.default.moveItem(at: file, to: file.deletingLastPathComponent().appendingPathComponent("Library-damaged-\(Int(Date().timeIntervalSince1970)).json"))
        return "null"
    }

    private static let queue = DispatchQueue(label: "orbit.library")
    private static let volatileKeys = ["cache", "vLog", "vStats", "vBuilds", "vSession", "vRequestTimes", "vPageCounts"]
    private static var volatileFile: URL { file.deletingLastPathComponent().appendingPathComponent("Signal-session.json") }
    static func saveVolatile(_ json: String) {
        queue.async { try? Data(json.utf8).write(to: volatileFile, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
    static func save(_ json: String) {
        queue.async { try? Data(json.utf8).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
}

final class Bridge: NSObject, WKScriptMessageHandler {
    private var recoveryCover: UIView?
    weak var web: WKWebView? { didSet {
        video.web = web
        #if SIGNAL
        Task { @MainActor in GoogleSignIn.page = web }
        #endif
    } }
    let scheme = AppScheme()
    private let player: Player
    func analyzeCachedVibe() { player.analyzeCurrentIfCached() }
    // UIKit pinch recognizer works even when WKWebView's page zoom recognizer
    // is intentionally disabled. JS guards whether the gesture began on art.
    @objc func handleSlabPinch(_ recognizer: UIPinchGestureRecognizer) {
        guard let web else { return }
        let phase: String
        switch recognizer.state {
        case .began: phase = "begin"
        case .changed: phase = "move"
        case .ended: phase = "end"
        case .cancelled, .failed: phase = "cancel"
        default: return
        }
        let point = recognizer.location(in: web)
        // All numeric values originate in UIKit, not from a web string.
        let scale = recognizer.scale.isFinite ? min(4.0, max(0.1, recognizer.scale)) : 1.0
        // Velocity (scale per second) lets a quick flick change the slab even when the fingers barely moved.
        let velocity = recognizer.velocity.isFinite ? min(40.0, max(-40.0, recognizer.velocity)) : 0
        let js = "window.orbitNativePinch && window.orbitNativePinch('\(phase)',\(scale),\(point.x),\(point.y),\(velocity))"
        web.evaluateJavaScript(js, completionHandler: nil)
    }
    private lazy var video = VideoPlayer(music: player)
    private var watch: AnyCancellable?
    private var sentQueue = "\u{0}"
    fileprivate var coverFor: Int?   // the playlist whose cover is being picked (pickCover)

    private(set) var embed: WKWebView?   // YouTube's embedded player (videoEmbed)
    private var embedVideo: (id: String, generation: Int?) = ("", nil)
    private var watchRect: CGRect = .zero
    private func closeEmbed() {
        embed?.configuration.userContentController.removeScriptMessageHandler(forName: "signalEmbed")
        embed?.removeFromSuperview(); embed = nil
    }
    // The kind of network (wifi | cell | other) for the page: a refusal of Signal's player is remembered per network
    // (Web/local.js), and a change of network means YouTube can be asked again.
    private let path = NWPathMonitor()
    private var netKind = ""
    // Which songs are on the phone, and how much space they take: window.orbitOffline({ ids, bytes }).
    func sendOffline() {
        let d = Downloads.shared
        guard let data = try? JSONSerialization.data(withJSONObject: ["ids": d.ids, "bytes": d.bytes] as [String: Any]),
              let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.orbitOffline && window.orbitOffline(\(json))", completionHandler: nil)
    }
    // 3.22: Signal's downloaded videos: window.signalOffline({ ids, active, progress, bytes, failed?, error? })
    func sendVideoOffline(_ state: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: state), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.signalOffline && window.signalOffline(\(json))", completionHandler: nil)
    }
    // 3.10: split = Wi-Fi and mobile data both up, so stream lookups go over mobile data (CellRoute.swift)
    private func sendNet() {
        guard !netKind.isEmpty else { return }
        let lookup = CellRoute.shared.useCell ? "cell" : netKind
        web?.evaluateJavaScript("window.orbitNet && window.orbitNet({ kind: '\(netKind)', split: \(CellRoute.shared.split), lookup: '\(lookup)' })", completionHandler: nil)
    }
    private func probeVideoRouteWhenIdle() {
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, !self.video.active, UIApplication.shared.applicationState == .active else { return }
            CellRoute.shared.probeWhileIdle()
        }
    }
    static let embedBase = URL(string: "https://\(Bundle.main.bundleIdentifier ?? "app.signal.videos")/")!

    init(player: Player) {
        self.player = player
        super.init()
        player.onVibeReading = { [weak self] reading in
            guard let self, let data = try? JSONSerialization.data(withJSONObject: reading),
                  let json = String(data: data, encoding: .utf8) else { return }
            self.web?.evaluateJavaScript("window.orbitVibe && window.orbitVibe(\(json))", completionHandler: nil)
        }
        // Player state to the page whenever it changes (position updates twice a second while playing).
        watch = player.objectWillChange
            .debounce(for: .milliseconds(60), scheduler: RunLoop.main)
            .sink { [weak self] _ in self?.pushState() }
        path.pathUpdateHandler = { [weak self] p in
            guard p.status == .satisfied else { return }   // a moment offline isn't a new network
            let kind = p.usesInterfaceType(.wifi) ? "wifi" : p.usesInterfaceType(.cellular) ? "cell" : "other"
            DispatchQueue.main.async { guard let self, kind != self.netKind else { return }; self.netKind = kind; self.scheme.networkKind = kind; self.sendNet() }
        }
        path.start(queue: .global(qos: .utility))
        #if SIGNAL
        CellRoute.shared.onChange = { [weak self] in self?.sendNet(); self?.probeVideoRouteWhenIdle() }
        CellRoute.shared.start()
        DispatchQueue.main.async { [weak self] in self?.video.warmPlayerEffects() }
        #endif
        // The PC link in the background (BackgroundSync.swift): leaving the app writes the library and syncs in iOS's
        // grace period; coming back shows the page what happened while it was away.
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            Task { @MainActor in BackgroundSync.enteringBackground() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.sendSyncLog()
        }
    }
    // The background sync attempts (BackgroundSync.log) for Library › Your PC: window.orbitSyncLog([...]).
    func sendSyncLog() { web?.evaluateJavaScript("window.orbitSyncLog && window.orbitSyncLog(\(BackgroundSync.logJSON))", completionHandler: nil) }

    // MARK: page -> app

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "signalEmbed" { return embedSaid(message.body) }
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let int = { (key: String) -> Int? in (body[key] as? NSNumber)?.intValue }
        switch cmd {
        case "ready": sentQueue = "\u{0}"; pushState(); sendNet(); sendOffline(); sendSyncLog()
        #if !SIGNAL && !VIDEOS
        case "shown": LaunchSplash.shared.pageShown()   // the first screen is drawn: the launch screen can go
        #endif
        // Songs to keep on the phone (Downloads.swift; the page's local.js decides which).
        case "offline":
            Downloads.shared.update(want: decode([Track].self, body["want"]) ?? [], kept: body["kept"] as? [String],
                                    autoMB: (body["autoMB"] as? NSNumber)?.doubleValue, parallel: int("parallel"))
        case "save": if let data = body["data"] as? String { Library.save(data) }
        #if SIGNAL
        case "saveVolatile": if let data = body["data"] as? String { Library.saveVolatile(data) }
        // 3.22: videos downloaded for playlists (VideoDownloads.swift; the page's playlists.js decides which)
        case "videoDownload":
            guard let id = body["id"] as? String, let s = body["url"] as? String, let url = URL(string: s) else { break }
            VideoDownloads.shared.start(id: id, url: url, title: body["title"] as? String ?? "", cellular: body["cellular"] as? Bool ?? false)
        case "videoDownloadsKeep":
            if let ids = body["ids"] as? [String] { VideoDownloads.shared.keep(Set(ids)) }
        case "videoDownloadsState": sendVideoOffline(VideoDownloads.shared.state())
        #endif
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
        case "videoPreparing":
            guard let v = body["video"] as? [String: Any], let id = v["id"] as? String,
                  id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let info = VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "",
                                       art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: int("generation"))
            closeEmbed()
            video.prepareLookup(info)
        case "videoHomeDrawn":
            video.warmPlayerEffects()
            probeVideoRouteWhenIdle()
            if let cover = recoveryCover {
                recoveryCover = nil
                UIView.animate(withDuration: 0.2, animations: { cover.alpha = 0 }, completion: { _ in cover.removeFromSuperview() })
            }
        case "playVideo":
            guard let v = body["video"] as? [String: Any], let id = v["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil,
                  let s = body["url"] as? String, let url = URL(string: s), url.scheme == "https" else { break }
            let info = VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "", art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: int("generation"))
            video.autoplay = body["autoplay"] as? Bool ?? true
            closeEmbed()
            video.play(info, url: url, start: (body["start"] as? NSNumber)?.doubleValue ?? 0, live: body["live"] as? Bool ?? false)
        // 2.25: a video that can't play (Web/video.js showUnplayable): Signal's player takes it anyway, saying why
        case "videoUnavailable":
            guard let v = body["video"] as? [String: Any], let id = v["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let info = VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "", art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: int("generation"))
            closeEmbed()
            video.showUnavailable(info, message: String((body["message"] as? String ?? "This video can't play.").prefix(200)))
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
        // YouTube's own embedded player in the watch page's video box (Web/video.js openEmbed): when you chose it (You >
        // Player), or YouTube refused Signal's player on this network. YouTube's player and its rules: its controls, ads and
        // links stay as they are, nothing covers it, and leaving the watch page or playing another video stops it (no
        // hidden player). Its official IFrame API reports ready / playing / ended / errors back to the page.
        case "videoEmbed":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil, let web else { break }
            video.close(); closeEmbed()
            let start = max(0, int("start") ?? 0)
            embedVideo = (id, int("generation"))
            let config = WKWebViewConfiguration()
            config.allowsInlineMediaPlayback = true
            config.mediaTypesRequiringUserActionForPlayback = []
            config.userContentController.add(self, name: "signalEmbed")
            let view = WKWebView(frame: watchRect, configuration: config)
            view.tag = PageView.floatTag   // stays above the page (PageView)
            view.isOpaque = false
            view.backgroundColor = .black
            view.scrollView.isScrollEnabled = false
            view.navigationDelegate = self
            // The usual app embed: a tiny page given an https address named after the app (its bundle id), so the player
            // knows who is embedding it (error 153 otherwise). Progress goes back every 5 s for resume points.
            let html = """
            <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>html,body{margin:0;height:100%;background:#000}#p{width:100%;height:100%}</style>
            <div id="p"></div><script>
            const post = m => window.webkit.messageHandlers.signalEmbed.postMessage(m);
            const states = { '-1': 'unstarted', 0: 'ended', 1: 'playing', 2: 'paused', 3: 'buffering', 5: 'cued' };
            let player, timer, stage = 'script';
            // 2.28: how far it got, said in the box and to the page if YouTube's player hasn't answered in 10 s (it used to
            // stay black and silent: 0 starts in 7 days on Nozza's phone)
            setTimeout(() => { if (stage === 'ready') return; document.body.insertAdjacentHTML('beforeend', `<p style="position:absolute;left:12px;right:12px;bottom:8px;margin:0;color:#aaa;font:13px -apple-system">YouTube's player didn't load (${stage}).</p>`); post({ state: 'error', code: stage === 'script' ? -2 : stage === 'api' ? -3 : -4 }); }, 10000);
            const where = state => post({ state, position: player.getCurrentTime(), duration: player.getDuration() });
            // Signal 2.20: sponsor segments (SponsorBlock, sent by the app once known): each is skipped once, the page says so
            let segments = [];
            window.signalSegments = list => { segments = list.map(s => ({ ...s, done: false })); };
            window.signalSeek = t => { if (player && player.seekTo) player.seekTo(t, true); };
            setInterval(() => {
              if (!player || !player.getCurrentTime || player.getPlayerState() !== 1) return;
              const t = player.getCurrentTime(), s = segments.find(s => !s.done && t >= s.from && t < s.to - 0.5);
              if (!s) return;
              s.done = true; player.seekTo(s.to, true);
              post({ state: 'skipped', from: s.from, to: s.to, category: s.category });
            }, 500);
            function onYouTubeIframeAPIReady() {
              stage = 'player';
              player = new YT.Player('p', { videoId: '\(id)', playerVars: { playsinline: 1, rel: 0, autoplay: 1, start: \(start), origin: location.origin },
                events: {
                  onReady: () => { stage = 'ready'; post({ state: 'ready' }); },
                  onStateChange: e => { clearInterval(timer); if (e.data === 1) timer = setInterval(() => where('progress'), 5000); if (e.data === 0 || e.data === 2) where(states[e.data]); else if (states[e.data]) post({ state: states[e.data] }); },
                  onError: e => { stage = 'ready'; post({ state: 'error', code: e.data }); },
                  onAutoplayBlocked: () => post({ state: 'blocked' }),
                } });
            }
            </script><script src="https://www.youtube.com/iframe_api" onload="if (stage === 'script') stage = 'api'" onerror="post({ state: 'error', code: -2 })"></script>
            """
            view.loadHTMLString(html, baseURL: Bridge.embedBase)
            web.addSubview(view)
            embed = view
        case "videoClose": video.close(); closeEmbed()
        case "videoUpNext":
            guard let id = body["id"] as? String, let art = body["art"] as? String, art.hasPrefix("https://i.ytimg.com/") || art.hasPrefix("https://i9.ytimg.com/") else { break }
            video.setUpNextArt(id, URL(string: art))
        case "videoAutoplay": video.autoplay = body["on"] as? Bool ?? true   // the page's More › Autoplay (2.21)
        #if SIGNAL
        // 3.0: the player's animation choices (Settings › Look › Customisation; Web/motion.js SFX.set)
        case "playerFx":
            if let p = body["prefs"] as? [String: Any] {
                var m: [String: String] = [:]
                for (k, v) in p { if let v = v as? String, k.count <= 6, v.count <= 12 { m[k] = v } }
                PlayerFXPrefs.chosen = m
            }
        #endif
        // 2.41: the next video for autoplay while the page sleeps (screen off, another app): its stream, looked up by the page
        case "videoNextUp":
            guard let forId = body["forId"] as? String, let v = body["video"] as? [String: Any], let id = v["id"] as? String,
                  id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil,
                  let s = body["url"] as? String, let url = URL(string: s), url.scheme == "https" else { break }
            let info = VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "", art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: int("generation"))
            video.setNextUp(forId: forId, info: info, url: url, start: (body["start"] as? NSNumber)?.doubleValue ?? 0, live: body["live"] as? Bool ?? false)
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
        case "videoCaptions":   // 2.38: the video's caption tracks (YouTube's timedtext addresses only)
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let tracks = (body["tracks"] as? [[String: Any]] ?? []).prefix(40).compactMap { t -> VideoPlayer.CaptionTrack? in
                guard let s = t["url"] as? String, s.hasPrefix("https://www.youtube.com/api/timedtext?"), let url = URL(string: s) else { return nil }
                return VideoPlayer.CaptionTrack(url: url, lang: t["lang"] as? String ?? "", name: t["name"] as? String ?? "Captions",
                                                asr: t["asr"] as? Bool ?? false, translatable: t["translatable"] as? Bool ?? false)
            }
            let langs = (body["langs"] as? [[String: Any]] ?? []).prefix(200).compactMap { l -> VideoPlayer.CaptionLang? in
                guard let code = l["code"] as? String, code.range(of: #"^[A-Za-z-]{2,12}$"#, options: .regularExpression) != nil,
                      let name = l["name"] as? String, !name.isEmpty else { return nil }
                return VideoPlayer.CaptionLang(code: code, name: name)
            }
            video.setCaptions(id, Array(tracks), Array(langs))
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
        // 2.29/2.31: a local notification (Signal: "Wi-Fi works again", once a check on Wi-Fi has confirmed it). iOS asks for permission
        // the first time. Nothing leaves the phone.
        case "notifyAt":
            guard let id = body["id"] as? String, id.range(of: #"^[a-z.]{1,40}$"#, options: .regularExpression) != nil,
                  let at = (body["at"] as? NSNumber)?.doubleValue else { break }
            let title = String((body["title"] as? String ?? "").prefix(80)), text = String((body["body"] as? String ?? "").prefix(240))
            let center = UNUserNotificationCenter.current()
            center.requestAuthorization(options: [.alert, .sound]) { granted, _ in
                guard granted else { return }
                let content = UNMutableNotificationContent()
                content.title = title; content.body = text; content.sound = .default
                let wait = max(1, at / 1000 - Date().timeIntervalSince1970)
                center.removePendingNotificationRequests(withIdentifiers: [id])
                center.add(UNNotificationRequest(identifier: id, content: content, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
            }
        case "notifyCancel":
            if let id = body["id"] as? String { UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [id]) }
        // A playlist cover from the photo library, framed in iOS's own square crop (move and scale), like the system apps.
        case "pickCover": if let id = int("id") { pickCover(id) }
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
        case "videoSeek":
            guard let s = (body["seconds"] as? NSNumber)?.doubleValue, s.isFinite, s >= 0 else { break }
            if let embed, body["embed"] as? Bool == true { embed.evaluateJavaScript("window.signalSeek && signalSeek(\(s))", completionHandler: nil) }
            else { video.remote(.seek(s)) }
        // Sponsor segments for a video (Signal 2.20; Web/local.js vSegments, from SponsorBlock): Signal's player skips them
        // itself (also in picture in picture, with the page asleep); YouTube's player gets them in its own page.
        case "videoSegments":
            guard let id = body["id"] as? String, id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { break }
            let list = (body["segments"] as? [[String: Any]] ?? []).prefix(40).compactMap { m -> VideoPlayer.Segment? in
                let n = { (k: String) in (m[k] as? NSNumber)?.doubleValue }
                guard let from = n("from"), let to = n("to"), from.isFinite, to.isFinite, from >= 0, to - from >= 1 else { return nil }
                let c = m["category"] as? String ?? "sponsor"
                return VideoPlayer.Segment(from: from, to: to, category: c.range(of: #"^[a-z_]{1,20}$"#, options: .regularExpression) != nil ? c : "sponsor")
            }
            video.setSegments(id, Array(list))
            let rows: [[String: Any]] = list.map { ["from": $0.from, "to": $0.to, "category": $0.category] }
            if let embed, embedVideo.id == id, let data = try? JSONSerialization.data(withJSONObject: rows), let json = String(data: data, encoding: .utf8) {
                embed.evaluateJavaScript("window.signalSegments && signalSegments(\(json))", completionHandler: nil)
            }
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
// YouTube's links in its player (title, logo, channel, "Watch on YouTube") work, as YouTube's rules require: they open in
// the YouTube app (or Safari), and the little player stays on the video.
extension Bridge: WKNavigationDelegate {
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard webView === embed else { return decisionHandler(.allow) }
        let url = action.request.url
        // the wrapper page, and YouTube's player inside its frame
        if action.targetFrame?.isMainFrame == false || url?.host == Bridge.embedBase.host || url?.scheme == "about" { return decisionHandler(.allow) }
        decisionHandler(.cancel)
        if let url, ["https", "http"].contains(url.scheme ?? ""), action.navigationType == .linkActivated || action.targetFrame == nil {
            UIApplication.shared.open(url)
        }
    }

    // YouTube's player page couldn't load (no network, a blocked request): the page hears it as an error, not a black box.
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if webView === embed { embedSaid(["state": "error", "code": -1]) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if webView === embed { embedSaid(["state": "error", "code": -1]) }
    }

    // iOS stopped the page's process (usually memory). YouTube's player: just close it. The app's page: load it again in
    // place, with the library as it is on disk now (the copy put in at launch is old: reloading with it would bring back
    // old data and then save over the newer file).
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        if webView === embed { closeEmbed(); return }
        #if SIGNAL
        recoveryCover?.removeFromSuperview()
        let cover = UIView(frame: webView.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = UIColor(Color.appBg)
        let status = UILabel(frame: cover.bounds)
        status.text = "Restoring Home…"
        status.textColor = .label
        status.textAlignment = .center
        status.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.addSubview(status)
        webView.addSubview(cover)
        recoveryCover = cover
        DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self, weak cover] in
            if let cover, self?.recoveryCover === cover { cover.removeFromSuperview(); self?.recoveryCover = nil }
        }
        #endif
        let scripts = webView.configuration.userContentController
        let others = scripts.userScripts.filter { !$0.source.hasPrefix("window.orbitSaved") && !$0.source.hasPrefix("window.signalReloaded") }
        scripts.removeAllUserScripts()
        scripts.addUserScript(WKUserScript(source: "window.orbitSaved = \(Library.load());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        // Signal 2.22: a page put back after iOS stopped it isn't a launch: no launch animation (it showed after a Home
        // refresh that used a lot of memory)
        scripts.addUserScript(WKUserScript(source: "window.signalReloaded = true;", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        others.forEach { scripts.addUserScript($0) }
        webView.reload()
    }
}

extension Bridge {
    // The embed's IFrame API events, to the page (Web/video.js embedEvent): window.orbitVideo({ event: 'embed', ... })
    fileprivate func embedSaid(_ body: Any) {
        guard let m = body as? [String: Any], let state = m["state"] as? String, state.range(of: #"^[a-z]{1,12}$"#, options: .regularExpression) != nil else { return }
        var e: [String: Any] = ["event": "embed", "id": embedVideo.id, "state": state]
        if let g = embedVideo.generation { e["generation"] = g }
        if let c = (m["code"] as? NSNumber)?.intValue { e["code"] = c }
        if let p = (m["position"] as? NSNumber)?.doubleValue, p.isFinite { e["position"] = p }
        if let d = (m["duration"] as? NSNumber)?.doubleValue, d.isFinite { e["duration"] = d }
        if state == "skipped" {
            if let f = (m["from"] as? NSNumber)?.doubleValue, f.isFinite { e["from"] = f }
            if let t = (m["to"] as? NSNumber)?.doubleValue, t.isFinite { e["to"] = t }
            if let c = m["category"] as? String, c.range(of: #"^[a-z_]{1,20}$"#, options: .regularExpression) != nil { e["category"] = c }
        }
        guard let data = try? JSONSerialization.data(withJSONObject: e), let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.orbitVideo && window.orbitVideo(\(json))", completionHandler: nil)
    }
}

// The app's page. The native views laid over it (the video player, YouTube's player; tagged floatTag) always stay on top:
// after an animated resize (turning the phone) WebKit puts its own page view back on top of everything, which buried a
// playing video under the page's black video box (the "black box after full screen", 2.4-2.13). Re-raised whenever WebKit
// adds or lays out a view, not on a timer.
final class PageView: WKWebView {
    static let floatTag = 0x5167_6e61
    private func raiseFloats() { for v in subviews where v.tag == Self.floatTag { bringSubviewToFront(v) } }
    override func didAddSubview(_ subview: UIView) {
        super.didAddSubview(subview)
        if subview.tag != Self.floatTag { raiseFloats() }
    }
    override func layoutSubviews() {
        super.layoutSubviews()
        raiseFloats()
    }
    // Orbit's slab pinch lives on the window (see makeUIView): moved there whenever the page joins a window.
    var slabPinch: UIPinchGestureRecognizer?
    override func didMoveToWindow() {
        super.didMoveToWindow()
        guard let pinch = slabPinch, let window, pinch.view !== window else { return }
        pinch.view?.removeGestureRecognizer(pinch)
        window.addGestureRecognizer(pinch)
    }
}

// Typing in the app shows iOS's own keyboard as an app does: without the web page's floating "previous / next / done"
// bar above it (and, on iPad, without the shortcut bar). Language switching is the keyboard's own and stays.
// How: the web view's content view gets a subclass whose inputAccessoryView is nil (no private API names are called).
extension WKWebView {
    func hideKeyboardBar() {
        guard let content = scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }),
              let base = object_getClass(content) else { return }
        let name = "\(NSStringFromClass(base))_SignalNoBar"
        var cls: AnyClass? = NSClassFromString(name)
        if cls == nil, let made = objc_allocateClassPair(base, name, 0) {
            let none: @convention(block) (AnyObject) -> AnyObject? = { _ in nil }
            class_addMethod(made, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(none), "@@:")
            objc_registerClassPair(made)
            cls = made
        }
        if let cls { object_setClass(content, cls) }
        content.inputAssistantItem.leadingBarButtonGroups = []
        content.inputAssistantItem.trailingBarButtonGroups = []
    }
}

final class AppScheme: NSObject, WKURLSchemeHandler {
    var networkKind = ""
    private var live = Set<ObjectIdentifier>()   // tasks still waiting: answering one WebKit cancelled would crash
    private var inFlight = [ObjectIdentifier: URLSessionDataTask]()   // their network requests, cancelled when WebKit gives up
    private let session = URLSession(configuration: .default)
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "ttf": "font/ttf", "txt": "text/plain"]
    // https anywhere; plain http only to the home network or Tailscale (a linked PC).
    private static let privateHttp = try! NSRegularExpression(pattern: #"^http://(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.|[\w-]+\.ts\.net)"#, options: [.caseInsensitive])

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        live.insert(ObjectIdentifier(task))
        if url.path == "/net" { return relay(task, url) }
        #if SIGNAL
        if url.path == "/signed" { return signed(task, url) }
        #endif
        #if !SIGNAL && !VIDEOS
        if url.path == "/spotify" { return spotify(task, url) }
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
                case "chatPage": data = try await GoogleSignIn.liveChat(fields["continuation"] as? String ?? "")
                case "chatSend": data = try await GoogleSignIn.sendLiveChat(params: fields["params"] as? String ?? "", text: fields["text"] as? String ?? "")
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

    #if !SIGNAL && !VIDEOS
    // Import from Spotify (Spotify.swift): the page asks, the app signs in and reads; tokens never reach the page.
    private func spotify(_ task: WKURLSchemeTask, _ url: URL) {
        var params = [String: String]()
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] { params[item.name] = String((item.value ?? "").prefix(200)) }
        let kind = params["kind"] ?? ""
        Task { @MainActor in
            do {
                let answer = try await Spotify.handle(kind, params)
                self.reply(task, 200, "application/json", try JSONSerialization.data(withJSONObject: answer))
            } catch {
                let data = (try? JSONSerialization.data(withJSONObject: ["error": error.localizedDescription])) ?? Data("{}".utf8)
                self.reply(task, 400, "application/json", data)
            }
        }
    }
    #endif

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
        inFlight.removeValue(forKey: ObjectIdentifier(task))?.cancel()   // nobody is waiting: stop using the network for it
    }

    private func relay(_ task: WKURLSchemeTask, _ url: URL) {
        struct Req: Decodable { let url: String; let method: String?; let headers: [String: String]?; let body: String?; let timeout: Double?; let route: String? }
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
        // 3.10: the stream lookup goes over mobile data when Wi-Fi and mobile data are both up (CellRoute.swift). Mobile data
        // that can't answer within 4 s ("not strong enough") falls back to the normal route. The answer says which was used
        // (X-Signal-Route), so a refusal is remembered for the connection that was actually refused.
        if r.route == "lookup", CellRoute.shared.useCell {
            Task { @MainActor in
                do {
                    let limit = CellRoute.requestTimeout
                    let res = try await CellHTTP.fetch(req, timeout: min(limit, r.timeout ?? limit))
                    CellRoute.shared.noteCellSuccess()
                    guard self.live.contains(key) else { return }
                    self.reply(task, res.status, res.header("content-type") ?? "application/octet-stream", res.body, retryAfter: res.header("retry-after"), route: "cell")
                } catch {
                    CellRoute.shared.noteCellFailure()
                    guard self.live.contains(key) else { return }
                    self.normal(task, req, key)
                }
            }
            return
        }
        normal(task, req, key)
    }

    private func normal(_ task: WKURLSchemeTask, _ req: URLRequest, _ key: ObjectIdentifier) {
        let route = networkKind
        let request = session.dataTask(with: req) { [weak self] data, response, error in
            DispatchQueue.main.async {
                guard let self else { return }
                self.inFlight.removeValue(forKey: key)
                if (error as? URLError)?.code == .cancelled { return }   // WebKit stopped it (see stop)
                if let http = response as? HTTPURLResponse, let data {
                    self.reply(task, http.statusCode, http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream", data, retryAfter: http.value(forHTTPHeaderField: "Retry-After"), route: route.isEmpty ? nil : route, estimatedRoute: true)
                } else {
                    let timedOut = (error as? URLError)?.code == .timedOut
                    self.reply(task, 599, "text/plain", Data((timedOut ? "Timed out." : "No connection.").utf8))
                }
            }
        }
        inFlight[key] = request
        request.resume()
    }

    private func reply(_ task: WKURLSchemeTask, _ status: Int, _ type: String, _ data: Data, retryAfter: String? = nil, route: String? = nil, estimatedRoute: Bool = false) {
        var headers = ["Content-Type": type, "Cache-Control": "no-store"]
        headers["Retry-After"] = retryAfter
        headers["X-Signal-Route"] = route
        if estimatedRoute { headers["X-Signal-Route-Estimated"] = "1" }
        guard live.remove(ObjectIdentifier(task)) != nil, let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
}

// Playlist covers: the system photo picker with its square crop ("Choose Photo": move and scale, Cancel / Choose), then
// a 600 px JPEG square for the page (Web/app.js orbitCoverPicked). Nothing is kept here; the page stores the picture.
extension Bridge: UIImagePickerControllerDelegate, UINavigationControllerDelegate {
    func pickCover(_ id: Int) {
        guard UIImagePickerController.isSourceTypeAvailable(.photoLibrary), let top = Self.topController() else { return }
        let picker = UIImagePickerController()
        picker.sourceType = .photoLibrary
        picker.allowsEditing = true
        picker.delegate = self
        coverFor = id
        top.present(picker, animated: true)
    }

    func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
        picker.dismiss(animated: true)
        defer { coverFor = nil }
        guard let id = coverFor, let image = (info[.editedImage] ?? info[.originalImage]) as? UIImage else { return }
        // the crop is square already; fill a 600 px square in case it isn't quite
        let side: CGFloat = 600
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        let scale = max(side / max(image.size.width, 1), side / max(image.size.height, 1))
        let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
        let square = UIGraphicsImageRenderer(size: CGSize(width: side, height: side), format: format).image { _ in
            image.draw(in: CGRect(x: (side - size.width) / 2, y: (side - size.height) / 2, width: size.width, height: size.height))
        }
        guard let jpeg = square.jpegData(compressionQuality: 0.85) else { return }
        web?.evaluateJavaScript("window.orbitCoverPicked && window.orbitCoverPicked({ id: \(id), data: 'data:image/jpeg;base64,\(jpeg.base64EncodedString())' })", completionHandler: nil)
    }

    func imagePickerControllerDidCancel(_ picker: UIImagePickerController) {
        picker.dismiss(animated: true)
        coverFor = nil
    }

    // The screen on top (the web view's controller, or whatever it is presenting).
    static func topController() -> UIViewController? {
        var top = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.rootViewController
        while let next = top?.presentedViewController { top = next }
        return top
    }
}

#if !SIGNAL && !VIDEOS
extension Bridge: UIGestureRecognizerDelegate {
    // Our pinch observes rather than cancels web touches, preserving the
    // one-finger flip, drag, audio controls and other app gestures.
    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }
}
#endif

#if SIGNAL
// Signal 2.33: light or dark follows the phone (2.32 forced the window light, and the app's Info.plist forced dark, so it
// never followed). The web view takes the phone's setting like any view; only the status bar is set here: its text stays
// dark over Signal's yellow top bar in both modes. SwiftUI has no setting for that, so the window's root controller (the
// SwiftUI host) answers .darkContent from its own class.
enum SignalAppearance {
    // 2.34 Dark Aerospace is Signal's only theme: a fixed #080808 behind the page, and light status-bar text over the dark
    // #13101E header (the clock, signal, Wi-Fi and battery stay iOS's own). The phone's light/dark setting no longer matters.
    private static var done = false
    static func follow(_ web: WKWebView) {
        let bg = UIColor(red: 8.0 / 255, green: 8.0 / 255, blue: 8.0 / 255, alpha: 1)
        web.backgroundColor = bg
        web.scrollView.backgroundColor = bg
        web.overrideUserInterfaceStyle = .dark
        let apply: () -> Void = { [weak web] in
            guard let web, let root = web.window?.rootViewController else { return }
            web.window?.overrideUserInterfaceStyle = .dark
            if !done {
                done = true
                let sel = #selector(getter: UIViewController.preferredStatusBarStyle)
                let block: @convention(block) (AnyObject) -> Int = { _ in UIStatusBarStyle.lightContent.rawValue }
                if let m = class_getInstanceMethod(UIViewController.self, sel) {
                    class_replaceMethod(type(of: root), sel, imp_implementationWithBlock(block), method_getTypeEncoding(m))
                }
            }
            root.setNeedsStatusBarAppearanceUpdate()
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { apply() }
        for name in [UIApplication.didBecomeActiveNotification, UIApplication.willEnterForegroundNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { _ in apply() }
        }
    }
}
#endif
