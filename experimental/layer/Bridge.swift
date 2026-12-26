import UIKit
import WebKit
import CryptoKit
import UserNotifications

// Signal's pages and what they may ask for. The same messages as Signal's own app (Orbit/WebShell.swift), with YouTube's
// app as the player (Playback.swift). orbit://app/<file> are the pages, /net their requests, /signed the account ones.

// The library file, apart from anything YouTube keeps.
enum Library {
    static let folder: URL = {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("SignalExperimental", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        return dir
    }()
    private static let file = folder.appendingPathComponent("Library.json"), volatileFile = folder.appendingPathComponent("Session.json")
    private static let volatileKeys = ["cache", "vLog", "vStats", "vBuilds", "vSession", "vRequestTimes", "vPageCounts"]
    private static let queue = DispatchQueue(label: "signal.library")

    // As a JS literal ("null" if there is none). A damaged file is set aside, never thrown away.
    static func load() -> String {
        guard let data = try? Data(contentsOf: file) else { return "null" }
        if var root = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] {
            if let extra = try? Data(contentsOf: volatileFile), let state = (try? JSONSerialization.jsonObject(with: extra)) as? [String: Any] {
                for key in volatileKeys { if let value = state[key] { root[key] = value } }
            }
            if let json = try? JSONSerialization.data(withJSONObject: root), let s = String(data: json, encoding: .utf8) { return s }
        }
        try? FileManager.default.moveItem(at: file, to: folder.appendingPathComponent("Library-damaged-\(Int(Date().timeIntervalSince1970)).json"))
        return "null"
    }
    static func save(_ json: String) { write(json, file) }
    static func saveVolatile(_ json: String) { write(json, volatileFile) }
    private static func write(_ json: String, _ to: URL) {
        queue.async { try? Data(json.utf8).write(to: to, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication]) }
    }
}

// The page. Views laid over it (the player, its tab) stay on top: WebKit can put its own page view back over everything.
final class PageView: WKWebView {
    static let floatTag = 0x5167_6e61
    private func raiseFloats() { for v in subviews where v.tag == Self.floatTag { bringSubviewToFront(v) } }
    override func didAddSubview(_ subview: UIView) { super.didAddSubview(subview); if subview.tag != Self.floatTag { raiseFloats() } }
    override func layoutSubviews() { super.layoutSubviews(); raiseFloats() }
}

