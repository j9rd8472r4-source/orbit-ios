import AVFoundation
import SafariServices
import UIKit
import WebKit

// Splashdown: Reddit in its own layout and the icon's colours, as one side of the app. The screens are web pages
// (SplashdownWeb/, shown from splash://app/); this file holds their web view and answers what they ask through the
// `splash` bridge. Reddit itself is asked in RedditPipe.swift. Nothing here is made until the side is first opened.
@MainActor
public final class SplashdownSide {
    public static let shared = SplashdownSide()
    /// A video starts with sound: the shell silences the other sides.
    public var soundStarted: (() -> Void)?
    /// One of the side icons at the top left of Home was tapped: "orbit" or "signal", and the icon's middle in `view`.
    public var openSide: ((String, CGPoint) -> Void)?
    /// Not used by the pages any more (the tray under the old icon); goes when the shell drops it.
    public var openSwitch: ((CGRect) -> Void)?
    /// A video goes full screen sideways (true) or comes back (false).
    public var landscape: ((Bool) -> Void)?
    /// A YouTube link was tapped (video id, start second). Answer true when another side plays it; otherwise YouTube opens.
    public var openYouTube: ((String, Int) -> Bool)?
    /// The song's strip in the bottom bar, as in Signal: play or pause it, and open its player in Orbit.
    public var toggleSong: (() -> Void)?
    public var showSong: (() -> Void)?
    public private(set) lazy var view: UIView = page.web
    private lazy var page = SplashPage(side: self)
    private var made = false
    fileprivate var current: [String: Any]?
    private init() {}

    public func shown(_ on: Bool) { made = made || on; if made { page.shown(on) } }
    public func stopSound() { if made { page.run("window.splash && splash.stopSound()") } }
    /// Orbit's song for that strip; nil takes it away. `art` is a web address or a data: picture; `at` and `length` are seconds, 0 when unknown.
    public func song(title: String, artist: String, art: String, playing: Bool, at: Double = 0, length: Double = 0) {
        current = ["title": title, "artist": artist, "art": art, "playing": playing, "at": at.isFinite ? at : 0, "length": length.isFinite ? length : 0]
        if made { page.sendSong() }
    }
    public func noSong() { current = nil; if made { page.sendSong() } }
    public func setBottomInset(_ points: Double) { page.run("window.splash && splash.inset(\(points))") }
}

