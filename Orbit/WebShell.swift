import SwiftUI
import WebKit
import AVKit
import Combine
import Network
import Darwin
import NaturalLanguage
#if SIDES
import SideKit
#endif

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
        #if !SIGNAL && !VIDEOS
        Diary.shared.start(); Backup.newVersion(); Install.plan()
        #endif
        config.userContentController.addUserScript(WKUserScript(source: "window.orbitSaved = \(Library.load());", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if !SIGNAL && !VIDEOS
        config.userContentController.addUserScript(WKUserScript(source: "window.orbitInstall = \(Install.json);", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if SPUTNIK
        Sputnik.shared.prepare(config, player)
        #endif
        config.userContentController.addUserScript(WKUserScript(source: Bridge.probe(), injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        // The installed version and build (You > Settings shows them, so you can tell whether the phone is up to date)
        let info = Bundle.main.infoDictionary ?? [:]
        let digits = { (key: String) in String((info[key] as? String ?? "").filter { $0.isNumber || $0 == "." }) }
        // Orbit 3.0 (audit): the page learns the engine before anything runs, so it skips stream-address speculation
        // the hidden YouTube Music player never uses (local.js prefetch / launch warm-up, app.js warm).
        config.userContentController.addUserScript(WKUserScript(source: "window.orbitEngine = '\(HiddenYTM.enabled ? "ytm" : "native")';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addUserScript(WKUserScript(source: "window.APP_INFO = { version: '\(digits("CFBundleShortVersionString"))', build: '\(digits("CFBundleVersion"))' };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #if SIDES
        config.userContentController.addUserScript(WKUserScript(source: "window.appSides = 'orbit';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        #endif
        config.setURLSchemeHandler(context.coordinator.scheme, forURLScheme: "orbit")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []   // Home's muted previews start by themselves, like YouTube's
        let web = PageView(frame: .zero, configuration: config)
        #if !SIGNAL && !VIDEOS
        // Make the actual WebKit backing surface opaque ink. A transparent
        // WKWebView can expose white native compositor tiles during animated
        // canvas/FLIP transitions despite the HTML background being black.
        let ink = UIColor(red: 13.0 / 255.0, green: 13.0 / 255.0, blue: 12.0 / 255.0, alpha: 1)   // --bg #0d0d0c (Web/term.css)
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
        web.scrollView.contentInsetAdjustmentBehavior = .never   // the page handles the notch and home bar itself
        web.scrollView.bounces = false
        // The page never moves as a whole (each screen scrolls inside itself), so the web view's own scrolling is off from
        // the start: no sideways wobble while the first screen is still loading.
        #if !SIGNAL && !VIDEOS
        // Keep WebKit's native pan recognizer available to nested page scrollers.
        // The document viewport is fixed by CSS; it has no scrollable overflow.
        web.scrollView.isScrollEnabled = true
        web.scrollView.alwaysBounceVertical = false
        web.scrollView.alwaysBounceHorizontal = false
        #else
        web.scrollView.isScrollEnabled = false
        #endif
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
        // Orbit 4.5: off until the page asks for it (the full player is open with the Monolith). A recognizer on the
        // whole window watched every finger on every page, scrolling included.
        slabPinch.isEnabled = false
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
        web.uiDelegate = context.coordinator   // Orbit Lab: lets the page ask for tilt (device motion) for the slab's light, opt-in
        web.navigationDelegate = context.coordinator   // (only to recover if iOS stops the page: see webViewWebContentProcessDidTerminate)
        context.coordinator.web = web
        backend.web = web
        #if !SIGNAL && !VIDEOS
        Backup.shared.web = web; Backup.shared.reload = { [weak c = context.coordinator] in c?.reloadPage() }
        #endif
        #if SPUTNIK
        Sputnik.shared.page(web) { [weak c = context.coordinator] in c?.reloadPage() }
        #endif
        Downloads.shared.backend = backend
        Downloads.shared.onChange = { [weak coordinator = context.coordinator] in coordinator?.sendOffline(); coordinator?.analyzeCachedVibe() }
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
        queue.sync {}   // what is being written is written first
        guard let data = try? Data(contentsOf: file) else { return "null" }
        if (try? JSONSerialization.jsonObject(with: data)) != nil, let s = String(data: data, encoding: .utf8) { return s }
        try? FileManager.default.moveItem(at: file, to: file.deletingLastPathComponent().appendingPathComponent("Library-damaged-\(Int(Date().timeIntervalSince1970)).json"))
        return "null"
    }

    private static let queue = DispatchQueue(label: "orbit.library")
    static var frozen = false   // main thread: while a backup or another design takes over, the page that is leaving can't write
    static func save(_ json: String) {
        guard !frozen else { return }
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
    private func sendNet() { if !netKind.isEmpty { web?.evaluateJavaScript("window.orbitNet && window.orbitNet({ kind: '\(netKind)' })", completionHandler: nil) } }
    static let embedBase = URL(string: "https://\(Bundle.main.bundleIdentifier ?? "app.signal.videos")/")!

    // TARS (Tars.swift): carries out the broadcast the page planned, and tells the page when he talks.
    private let tars = Tars()

    init(player: Player) {
        self.player = player
        super.init()
        tars.player = player
        #if !SIGNAL && !VIDEOS
        scheme.songLoading = { [weak player] in player.map { $0.isLoading || ($0.isPlaying && $0.position < 5) } ?? false }   // the sound first
        #endif
        player.onSongAudible = { [weak self] track in self?.tars.songStarted(track) }
        tars.onState = { [weak self] state in
            guard let self, let data = try? JSONSerialization.data(withJSONObject: state),
                  let json = String(data: data, encoding: .utf8) else { return }
            self.web?.evaluateJavaScript("window.orbitTars && window.orbitTars(\(json))", completionHandler: nil)
        }
        player.onVibeReading = { [weak self] reading in
            guard let self, let data = try? JSONSerialization.data(withJSONObject: reading),
                  let json = String(data: data, encoding: .utf8) else { return }
            self.web?.evaluateJavaScript("window.orbitVibe && window.orbitVibe(\(json))", completionHandler: nil)
        }
        #if targetEnvironment(simulator) && !SIGNAL && !VIDEOS
        PhoneTest.start(player)
        #endif
        // Player state to the page whenever it changes (position updates twice a second while playing).
        watch = player.objectWillChange
            // the first change goes out at once and the rest at most every 60 ms. Before 6.5 every change started the wait again, and
            // RunLoop.main stands still while a finger scrolls, so a tap could be answered late
            .receive(on: DispatchQueue.main)
            .throttle(for: .milliseconds(Int(Engine.value(.pushEvery))), scheduler: DispatchQueue.main, latest: true)
            .sink { [weak self] _ in self?.pushState() }
        path.pathUpdateHandler = { [weak self] p in
            guard p.status == .satisfied else { return }   // a moment offline isn't a new network
            let kind = p.usesInterfaceType(.wifi) ? "wifi" : p.usesInterfaceType(.cellular) ? "cell" : "other"
            DispatchQueue.main.async { guard let self, kind != self.netKind else { return }; self.netKind = kind; self.sendNet() }
        }
        path.start(queue: .global(qos: .utility))
        // The PC link in the background (BackgroundSync.swift): leaving the app writes the library and syncs in iOS's
        // grace period; coming back shows the page what happened while it was away.
        NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { _ in
            // Orbit 6.2: 7 s later, after the sound has settled and the next songs are ready (6 s of quiet costs nothing)
            var id = UIBackgroundTaskIdentifier.invalid
            let end = { if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
            id = UIApplication.shared.beginBackgroundTask(withName: "Orbit sync soon") { end() }
            DispatchQueue.main.asyncAfter(deadline: .now() + 7) {
                Task { @MainActor in if UIApplication.shared.applicationState == .background { BackgroundSync.enteringBackground() }; end() }
            }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.willEnterForegroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.sendSyncLog()
        }
        // Orbit 5.1: leaving the app, the page gets one last chance to line up what plays next (MARS picks more songs)
        player.onBackground = { [weak self] in
            self?.web?.evaluateJavaScript("window.orbitWillBackground && window.orbitWillBackground()", completionHandler: nil)
        }
    }
    // The background sync attempts (BackgroundSync.log) for Library › Your PC: window.orbitSyncLog([...]).
    func sendSyncLog() { web?.evaluateJavaScript("window.orbitSyncLog && window.orbitSyncLog(\(BackgroundSync.logJSON))", completionHandler: nil) }

    // MARK: page -> app

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        if message.name == "signalEmbed" { return embedSaid(message.body) }
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let int = { (key: String) -> Int? in (body[key] as? NSNumber)?.intValue }
        #if !SIGNAL && !VIDEOS
        if ["play", "next", "previous", "jump", "toggle"].contains(cmd) { ArtistLoop.shared.giveWay() }
        #endif
        switch cmd {
        case "ready": Library.frozen = false; sentQueue = "\u{0}"; pushState(); sendNet(); sendOffline(); sendSyncLog(); tars.push()
        #if !SIGNAL && !VIDEOS
        #if SIDES
        case "side": SideHub.shared.open(from: body)   // the icons row on Home (Web/sides.js)
        #endif
        case "lyricsLandscape":
            if !video.active { OrbitAppDelegate.allowLandscape(body["on"] as? Bool ?? false) }
        case "lyricsLanguage":
            guard let id = body["id"] as? String, let text = body["text"] as? String else { return }
            let sample = String(text.prefix(6000))
            DispatchQueue.global(qos: .utility).async { [weak self] in
                let recognizer = NLLanguageRecognizer()
                recognizer.processString(sample)
                let lang = recognizer.dominantLanguage?.rawValue ?? ""
                guard let data = try? JSONSerialization.data(withJSONObject: ["id": id, "language": lang]),
                      let json = String(data: data, encoding: .utf8) else { return }
                DispatchQueue.main.async {
                    self?.web?.evaluateJavaScript("window.orbitLyricsLanguage && window.orbitLyricsLanguage(\(json))", completionHandler: nil)
                }
            }
        // probe.js: what the page saw, for the log
        case "diary":
            for l in (body["lines"] as? [[String]] ?? []).prefix(60) where l.count == 2 { Diary.note(String(l[0].prefix(12)), l[1]) }
        case "alive":
            Diary.note("page", "open and answering, \(body["text"] as? String ?? "")")
            #if SPUTNIK
            Sputnik.shared.alive()
            #endif
        case "copyAll":
            Task { @MainActor [weak self] in guard let self else { return }; let said = await Diary.shared.share(self.player, self.web); self.say(said) }
        case "backup": Task { @MainActor [weak self] in self?.say(await Backup.shared.save()) }
        case "bringBackup": Task { @MainActor in Backup.shared.pick() }
        case "remind":
            Install.remind(body["on"] as? Bool ?? false) { [weak self] on in
                self?.web?.evaluateJavaScript("window.orbitInstall = \(Install.json); window.orbitReminding && window.orbitReminding(\(on))", completionHandler: nil)
            }
        case "shown":
            LaunchSplash.shared.pageShown()   // the first screen is drawn: the launch screen can go
            // then the hidden player's shell gets ready, silently, once the launch hand-off is over (a Play tap before
            // that does the same work itself; prepare is idempotent)
            // Orbit 5.1: 2.5 s, not 1.2 s: making the hidden page right as Home appeared froze the first taps and scrolls
            DispatchQueue.main.asyncAfter(deadline: .now() + Engine.value(.prepareDelay)) { [weak self] in self?.player.prepareEngine() }
        #endif
        // Songs to keep on the phone (Downloads.swift; the page's local.js decides which).
        case "offline":
            Downloads.shared.update(want: decode([Track].self, body["want"]) ?? [], front: body["front"] as? Bool ?? false, kept: body["kept"] as? [String],
                                    autoMB: (body["autoMB"] as? NSNumber)?.doubleValue, parallel: int("parallel"))
        // Settings › Downloads: files off the phone; the songs stay in the library.
        case "offlineRemove": Downloads.shared.remove(body["ids"] as? [String] ?? [], all: body["all"] as? Bool ?? false)
        case "soundLog":
            #if !SIGNAL && !VIDEOS
            let artistLog = ["Artist pictures:"] + ArtistLoop.shared.log
            #else
            let artistLog = [String]()
            #endif
            UIPasteboard.general.string = ([player.soundLog.isEmpty ? "Nothing interrupted the sound." : player.soundLog.joined(separator: "\n"), player.lockState] + player.lockLog + artistLog).joined(separator: "\n")
        case "save": if let data = body["data"] as? String { Library.save(data) }
        case "play": if let tracks = decode([Track].self, body["tracks"]) { tars.queueReplaced(); video.close(); player.play(tracks, at: int("index") ?? 0) }
        // TARS: a broadcast starts (its songs play from the first), its lines are reworded, it ends, a one-off line, quiet.
        case "tarsStart":
            if let tracks = decode([Track].self, body["tracks"]), !tracks.isEmpty {
                tars.start(ids: tracks.map(\.id), lines: body["lines"] as? [String: String] ?? [:], signoff: body["signoff"] as? String)
                video.close(); player.play(tracks, at: 0)
            }
        case "tarsState": tars.push()
        case "tarsAppend":
            if let tracks = decode([Track].self, body["tracks"]), !tracks.isEmpty, tars.onAir {
                tars.append(ids: tracks.map(\.id), lines: body["lines"] as? [String: String] ?? [:])
                tracks.forEach { player.addToQueue($0) }
            }
        case "tarsUpdate": tars.update(lines: body["lines"] as? [String: String] ?? [:], signoff: body["signoff"] as? String)
        case "tarsEnd": tars.end(say: body["say"] as? String)
        case "tarsSay": if let text = body["text"] as? String { tars.say(text) }
        case "tarsHush": tars.stopSpeaking()
        case "tarsEar": tars.setListening(body["on"] as? Bool ?? false)
        case "toggle": if !player.isPlaying { video.close() }; player.toggle()   // music starting ends a video
        case "next": player.next()
        case "previous": player.previous()
        case "seek": if let s = (body["seconds"] as? NSNumber)?.doubleValue { player.seek(s) }
        case "jump": if let i = int("index") { player.jump(to: i) }
        case "remove": if let i = int("index") { player.remove(at: i) }
        case "move": if let from = int("from"), let to = int("to") { player.move(from: from, to: to) }   // dragging in the queue
        case "playNext": if let t = decode(Track.self, body["track"]) { player.playNext(t) }
        case "addToQueue": if let t = decode(Track.self, body["track"]) { player.addToQueue(t) }
        case "radio": if let t = decode(Track.self, body["track"]) { tars.queueReplaced(); video.close(); player.startRadio(t) }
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
            let player, timer;
            const where = state => post({ state, position: player.getCurrentTime(), duration: player.getDuration() });
            function onYouTubeIframeAPIReady() {
              player = new YT.Player('p', { videoId: '\(id)', playerVars: { playsinline: 1, rel: 0, autoplay: 1, start: \(start), origin: location.origin },
                events: {
                  onReady: () => post({ state: 'ready' }),
                  onStateChange: e => { clearInterval(timer); if (e.data === 1) timer = setInterval(() => where('progress'), 5000); if (e.data === 0 || e.data === 2) where(states[e.data]); else if (states[e.data]) post({ state: states[e.data] }); },
                  onError: e => post({ state: 'error', code: e.data }),
                  onAutoplayBlocked: () => post({ state: 'blocked' }),
                } });
            }
            </script><script src="https://www.youtube.com/iframe_api"></script>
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
        case "pinchOn": (web as? PageView)?.slabPinch?.isEnabled = body["on"] as? Bool ?? false
        case "playbackTimings":
            web?.evaluateJavaScript("window.orbitPlaybackTimings && window.orbitPlaybackTimings(\(player.timingsJSON()))", completionHandler: nil)
        case "copyText": if let text = body["text"] as? String { UIPasteboard.general.string = String(text.prefix(200_000)) }
        // A playlist cover from the photo library, framed in iOS's own square crop (move and scale), like the system apps.
        case "pickCover": if let id = int("id") { pickCover(id) }
        // Orbit 2.1: the page's haptics (app.js buzz): taps, selection ticks and success/warning.
        case "haptic" where Engine.on(.haptics):
            switch body["style"] as? String {
            case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
            case "soft": UIImpactFeedbackGenerator(style: .soft).impactOccurred(intensity: 0.7)
            case "rigid": UIImpactFeedbackGenerator(style: .rigid).impactOccurred()
            case "selection": UISelectionFeedbackGenerator().selectionChanged()
            case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
            case "warning": UINotificationFeedbackGenerator().notificationOccurred(.warning)
            default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
            }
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
        // Orbit Lab: the sleep timer (minutes, or the end of this song; neither cancels) and Lock Screen lyrics
        case "sleep": player.setSleep(minutes: (body["minutes"] as? NSNumber)?.doubleValue, endOfSong: body["endOfSong"] as? Bool ?? false)
        case "lockLyrics":
            let raw = body["lines"] as? [[String: Any]] ?? []
            let lines: [(t: Double, text: String)] = raw.prefix(500).compactMap { d in
                guard let t = (d["t"] as? NSNumber)?.doubleValue, t.isFinite, t >= 0 else { return nil }
                return (t: t, text: String((d["text"] as? String ?? "").prefix(140)))
            }
            if body["ahead"] as? Bool == true { player.knowLockLyrics(lines, for: body["id"] as? String ?? "") }   // a song still to come
            else { player.setLockLyrics(lines, for: body["id"] as? String ?? "", style: String((body["style"] as? String ?? "print").prefix(20))) }
        // Orbit Lab: Stats › Make a poster: the page draws a PNG; the share sheet saves or sends it
        case "sharePoster":
            if let s = body["png"] as? String, s.count < 12_000_000, let comma = s.firstIndex(of: ","),
               let data = Data(base64Encoded: String(s[s.index(after: comma)...])), let image = UIImage(data: data) {
                presentOnTop(UIActivityViewController(activityItems: [image], applicationActivities: nil))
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
        // Orbit 3.0: Now playing's AirPlay button: the system's own route picker (speakers, AirPlay, Bluetooth)
        case "airplay":
            let picker = AVRoutePickerView(frame: CGRect(x: -40, y: -40, width: 1, height: 1))
            web?.addSubview(picker)
            (picker.subviews.first { $0 is UIButton } as? UIButton)?.sendActions(for: .touchUpInside)
            DispatchQueue.main.asyncAfter(deadline: .now() + 2) { picker.removeFromSuperview() }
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
        // A song's length can be corrected while it plays (Player.learnLength): that sends the queue again too.
        let ids = player.queue.map { "\($0.id):\(Int((($0.duration ?? 0).isFinite ? $0.duration ?? 0 : 0).rounded()))" }.joined(separator: ",")
        let state = State(queue: ids == sentQueue ? nil : player.queue,
                          index: player.index ?? -1,
                          playing: player.isPlaying,
                          loading: player.isLoading,
                          position: player.livePosition.isFinite ? player.livePosition : 0,   // read now, not the last sample
                          duration: player.duration.isFinite ? player.duration : 0,
                          shuffle: player.shuffle,
                          repeat: player.repeatMode == .one ? "one" : player.repeatMode == .all ? "all" : "off",
                          error: player.error ?? "")
        guard let data = try? JSONEncoder().encode(state), let json = String(data: data, encoding: .utf8) else { return }
        sentQueue = ids
        #if SIDES
        SideHub.shared.song = player.current.map { SideHub.Song(title: $0.title, artist: $0.artistLine, art: Player.artURL($0) ?? "", playing: player.isPlaying,
                                                                     at: player.position, length: player.duration.isFinite ? player.duration : 0) }
        #endif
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
        // Orbit 4.3: no longer silent. Each termination is logged (time, the app's memory footprint) to
        // Caches/webkit-terminations.log, and the reloaded page is told (window.orbitRecovered), so it puts you back
        // on the pages you had open and says why it reloaded.
        Bridge.terminations += 1
        let mb = Bridge.footprintMB()
        #if !SIGNAL && !VIDEOS
        Diary.note("page", "stopped by iOS, number \(Bridge.terminations), \(mb) MB in use")
        #endif
        #if SPUTNIK
        if Sputnik.shared.pageDied() { return }   // another design is opening instead
        #endif
        let line = "\(ISO8601DateFormatter().string(from: Date())) web content process terminated (#\(Bridge.terminations) this run), app footprint \(mb) MB\n"
        if let dir = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first {
            let f = dir.appendingPathComponent("webkit-terminations.log")
            if let h = try? FileHandle(forWritingTo: f) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() }
            else { try? Data(line.utf8).write(to: f) }
        }
        reloadPage(recovered: "{ count: \(Bridge.terminations), footprintMB: \(mb) }")
    }
}

extension Bridge {
    // Loads the page again with the library as it is on disk now: after iOS stopped it, a backup, or another design.
    func reloadPage(recovered: String? = nil) {
        guard let web else { return }
        let scripts = web.configuration.userContentController
        var fresh = ["window.orbitSaved = \(Library.load());"]
        if let recovered { fresh.append("window.orbitRecovered = \(recovered);") }
        #if SPUTNIK
        fresh.append(Sputnik.shared.hello)
        #endif
        let own = ["window.orbitSaved", "window.orbitRecovered", "window.SPUTNIK"]
        let others = scripts.userScripts.filter { s in !own.contains { s.source.hasPrefix($0) } }
        scripts.removeAllUserScripts()
        for s in fresh { scripts.addUserScript(WKUserScript(source: s, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        others.forEach { scripts.addUserScript($0) }
        web.load(URLRequest(url: URL(string: "orbit://app/index.html")!))
    }
    #if !SIGNAL && !VIDEOS
    // The page's side of the log (Probe/probe.js). Sputnik may have got a newer one online.
    static func probe() -> String {
        #if SPUTNIK
        if let s = Sputnik.shared.tool("probe.js") { return s }
        #endif
        return Bundle.main.url(forResource: "probe", withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    }
    func say(_ text: String) {
        guard let d = try? JSONSerialization.data(withJSONObject: [text]), let j = String(data: d, encoding: .utf8) else { return }
        web?.evaluateJavaScript("typeof toast === 'function' && toast(\(j)[0])", completionHandler: nil)
    }
    #endif
    static var terminations = 0
    nonisolated static func footprintMB() -> Int {
        var info = task_vm_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<task_vm_info_data_t>.size / MemoryLayout<natural_t>.size)
        let kr = withUnsafeMutablePointer(to: &info) { $0.withMemoryRebound(to: integer_t.self, capacity: Int(count)) { task_info(mach_task_self_, task_flavor_t(TASK_VM_INFO), $0, &count) } }
        return kr == KERN_SUCCESS ? Int(info.phys_footprint / 1_048_576) : -1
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
    private var live = Set<ObjectIdentifier>()   // tasks still waiting: answering one WebKit cancelled would crash
    private var inFlight = [ObjectIdentifier: URLSessionDataTask]()   // their network requests, cancelled when WebKit gives up
    private let session = URLSession(configuration: .default)
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "woff2": "font/woff2", "ttf": "font/ttf", "jpg": "image/jpeg", "webp": "image/webp", "gif": "image/gif", "mp4": "video/mp4", "m4a": "audio/mp4", "mp3": "audio/mpeg", "wav": "audio/wav"]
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
        if url.path == "/artist" { return artist(task, url) }
        if url.path == "/ear" { return ear(task, url) }
        if url.path == "/band" { return band(task, url) }
        #endif
        let name = url.path == "/" || url.path.isEmpty ? "index.html" : String(url.path.dropFirst())
        #if SPUTNIK
        guard name.range(of: #"^[A-Za-z0-9_-]+\.[a-z0-9]+$"#, options: .regularExpression) != nil, let data = Sputnik.shared.serve(name)
        else { return reply(task, 404, "text/plain", Data("Not found".utf8)) }
        return reply(task, 200, Self.types[(name as NSString).pathExtension] ?? "application/octet-stream", data)
        #else
        guard name.range(of: #"^[A-Za-z0-9_-]+\.[a-z0-9]+$"#, options: .regularExpression) != nil,
              let file = Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "Web"),
              let data = try? Data(contentsOf: file) else { return reply(task, 404, "text/plain", Data("Not found".utf8)) }
        reply(task, 200, Self.types[file.pathExtension] ?? "application/octet-stream", data)
        #endif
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

    #if !SIGNAL && !VIDEOS
    // The readings of a song that is on the phone (SongEar.swift), for the pictures that move with the music.
    private func ear(_ task: WKURLSchemeTask, _ url: URL) {
        let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value ?? ""
        guard Engine.on(.songReading), let file = Downloads.shared.file(for: id) else { return reply(task, 404, "text/plain", Data("none".utf8)) }
        Task { @MainActor in
            if let d = await SongEar.answer(file: file) { self.reply(task, 200, "application/octet-stream", d) }
            else { self.reply(task, 404, "text/plain", Data("none".utf8)) }
        }
    }
    // Which instruments play and whether somebody sings or raps, every second and a half (SongEar.swift)
    private func band(_ task: WKURLSchemeTask, _ url: URL) {
        let id = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value ?? ""
        guard Engine.on(.songReading), Engine.on(.bandReading), let file = Downloads.shared.file(for: id), ProcessInfo.processInfo.thermalState.rawValue < ProcessInfo.ThermalState.serious.rawValue
        else { return reply(task, 404, "text/plain", Data("none".utf8)) }
        Task { @MainActor in
            if let d = await SongEar.band(file: file) { self.reply(task, 200, "application/json", d) }
            else { self.reply(task, 404, "text/plain", Data("none".utf8)) }
        }
    }
    // The looping picture on top of an artist page (ArtistLoop.swift); 404 when there is none (yet)
    private func artist(_ task: WKURLSchemeTask, _ url: URL) {
        guard Engine.on(.artistPictures) else { return reply(task, 404, "text/plain", Data("none".utf8)) }
        var q = [String: String]()
        for item in URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? [] { q[item.name] = String((item.value ?? "").prefix(4000)) }
        Task { @MainActor in
            let got = await ArtistLoop.shared.answer(kind: q["kind"] ?? "", id: q["id"] ?? "", name: q["name"] ?? "", art: q["art"] ?? "",
                                                      more: (q["more"] ?? "").split(separator: "\n").map(String.init), pose: Int(q["pose"] ?? "") ?? 0) { [weak self] in self?.songLoading?() ?? false }
            if let got { self.reply(task, 200, "application/octet-stream", got) } else { self.reply(task, 404, "text/plain", Data("none".utf8)) }
        }
    }
    #endif
    var songLoading: (@MainActor () -> Bool)?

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

// Orbit Lab: "Tilt light" (opt-in, Lab settings) reads the phone's tilt in the page; WebKit asks the app first. Only the
// app's own page is granted (never YouTube's embedded player).
extension Bridge: WKUIDelegate {
    func webView(_ webView: WKWebView, requestDeviceOrientationAndMotionPermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo, decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        decisionHandler(webView === web && origin.protocol == "orbit" ? .grant : .deny)
    }
}