final class Bridge: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    static let bundle = Bundle(url: Bundle.main.bundleURL.appendingPathComponent("SignalLayer.bundle"))
    static let version = bundle?.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0"

    private unowned let host: LayerController
    private weak var web: WKWebView?
    private let scheme = AppScheme()
    private var playback: Playback { host.playback }
    init(_ host: LayerController) { self.host = host }

    func makeWeb() -> PageView {
        let config = WKWebViewConfiguration(), scripts = config.userContentController
        scripts.add(self, name: "orbit")
        addScripts(scripts, reloaded: false)
        config.setURLSchemeHandler(scheme, forURLScheme: "orbit")
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let web = PageView(frame: .zero, configuration: config)
        let bg = UIColor(red: 8.0 / 255, green: 8.0 / 255, blue: 8.0 / 255, alpha: 1)
        web.isOpaque = false   // the Shorts page is see-through
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.underPageBackgroundColor = bg
        web.overrideUserInterfaceStyle = .dark
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.bounces = false
        web.scrollView.isScrollEnabled = false
        web.scrollView.pinchGestureRecognizer?.isEnabled = false
        web.scrollView.showsHorizontalScrollIndicator = false
        web.scrollView.showsVerticalScrollIndicator = false
        web.allowsLinkPreview = false
        web.hideKeyboardBar()
        web.navigationDelegate = self
        self.web = web
        Task { @MainActor in GoogleSignIn.page = web }
        web.load(URLRequest(url: URL(string: "orbit://app/index.html")!))
        return web
    }

    private func addScripts(_ scripts: WKUserContentController, reloaded: Bool) {
        let add = { (js: String) in scripts.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        add("window.orbitSaved = \(Library.load());")
        if reloaded { add("window.signalReloaded = true;") }
        var sys = utsname(); uname(&sys)
        let model = withUnsafeBytes(of: &sys.machine) { raw in String(decoding: raw.prefix(while: { $0 != 0 }), as: UTF8.self) }
        let info: [String: String] = ["version": Self.version, "build": Self.bundle?.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "0",
                                      "os": UIDevice.current.systemVersion, "device": model, "youtube": SLEngine.shared.youtubeVersion]
        add("window.APP_INFO = \(json(info));")
    }

    // iOS stopped the page (usually memory): load it again with the library as it is now, not as it was at launch.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        let scripts = webView.configuration.userContentController
        scripts.removeAllUserScripts()
        addScripts(scripts, reloaded: true)
        host.playback.close(tellPage: false)
        webView.reload()
    }

    // MARK: app -> page

    func run(_ js: String) { web?.evaluateJavaScript(js, completionHandler: nil) }
    private func json(_ value: Any) -> String {
        guard JSONSerialization.isValidJSONObject(value), let d = try? JSONSerialization.data(withJSONObject: value), let s = String(data: d, encoding: .utf8) else { return "null" }
        return s
    }
    func video(_ event: [String: Any]) { run("window.orbitVideo && window.orbitVideo(\(json(event)))") }
    func shape(_ id: String, _ shape: Double) { run("window.signalShape && window.signalShape(\(json(["id": id, "shape": shape])))") }
    func sendNet() {
        guard !playback.network.isEmpty else { return }
        run("window.orbitNet && window.orbitNet({ kind: '\(playback.network)', split: false, lookup: '\(playback.network)' })")
    }
    func prepareNext(_ id: String, prepare: Bool) {
        web?.callAsyncJavaScript("return window.orbitPrepareNext ? await window.orbitPrepareNext(id, prepare) : false", arguments: ["id": id, "prepare": prepare], in: nil, in: .page) { _ in }
    }
    func adopt(_ video: [String: Any], done: @escaping (Int?) -> Void) {
        web?.evaluateJavaScript("window.signalAdopt ? window.signalAdopt(\(json(video))) : 0") { value, _ in done((value as? NSNumber)?.intValue) }
    }

    // What YouTube's app knows about the video it is playing (storyboard, caption tracks): the page reads it the way it
    // reads YouTube's own answers, and sends back what the player can use.
    func extras(_ id: String, _ extras: [String: Any]) { run("window.signalExtras && window.signalExtras(\(json(["id": id, "answer": extras])))") }
    func share(_ link: String) {
        guard let url = URL(string: link) else { return }
        let sheet = UIActivityViewController(activityItems: [url], applicationActivities: nil), top = host.top
        sheet.popoverPresentationController?.sourceView = top.view   // iPad needs a place to point at
        sheet.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.midY, width: 1, height: 1)
        presentOnTop(sheet)
    }

    // MARK: page -> app

    private static func isVideo(_ id: String) -> Bool { id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let cmd = body["cmd"] as? String else { return }
        let num = { (k: String) -> Double? in (body[k] as? NSNumber).map { $0.doubleValue }.flatMap { $0.isFinite ? $0 : nil } }
        let generation = (body["generation"] as? NSNumber)?.intValue, live = body["live"] as? Bool ?? false
        let video = { () -> VideoPlayer.Info? in
            guard let v = body["video"] as? [String: Any], let id = v["id"] as? String, Self.isVideo(id) else { return nil }
            return VideoPlayer.Info(id: id, title: v["title"] as? String ?? "", channel: v["channel"] as? String ?? "", art: (v["art"] as? String).flatMap { URL(string: $0) }, generation: generation)
        }
        let about = (body["id"] as? String).flatMap { Self.isVideo($0) ? $0 : nil }   // the video a message is about
        let list = { (k: String) in body[k] as? [[String: Any]] ?? [] }
        let player = host.player
        switch cmd {
        case "ready": sendNet()
        case "save": if let data = body["data"] as? String { Library.save(data) }
        case "saveVolatile": if let data = body["data"] as? String { Library.saveVolatile(data) }
        case "videoPreparing": 
            guard let v = video() else { break }
            playback.preparing(v.id)
            var origin: VideoPlayer.Origin?
            if let f = body["from"] as? [String: Any] {
                let n = { (k: String) in CGFloat((f[k] as? NSNumber)?.doubleValue ?? 0) }
                let r = CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h"))
                if r.width >= 40, r.height >= 24, r.width < 3000, r.height < 3000 { origin = VideoPlayer.Origin(rect: r, radius: min(40, max(0, n("r")))) }
            }
            player.begin(v, live: (body["video"] as? [String: Any])?["live"] as? Bool ?? false, from: origin)
        case "playVideo":
            guard let v = video() else { break }
            if let on = body["autoplay"] as? Bool { player.autoplay = on }
            player.begin(v, live: live)
            playback.play(id: v.id, title: v.title, generation: generation, start: num("start") ?? 0, live: live)
        case "videoNextUp":
            if let v = video(), let forId = body["forId"] as? String { playback.setNextUp(forId: forId, id: v.id, title: v.title, channel: v.channel, generation: generation, start: num("start") ?? 0, live: live) }
        case "videoLayout":
            let n = { (k: String) -> CGFloat in CGFloat(num(k) ?? 0) }
            player.setLayout(VideoPlayer.Mode(rawValue: body["mode"] as? String ?? "") ?? .hidden, rect: CGRect(x: n("x"), y: n("y"), width: n("w"), height: n("h")))
        case "videoClose": playback.close(tellPage: false); player.end()
        case "videoUnavailable": if let v = video() { player.showUnavailable(v, message: String((body["message"] as? String ?? "This video can't play.").prefix(200))) }
        case "videoHomeDrawn": player.view.warmPlayerEffects()
        case "videoToggle": player.toggle()
        case "videoHold": player.hold(body["on"] as? Bool ?? false)
        case "videoSeek": if let s = num("seconds"), s >= 0 { player.seek(s) }
        case "videoAutoplay": player.autoplay = body["on"] as? Bool ?? true
        case "playerFx":
            PlayerFXPrefs.chosen = (body["prefs"] as? [String: Any] ?? [:]).compactMapValues { $0 as? String }.filter { $0.key.count <= 6 && $0.value.count <= 12 }
        case "videoSegments":
            guard let about else { break }
            player.setSegments(about, list("segments").prefix(40).compactMap { m in
                guard let from = (m["from"] as? NSNumber)?.doubleValue, let to = (m["to"] as? NSNumber)?.doubleValue, from >= 0, to - from >= 1 else { return nil }
                return Playback.Segment(from: from, to: to, category: String((m["category"] as? String ?? "sponsor").prefix(20)))
            })
        case "videoUpNext":
            if let about, let art = body["art"] as? String, art.hasPrefix("https://i.ytimg.com/") || art.hasPrefix("https://i9.ytimg.com/") { player.setUpNextArt(about, URL(string: art)) }
        case "videoChapters":
            guard let about else { break }
            player.setChapters(about, list("chapters").prefix(100).compactMap { c in
                guard let start = (c["start"] as? NSNumber)?.doubleValue, start >= 0 else { return nil }
                return (String((c["title"] as? String ?? "").prefix(120)), start)
            })
        case "videoHeat":
            guard let about else { break }
            player.setHeat(about, (body["heat"] as? [NSNumber] ?? []).prefix(400).map { max(0, min(1, $0.doubleValue)) }, list("replayed").prefix(10).compactMap { m in
                let n = { (k: String) in (m[k] as? NSNumber)?.doubleValue }
                guard let from = n("from"), let to = n("to"), let at = n("at"), to > from else { return nil }
                return VideoPlayer.Replayed(from: from, to: to, at: at, label: String((m["label"] as? String ?? "Most replayed").prefix(40)))
            })
        case "videoCaptions":
            guard let about else { break }
            player.setCaptions(about, list("tracks").prefix(40).compactMap { t in
                guard let s = t["url"] as? String, s.hasPrefix("https://www.youtube.com/api/timedtext?"), let url = URL(string: s) else { return nil }
                return VideoPlayer.CaptionTrack(url: url, lang: t["lang"] as? String ?? "", name: t["name"] as? String ?? "Captions", asr: t["asr"] as? Bool ?? false, translatable: t["translatable"] as? Bool ?? false)
            }, list("langs").prefix(200).compactMap { l in
                guard let code = l["code"] as? String, code.range(of: #"^[A-Za-z-]{2,12}$"#, options: .regularExpression) != nil, let name = l["name"] as? String, !name.isEmpty else { return nil }
                return VideoPlayer.CaptionLang(code: code, name: name)
            })
        case "videoStoryboard":
            let urls = (body["urls"] as? [String] ?? []).prefix(80).filter { $0.hasPrefix("https://i.ytimg.com/") }.compactMap { URL(string: $0) }
            let n = { (k: String) in Int(num(k) ?? 0) }
            guard let about, !urls.isEmpty, n("w") > 0, n("h") > 0, n("count") > 0, n("cols") > 0, n("rows") > 0 else { break }
            player.setStoryboard(about, VideoPlayer.Storyboard(urls: urls, w: n("w"), h: n("h"), count: n("count"), cols: n("cols"), rows: n("rows"), interval: num("interval") ?? 0))
        case "videoMore":
            player.showMore(list("sections").prefix(6).map { s in
                let items = (s["videos"] as? [[String: Any]] ?? []).prefix(40).compactMap { v -> MoreVideosView.Item? in
                    guard let id = v["id"] as? String, Self.isVideo(id) else { return nil }
                    let link = { (k: String) -> URL? in (v[k] as? String).flatMap { URL(string: $0) }.flatMap { $0.scheme == "https" ? $0 : nil } }
                    let text = { (k: String, most: Int) in String((v[k] as? String ?? "").prefix(most)) }
                    return MoreVideosView.Item(id: id, title: text("title", 300), channel: text("channel", 100), meta: text("meta", 100), duration: text("duration", 12), art: link("art"), avatar: link("avatar"))
                }
                return MoreVideosView.Section(title: String((s["title"] as? String ?? "").prefix(60)), items: Array(items))
            })
        case "showYouTube": host.showYouTube()
        case "layerReport": run("window.signalLayerReport && window.signalLayerReport(\(json(Log.shared.report())))")
        case "layerClear": Log.shared.clear(); run("window.signalLayerReport && window.signalLayerReport(\(json(Log.shared.report())))")
        case "googleSignIn": Task { @MainActor in GoogleSignIn.start() }
        case "copyText": if let text = body["text"] as? String { UIPasteboard.general.string = String(text.prefix(400_000)) }
        case "haptic": PlayerFeel.play(body["style"] as? String ?? "light")
        case "open": if let s = body["url"] as? String, let u = URL(string: s), u.scheme == "https" { UIApplication.shared.open(u) }
        case "share":
            var link: String?
            if let id = body["videoId"] as? String, Self.isVideo(id) { link = "https://www.youtube.com/watch?v=\(id)" }
            else if let post = body["postId"] as? String, post.range(of: #"^Ug[A-Za-z0-9_-]{10,60}$"#, options: .regularExpression) != nil { link = "https://www.youtube.com/post/\(post)" }
            if let link { share(link) }
        default: break
        }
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
    private var inFlight = [ObjectIdentifier: URLSessionDataTask]()
    // its own cookies, apart from the ones YouTube's app keeps
    private let session = URLSession(configuration: .ephemeral)
    private static let types = ["html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json", "svg": "image/svg+xml", "png": "image/png", "ttf": "font/ttf", "txt": "text/plain"]

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url else { return }
        live.insert(ObjectIdentifier(task))
        if url.path == "/net" { return relay(task, url) }
        if url.path == "/signed" { return signed(task, url) }
        let name = url.path == "/" || url.path.isEmpty ? "index.html" : String(url.path.dropFirst())
        guard name.range(of: #"^[A-Za-z0-9_-]+\.[a-z]+$"#, options: .regularExpression) != nil,
              let file = Bridge.bundle?.bundleURL.appendingPathComponent("Web").appendingPathComponent(name),
              let data = try? Data(contentsOf: file) else { return reply(task, 404, "text/plain", Data("Not found".utf8)) }
        reply(task, 200, Self.types[file.pathExtension] ?? "application/octet-stream", data)
    }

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

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        live.remove(ObjectIdentifier(task))
        inFlight.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private func relay(_ task: WKURLSchemeTask, _ url: URL) {
        struct Req: Decodable { let url: String; let method: String?; let headers: [String: String]?; let body: String?; let timeout: Double? }
        guard let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "r" })?.value,
              let r = try? JSONDecoder().decode(Req.self, from: Data(raw.utf8)),
              let target = URL(string: r.url), target.scheme?.lowercased() == "https"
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
                if (error as? URLError)?.code == .cancelled { return }
                if let http = response as? HTTPURLResponse, let data {
                    self.reply(task, http.statusCode, http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream", data, retryAfter: http.value(forHTTPHeaderField: "Retry-After"))
                } else {
                    self.reply(task, 599, "text/plain", Data(((error as? URLError)?.code == .timedOut ? "Timed out." : "No connection.").utf8))
                }
            }
        }
        inFlight[key] = request
        request.resume()
    }

    private func reply(_ task: WKURLSchemeTask, _ status: Int, _ type: String, _ data: Data, retryAfter: String? = nil) {
        var headers = ["Content-Type": type, "Cache-Control": "no-store"]
        headers["Retry-After"] = retryAfter
        guard live.remove(ObjectIdentifier(task)) != nil, let url = task.request.url,
              let response = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }
}