@MainActor
final class SplashPage: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    let web: WKWebView
    private weak var side: SplashdownSide?
    private let reddit = RedditPipe.shared
    private var on = true

    init(side: SplashdownSide) {
        self.side = side
        let config = WKWebViewConfiguration()
        config.websiteDataStore = RedditPipe.store
        config.setURLSchemeHandler(SplashFiles(), forURLScheme: "splash")
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        web = WKWebView(frame: UIScreen.main.bounds, configuration: config)
        super.init()
        config.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "splash")
        addSaved(to: config.userContentController)
        let ink = UIColor(red: 20 / 255, green: 14 / 255, blue: 8 / 255, alpha: 1)   // --bg in splash.css
        web.customUserAgent = RedditPipe.agent   // Redgifs ties a video's address to whoever asked for it, so all of Splashdown says the same
        web.isOpaque = true
        web.backgroundColor = ink
        web.scrollView.backgroundColor = ink
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.scrollView.showsVerticalScrollIndicator = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.allowsLinkPreview = false
        web.navigationDelegate = self
        web.scrollView.delegate = self
        web.load(URLRequest(url: URL(string: "splash://app/index.html")!))
    }

    func run(_ js: String) { web.evaluateJavaScript(js, completionHandler: nil) }
    func sendSong() {
        guard let song = side?.current, let data = try? JSONSerialization.data(withJSONObject: song) else { return run("window.splash && splash.song(null)") }
        run("window.splash && splash.song(\(String(decoding: data, as: UTF8.self)))")
    }
    func shown(_ on: Bool) { self.on = on; web.scrollView.scrollsToTop = on; run("window.splash && splash.shown(\(on))") }

    // Typing shows iOS's own keyboard, without the web page's "previous / next / done" bar on top (as in Orbit's PageView)
    private func hideKeyboardBar() {
        guard let content = web.scrollView.subviews.first(where: { String(describing: type(of: $0)).hasPrefix("WKContent") }), let base = object_getClass(content) else { return }
        let name = "\(NSStringFromClass(base))_SplashNoBar"
        guard !NSStringFromClass(base).hasSuffix("_SplashNoBar") else { return }
        var cls: AnyClass? = NSClassFromString(name)
        if cls == nil, let made = objc_allocateClassPair(base, name, 0) {
            let none: @convention(block) (AnyObject) -> AnyObject? = { _ in nil }
            class_addMethod(made, #selector(getter: UIResponder.inputAccessoryView), imp_implementationWithBlock(none), "@@:")
            objc_registerClassPair(made)
            cls = made
        }
        if let cls { object_setClass(content, cls) }
    }

    private func addSaved(to scripts: WKUserContentController) {
        scripts.removeAllUserScripts()
        let info = Bundle.main.infoDictionary ?? [:]
        let version = ((info["CFBundleShortVersionString"] as? String) ?? "").filter { $0.isNumber || $0 == "." }
        scripts.addUserScript(WKUserScript(source: "window.splashSaved = \(SplashStore.load()); window.splashInfo = { version: '\(version)' };", injectionTime: .atDocumentStart, forMainFrameOnly: true))
    }

    // The page only ever shows its own files; everything else opens elsewhere.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(action.request.url?.scheme == "splash" ? .allow : .cancel)
    }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { if !on { shown(false) }; sendSong(); hideKeyboardBar() }
    // iOS took the page's memory back: start it again with what is saved now
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        addSaved(to: webView.configuration.userContentController)
        webView.load(URLRequest(url: URL(string: "splash://app/index.html")!))
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard message.frameInfo.isMainFrame, message.frameInfo.request.url?.scheme == "splash", let m = message.body as? [String: Any], let kind = m["kind"] as? String else { return replyHandler(nil, nil) }
        let text = { (key: String) in m[key] as? String ?? "" }
        let flag = { (key: String) in m[key] as? Bool ?? false }
        let number = { (key: String) in (m[key] as? NSNumber)?.doubleValue ?? 0 }
        let link = { (key: String) -> URL? in URL(string: text(key)).flatMap { ["https", "http"].contains($0.scheme?.lowercased() ?? "") ? $0 : nil } }
        switch kind {
        case "ask":
            Task { replyHandler(await self.reddit.ask(method: text("method"), path: text("path"), form: text("form"), want: text("want")), nil) }
            return
        case "net":
            Task { replyHandler(await self.reddit.outside(text("url"), headers: m["headers"] as? [String: String] ?? [:]), nil) }
            return
        case "follow":
            Task { replyHandler(await self.reddit.follow(text("path")), nil) }
            return
        case "check":
            Task { replyHandler(["text": await self.reddit.check()], nil) }
            return
        case "signedIn":
            Task { replyHandler(["ok": await self.reddit.signedIn()], nil) }
            return
        case "signIn":
            RedditBrowser.signIn { replyHandler(["ok": $0], nil) }
            return
        case "signOut":
            Task { await self.reddit.signOut(); replyHandler(["ok": true], nil) }
            return
        case "download":
            Task {
                let files = await SplashDownload.fetch(reddit: text("reddit"), files: m["files"] as? [String] ?? [], name: text("name"))
                if !files.isEmpty { self.share(files) }
                replyHandler(["ok": !files.isEmpty], nil)
            }
            return
        case "gate":   // Reddit's own question (18+, quarantined): answered on its page, then the list is asked for again
            guard let url = link("url") else { break }
            RedditBrowser.show(url, title: text("title")) { replyHandler(["ok": true], nil) }
            return
        case "page": if let url = link("url") { RedditBrowser.show(url, title: text("title")) }
        case "open": if let url = link("url") { Self.top()?.present(SFSafariViewController(url: url), animated: true) }
        case "youtube":
            let id = text("id"), at = Int(number("at"))
            guard id.range(of: #"^[\w-]{11}$"#, options: .regularExpression) != nil else { break }
            if side?.openYouTube?(id, at) != true, let url = URL(string: "https://www.youtube.com/watch?v=\(id)&t=\(at)s") { UIApplication.shared.open(url) }
        case "share": if let url = link("url") { share([url]) }
        case "copy": UIPasteboard.general.string = String(text("text").prefix(200_000))
        case "save": SplashStore.save(text("data"))
        case "sound":
            guard flag("on") else { break }
            side?.soundStarted?()
            try? AVAudioSession.sharedInstance().setCategory(.playback)
            try? AVAudioSession.sharedInstance().setActive(true)
        case "songToggle": side?.toggleSong?()
        case "songOpen": side?.showSong?()
        case "side": if ["orbit", "signal"].contains(text("to")) { side?.openSide?(text("to"), CGPoint(x: number("x"), y: number("y"))) }
        case "landscape":
            side?.landscape?(flag("on"))
            if flag("on") { web.window?.windowScene?.requestGeometryUpdate(.iOS(interfaceOrientations: .landscape)) }
        case "haptic":
            switch text("style") {
            case "rigid": Self.rigid.impactOccurred(); Self.rigid.prepare()
            case "selection": Self.tick.selectionChanged(); Self.tick.prepare()
            case "success": Self.notice.notificationOccurred(.success)
            case "warning": Self.notice.notificationOccurred(.warning)
            default: Self.light.impactOccurred(); Self.light.prepare()
            }
        default: break
        }
        replyHandler(nil, nil)
    }

    // Kept, so the phone's motor is awake when the finger lands
    private static let light = UIImpactFeedbackGenerator(style: .light), rigid = UIImpactFeedbackGenerator(style: .rigid)
    private static let tick = UISelectionFeedbackGenerator(), notice = UINotificationFeedbackGenerator()

    private func share(_ items: [Any]) {
        let sheet = UIActivityViewController(activityItems: items, applicationActivities: nil)
        Self.top()?.present(sheet, animated: true)
    }

    static func top() -> UIViewController? {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first { $0.activationState == .foregroundActive } ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        var top = scene?.keyWindow?.rootViewController
        while let next = top?.presentedViewController, !next.isBeingDismissed { top = next }
        return top
    }
}

// A tap on the clock goes to the top of the list
extension SplashPage: UIScrollViewDelegate {
    func scrollViewShouldScrollToTop(_ scrollView: UIScrollView) -> Bool { run("window.splash && splash.top()"); return false }
    // The page itself never scrolls, only the lists in it. iOS pushes it up for the keyboard; the page makes its own room.
    func scrollViewDidScroll(_ scrollView: UIScrollView) { if scrollView.contentOffset != .zero { scrollView.contentOffset = .zero } }
}

// What the page keeps on the phone (settings, history, drafts): one JSON file. A damaged one is set aside, not thrown away.
enum SplashStore {
    private static var file: URL {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Splashdown")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir.appendingPathComponent("Splashdown.json")
    }
    static func load() -> String {
        guard let data = try? Data(contentsOf: file) else { return "null" }
        guard (try? JSONSerialization.jsonObject(with: data)) is [String: Any], let text = String(data: data, encoding: .utf8) else {
            let aside = file.deletingPathExtension().appendingPathExtension("damaged.json")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: file, to: aside)
            return "null"
        }
        return text
    }
    static func save(_ json: String) {
        let data = Data(json.utf8)
        guard (try? JSONSerialization.jsonObject(with: data)) is [String: Any] else { return }
        try? data.write(to: file, options: .atomic)
    }
}

// splash://app/<file>: the bundled pages, nothing else
final class SplashFiles: NSObject, WKURLSchemeHandler {
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "png": "image/png", "ttf": "font/ttf", "woff2": "font/woff2"]
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        let name = url.lastPathComponent
        var status = 404, data = Data("Not found".utf8), type = "text/plain"
        if name.range(of: #"^[A-Za-z0-9_-]+\.[a-z0-9]+$"#, options: .regularExpression) != nil,
           let file = Bundle.main.url(forResource: name, withExtension: nil, subdirectory: "SplashdownWeb"), let found = try? Data(contentsOf: file) {
            status = 200; data = found; type = Self.types[file.pathExtension] ?? "application/octet-stream"
        }
        guard let answer = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type, "Cache-Control": "no-store"]) else { return }
        task.didReceive(answer)
        task.didReceive(data)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
}

// Files for the share sheet (Save to Photos, Files, a chat). Reddit keeps a video's picture and sound in two files, so
// they are put together here, without converting anything.
enum SplashDownload {
    static func fetch(reddit: String, files: [String], name: String) async -> [URL] {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("splashdown", isDirectory: true)
        try? FileManager.default.removeItem(at: dir)   // the last ones were shared already
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let name = "splashdown-" + name.filter { $0.isLetter || $0.isNumber }
        if !reddit.isEmpty { return await video(reddit, dir, name).map { [$0] } ?? [] }
        var out = [URL]()
        for (i, file) in files.prefix(40).enumerated() { if let url = await get(file, dir.appendingPathComponent(files.count > 1 ? "\(name)-\(i + 1)" : name)) { out.append(url) } }
        return out
    }

    private static func get(_ address: String, _ to: URL) async -> URL? {
        guard let url = URL(string: address), url.scheme == "https" else { return nil }
        var request = URLRequest(url: url, timeoutInterval: 60)
        request.setValue(RedditPipe.agent, forHTTPHeaderField: "User-Agent")
        guard let (temp, response) = try? await URLSession.shared.download(for: request), (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        let kinds = ["image/jpeg": "jpg", "image/png": "png", "image/gif": "gif", "image/webp": "webp", "video/mp4": "mp4"]
        let ending = kinds[response.mimeType ?? ""] ?? (url.pathExtension.isEmpty ? "jpg" : url.pathExtension)
        let file = to.appendingPathExtension(ending)
        do { try FileManager.default.moveItem(at: temp, to: file); return file } catch { return nil }
    }

    private static func video(_ address: String, _ dir: URL, _ name: String) async -> URL? {
        guard let source = URL(string: address), source.host == "v.redd.it", let picture = await get(address, dir.appendingPathComponent("picture")) else { return nil }
        let folder = source.deletingLastPathComponent().absoluteString.split(separator: "?")[0]
        var sound: URL?
        for part in ["CMAF_AUDIO_128.mp4", "DASH_AUDIO_128.mp4", "CMAF_AUDIO_64.mp4", "DASH_AUDIO_64.mp4", "DASH_audio.mp4"] {
            sound = await get("\(folder)\(folder.hasSuffix("/") ? "" : "/")\(part)", dir.appendingPathComponent("sound"))
            if sound != nil { break }
        }
        let out = dir.appendingPathComponent("\(name).mp4"), mix = AVMutableComposition()
        let parts: [(URL?, AVMediaType)] = [(picture, .video), (sound, .audio)]
        do {
            for (file, type) in parts {
                guard let file else { continue }
                let asset = AVURLAsset(url: file)
                guard let track = try await asset.loadTracks(withMediaType: type).first, let into = mix.addMutableTrack(withMediaType: type, preferredTrackID: kCMPersistentTrackID_Invalid) else { continue }
                try into.insertTimeRange(CMTimeRange(start: .zero, duration: try await asset.load(.duration)), of: track, at: .zero)
                if type == .video { into.preferredTransform = try await track.load(.preferredTransform) }
            }
        } catch { return picture }
        guard sound != nil, let export = AVAssetExportSession(asset: mix, presetName: AVAssetExportPresetPassthrough) else { return picture }
        export.outputURL = out
        export.outputFileType = .mp4
        await export.export()
        return export.status == .completed ? out : picture
    }
}
