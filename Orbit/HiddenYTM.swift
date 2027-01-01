import UIKit
import WebKit

// EXPERIMENT (Orbit 2.0): Orbit's sound from a hidden YouTube Music desktop website instead of AVPlayer streams.
//
// A WKWebView with a desktop Safari user agent loads music.youtube.com/watch?v=<id> and sits behind Orbit's own page
// (in the window, so WebKit treats it as visible and doesn't throttle it, but never seen). Orbit's queue, buttons,
// lock screen and history stay in Player.swift; this class only plays one song id at a time and reports what the site's
// <video> element is doing. Ads: a content rule list blocks ad/tracking hosts, an injected script removes the ad fields
// from YouTube's player answers before the site reads them, and anything that still shows as an ad is muted and skipped.
//
// Switch: iOS Settings › Orbit › "Hidden YouTube Music" (Settings.bundle, key orbit.engine.ytm). Off = the normal engine.
// "Show YouTube Music page" puts the page on screen (to sign in to YouTube Music, e.g. for Premium); Close hides it again.
final class HiddenYTM: NSObject, WKScriptMessageHandler, WKNavigationDelegate {
    static let enabledKey = "orbit.engine.ytm"
    static let showKey = "orbit.engine.ytm.show"

    // Read once per launch: the engine doesn't change under a playing song.
    static let enabled: Bool = {
        #if SIGNAL || VIDEOS
        return false
        #else
        UserDefaults.standard.register(defaults: [enabledKey: true, showKey: false])
        let choice = Engine.value(.youtubePlayer)
        return choice < 0 ? UserDefaults.standard.bool(forKey: enabledKey) : choice >= 0.5
        #endif
    }()

    struct State {
        var id: String          // the video the site's player holds
        var time: Double
        var length: Double
        var paused: Bool
        var ended: Bool
        var ad: Bool
        var event: String       // "tick", "playing", "pause", "ended", "error", "waiting"
        var message: String?
        var playerState: Int = -9   // YouTube's own player state (0 = ended), -9 = unknown
        var sampledAt = Date()      // when the page read `time` (its clock), so Orbit can work out where the song is now
    }

    var onState: ((State) -> Void)?
    var onRemote: ((String) -> Void)?   // "next" / "previous" from the site's media session (lock screen, headphones)


    private var web: WKWebView?
    private var closeButton: UIButton?
    private var pendingId: String?
    private var pendingStart: Double = 0
    // Orbit 3.0 (audit): readiness is the page's own "ready" message (movie_player.loadVideoById exists in this document),
    // never the document finishing. A song asked for before that waits as pendingId and is sent when the ack arrives.
    private var apiReady = false
    var ready: Bool { apiReady }
    private var navigating = false
    private var sentId: String?            // the id this document already holds or was told to load
    private var fallbackFor: String?       // one full watch-page load per requested id when the in-page player refuses it
    private var wantPlaying = false        // the last play/pause Orbit asked for (applied again when the page becomes ready)
    private var readyWait: DispatchWorkItem?
    private var prepared = false
    private var rules: WKContentRuleList?

    private static let desktopUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"

    override init() {
        super.init()
        // Ad and tracking hosts never load (compiled once; the page waits for it, a few ms).
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "orbit-ytm-ads", encodedContentRuleList: Self.pageRules) { [weak self] list, _ in
            DispatchQueue.main.async {
                self?.rules = list
                if let list, let web = self?.web { web.configuration.userContentController.add(list) }
            }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(background), name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    // MARK: - Control (from Player)

    // Orbit 3.0 (audit): one player shell made ready after Orbit's first screen, without any sound: the web view is created,
    // put in the window and opens YouTube Music's home page (no song), so the first Play only hands an id to a player
    // that's already there. Idempotent; a Play that arrives first simply does the work itself (no second navigation).
    func prepare() {
        guard !prepared else { return }
        prepared = true
        let web = ensureWeb()
        guard web.url == nil, !navigating, pendingId == nil else { return }
        apiReady = false
        navigating = true
        sentId = nil
        web.load(URLRequest(url: URL(string: "https://music.youtube.com/")!))
    }

    // Plays this id: inside the already-open site when its player is ready (no page load). While the page is still
    // starting, the id waits for its "ready" message; with no page at all, the song's watch page opens.
    func load(_ id: String, at start: Double = 0) {
        pendingId = id
        pendingStart = start
        wantPlaying = true
        fallbackFor = nil
        let web = ensureWeb()
        if apiReady { return send(id, start, in: web) }
        if navigating || web.isLoading { return waitForReady(id) }
        open(id, in: web)
    }

    // A full page load: the recovery path (Player allows one per attempt).
    func reload(_ id: String) {
        pendingId = id
        pendingStart = 0
        wantPlaying = true
        fallbackFor = id
        open(id, in: ensureWeb())
    }

    // The page has been silent in the background, so iOS has put it to sleep: words sent to it get no answer (a song after a
    // downloaded one started 12 s late, 25 Dec). Opening the song's own page wakes it, and it started in under 2 s that way.
    func wake(_ id: String, at start: Double = 0) {
        pendingId = id
        pendingStart = start
        wantPlaying = true
        fallbackFor = id
        open(id, in: ensureWeb())
    }

    func play() { wantPlaying = true; run("window.__orbit && window.__orbit.play()") }
    func pause() { wantPlaying = false; run("window.__orbit && window.__orbit.pause()") }
    func seek(_ seconds: Double) { run("window.__orbit && window.__orbit.seek(\(seconds))") }
    // TARS talking: the page's video plays quieter (0...1); its keep-alive loop holds this level instead of full volume.
    func setVolume(_ level: Double) {
        let v = min(1, max(0, level.isFinite ? level : 1))
        run("window.__orbitVol = \(v); (function(){ const m = document.querySelector('video'); if (m) m.volume = \(v); })()")
    }
    // Terminal failure or Orbit stopped: the page is told to pause and nothing is waiting any more.
    // The app is being left with a stream playing: the page answers iOS's own pause by itself for the next seconds.
    func leaving() { run("window.__orbitLeaving = Date.now() + 6000") }
    // A song kept on the phone plays now: the page's player lets its media go completely.
    func release() { stop(); run("window.__orbit && window.__orbit.release()") }
    func stop() { pendingId = nil; wantPlaying = false; readyWait?.cancel(); run("window.__orbit && window.__orbit.pause()") }

    private func run(_ js: String) { web?.evaluateJavaScript(js, completionHandler: nil) }

    // Orbit Lab: the Lock Screen. WebKit reports the page's media session to iOS, so the page's metadata is what the
    // Lock Screen shows; Orbit sets it (title, artist or the sung line, album, the cover or a Lock Screen style picture)
    // and the site's own writes are ignored (script part 7). Only sent when something changed; the picture is a
    // 640 px JPEG data URL, re-encoded only when the picture itself changes.
    private var metaKey = "", metaImage: ObjectIdentifier?, metaImageURL = ""
    func forceMeta() { metaKey = "" }
    func setMeta(title: String, artist: String, album: String, image: UIImage?, fallbackArt: String? = nil, playing: Bool, position: Double, duration: Double) {
        guard web != nil else { return }
        if let image, ObjectIdentifier(image) != metaImage {
            metaImage = ObjectIdentifier(image)
            let side: CGFloat = 640, k = side / max(1, max(image.size.width, image.size.height))
            let f = UIGraphicsImageRendererFormat(); f.scale = 1
            let small = UIGraphicsImageRenderer(size: CGSize(width: image.size.width * k, height: image.size.height * k), format: f).image { _ in image.draw(in: CGRect(x: 0, y: 0, width: image.size.width * k, height: image.size.height * k)) }
            metaImageURL = small.jpegData(compressionQuality: 0.82).map { "data:image/jpeg;base64," + $0.base64EncodedString() } ?? ""
        } else if image == nil { metaImage = nil; metaImageURL = fallbackArt ?? "" }   // 4.5: the cover's address until its picture is here
        let key = "\(title)|\(artist)|\(album)|\(metaImageURL.count)|\(metaImage.map { "\($0.hashValue)" } ?? "")|\(playing)"
        guard key != metaKey else { return }
        metaKey = key
        let o: [String: Any] = ["title": title, "artist": artist, "album": album, "art": metaImageURL, "playing": playing, "position": position.isFinite ? position : 0, "duration": duration.isFinite ? duration : 0]
        guard let data = try? JSONSerialization.data(withJSONObject: o), let json = String(data: data, encoding: .utf8) else { return }
        run("window.orbitMeta && window.orbitMeta(\(json))")
    }

    private func send(_ id: String, _ start: Double, in web: WKWebView) {
        sentId = id
        let js = "window.__orbit ? window.__orbit.load(\(Self.quote(id)), \(start.isFinite ? start : 0)) : 'none'"
        web.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self, self.pendingId == id else { return }
            guard (result as? String) != "api" else { return }
            // A real refusal by the page's player (not a page that's still starting): one full load for this id.
            self.apiReady = false
            if self.fallbackFor != id { self.fallbackFor = id; self.open(id, in: web) }
        }
    }

    // The page is loading: the id goes in on its ready message. If none comes within 8 s, the song's own watch page
    // opens once (the home page may not have built a player); Player's own budget ends the attempt after that.
    private func waitForReady(_ id: String) {
        readyWait?.cancel()
        let w = DispatchWorkItem { [weak self] in
            guard let self, let web = self.web, self.pendingId == id, !self.apiReady, self.fallbackFor != id else { return }
            self.fallbackFor = id
            self.open(id, in: web)
        }
        readyWait = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 8, execute: w)
    }

    private func open(_ id: String, in web: WKWebView) {
        apiReady = false
        navigating = true
        sentId = id   // the watch page loads this id itself; the ready message mustn't send it a second time
        readyWait?.cancel()
        var c = URLComponents(string: "https://music.youtube.com/watch")!
        c.queryItems = [URLQueryItem(name: "v", value: id)]
        if pendingStart > 1 { c.queryItems?.append(URLQueryItem(name: "t", value: "\(Int(pendingStart))")) }
        web.load(URLRequest(url: c.url!))
    }

    // The page's script found movie_player.loadVideoById: the player is ready. A waiting song goes in now, and a pause
    // asked for while the page was starting is applied.
    private func pageReadyAck() {
        apiReady = true
        readyWait?.cancel()
        guard let web else { return }
        guard let id = pendingId else { return run("window.__orbit && window.__orbit.pause()") }   // warm shell: silent
        if sentId != id { send(id, pendingStart, in: web) }
        if !wantPlaying { run("window.__orbit && window.__orbit.pause()") }
    }

    // iOS may pause a web page's media when Orbit goes to the background. If it was playing, ask it to keep going.
    @objc private func background() {
        guard pendingId != nil else { return }
        for delay in [0.05, 0.3, 1.2, 3.0] {
            DispatchQueue.main.asyncAfter(deadline: .now() + delay) { [weak self] in
                self?.run("window.__orbit && window.__orbit.keepGoing()")
            }
        }
    }

    // MARK: - The web view

    private func ensureWeb() -> WKWebView {
        if let web { return web }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()                 // keeps a YouTube Music sign-in between launches
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []  // Orbit starts songs itself, without a tap on the page
        config.allowsPictureInPictureMediaPlayback = false
        let ucc = config.userContentController
        ucc.add(self, name: "orbitYTM")
        ucc.addUserScript(WKUserScript(source: Self.pageScript, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        if let rules { ucc.add(rules) }
        let web = WKWebView(frame: CGRect(x: 0, y: 0, width: 1280, height: 800), configuration: config)
        web.customUserAgent = Self.desktopUA
        web.navigationDelegate = self
        web.isUserInteractionEnabled = false
        web.isOpaque = false
        if #available(iOS 16.4, *) { web.isInspectable = true }   // Safari › Develop, to see what the page does
        self.web = web
        attach(web, tries: 20)
        return web
    }

    // Behind everything in Orbit's window: in a window (so WebKit runs it normally) but covered by Orbit's own page.
    private func attach(_ web: WKWebView, tries: Int) {
        guard web.superview == nil else { return }
        let window = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
            ?? UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.windows.first }.first
        guard let window else {
            if tries > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { [weak self] in self?.attach(web, tries: tries - 1) } }
            return
        }
        web.frame = window.bounds
        web.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.insertSubview(web, at: 0)
        if UserDefaults.standard.bool(forKey: Self.showKey) { show(in: window) }
    }

    // "Show YouTube Music page" (Settings): on top and usable, with a Close button that hides it again.
    private func show(in window: UIWindow) {
        guard let web else { return }
        window.bringSubviewToFront(web)
        web.isUserInteractionEnabled = true
        web.isOpaque = true
        web.backgroundColor = .black
        web.customUserAgent = nil   // the phone's own agent for Google's sign-in pages; desktop again after Close
        let b = UIButton(type: .system)
        b.setTitle("Close (back to Orbit)", for: .normal)
        b.backgroundColor = UIColor.systemRed
        b.setTitleColor(.white, for: .normal)
        b.layer.cornerRadius = 18
        b.frame = CGRect(x: 16, y: window.safeAreaInsets.top + 8, width: 200, height: 36)
        b.addTarget(self, action: #selector(hide), for: .touchUpInside)
        window.addSubview(b)
        closeButton = b
    }

    @objc private func hide() {
        UserDefaults.standard.set(false, forKey: Self.showKey)
        closeButton?.removeFromSuperview()
        closeButton = nil
        guard let web, let window = web.window else { return }
        web.isUserInteractionEnabled = false
        web.customUserAgent = Self.desktopUA
        window.sendSubviewToBack(web)
        if let id = pendingId { reload(id) } else { web.load(URLRequest(url: URL(string: "https://music.youtube.com/")!)) }
    }

    // Document loaded is NOT player ready (that's the page's "ready" message): only the navigation is over.
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        navigating = false
        // A song waiting on a page that loaded without a player (the home page may build it late or never): 2 s grace for
        // its ready message, then the song's own watch page, instead of the full 8 s wait.
        guard let id = pendingId, !apiReady, sentId != id else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) { [weak self] in
            guard let self, self.pendingId == id, !self.apiReady, !self.navigating, self.fallbackFor != id else { return }
            self.fallbackFor = id
            self.open(id, in: webView)
        }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failedLoad(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failedLoad(error) }
    private func failedLoad(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        navigating = false
        guard let id = pendingId else { prepared = false; return }   // the warm shell failed silently: Play opens the page
        onState?(State(id: id, time: 0, length: 0, paused: true, ended: false, ad: false, event: "error", message: error.localizedDescription))
    }

    // The page crashed or iOS reclaimed it: start again from the song Orbit wants.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        apiReady = false
        navigating = false
        sentId = nil
        if let id = pendingId { open(id, in: webView) } else { prepared = false }
    }

    // Only YouTube Music and Google's sign-in stay in the hidden page; any other link is refused.
    func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let host = navigationAction.request.url?.host ?? ""
        let ok = ["youtube.com", "google.com", "gstatic.com", "googleusercontent.com", "ytimg.com", "googlevideo.com", "google.com.au"]
            .contains { host == $0 || host.hasSuffix("." + $0) } || navigationAction.request.url?.scheme == "about"
        decisionHandler(ok || navigationAction.targetFrame?.isMainFrame == false ? .allow : .cancel)
    }

    // MARK: - From the page

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let d = message.body as? [String: Any] else { return }
        if let remote = d["remote"] as? String { onRemote?(remote); return }
        if d["event"] as? String == "ready" { return pageReadyAck() }
        let num: (String) -> Double = { k in
            let v = (d[k] as? NSNumber)?.doubleValue ?? 0
            return v.isFinite ? v : 0
        }
        let s = State(id: d["id"] as? String ?? "", time: num("t"), length: num("d"),
                      paused: d["paused"] as? Bool ?? true, ended: d["ended"] as? Bool ?? false, ad: d["ad"] as? Bool ?? false,
                      event: d["event"] as? String ?? "tick", message: d["message"] as? String)
        var state = s
        if let ps = (d["ps"] as? NSNumber)?.intValue { state.playerState = ps }
        // The page's sample time, trusted only when it is close to now (the same phone clock; anything else is a stale message).
        let at = num("at") / 1000
        if at > 0, abs(Date().timeIntervalSince1970 - at) < 2 { state.sampledAt = Date(timeIntervalSince1970: at) }
        onState?(state)
    }

    private static func quote(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let arr = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())
    }

    // Sputnik can get newer ones online: when YouTube changes its page, the sound is fixed without a new install.
    private static var pageScript: String {
        #if SPUTNIK
        if let s = Sputnik.shared.tool("ytm.js") { return s }
        #endif
        return script
    }
    private static var pageRules: String {
        #if SPUTNIK
        if let s = Sputnik.shared.tool("ytm-rules.json") { return s }
        #endif
        return ruleJSON
    }

    // MARK: - Ad blocking: hosts and paths that never load

    private static let ruleJSON = """
    [
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?doubleclick\\\\.net"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?googlesyndication\\\\.com"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?googleadservices\\\\.com"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?google-analytics\\\\.com"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?googletagservices\\\\.com"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"^https?://([^/]+\\\\.)?adservice\\\\.google\\\\."},"action":{"type":"block"}},
     {"trigger":{"url-filter":"youtube\\\\.com/api/stats/ads"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"youtube\\\\.com/pagead/"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"youtube\\\\.com/ptracking"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"youtube\\\\.com/get_midroll_"},"action":{"type":"block"}},
     {"trigger":{"url-filter":"youtube\\\\.com/youtubei/v1/log_event"},"action":{"type":"block"}}
    ]
    """

    // MARK: - The injected script (runs before the site's own scripts)

    private static let script = #"""
    (() => {
      if (window.__orbit) return;
      const post = (m) => { try { webkit.messageHandlers.orbitYTM.postMessage(m); } catch (e) {} };

      // 1. Ads removed from the player's answers before the site reads them.
      const AD = ['adPlacements', 'playerAds', 'adSlots', 'adBreakHeartbeatParams', 'adBreakParams'];
      const prune = (o, depth) => {
        if (!o || typeof o !== 'object' || depth > 5) return o;
        if (Array.isArray(o)) { for (const x of o) prune(x, depth + 1); return o; }
        for (const k of AD) if (k in o) { try { delete o[k]; } catch (e) {} }
        for (const k of ['playerResponse', 'response', 'playerConfig']) if (o[k] && typeof o[k] === 'object') prune(o[k], depth + 1);
        return o;
      };
      const looksAd = (o) => o && typeof o === 'object' && (('adPlacements' in o) || ('playerAds' in o) || ('adSlots' in o) || ('playerResponse' in o));
      const parse = JSON.parse;
      JSON.parse = function () { const r = parse.apply(this, arguments); try { if (looksAd(r)) prune(r, 0); } catch (e) {} return r; };
      const rjson = Response.prototype.json;
      Response.prototype.json = function () { return rjson.call(this).then(r => { try { if (looksAd(r)) prune(r, 0); } catch (e) {} return r; }); };
      const rtext = Response.prototype.text;
      Response.prototype.text = function () {
        const url = this.url || '';
        return rtext.call(this).then(t => {
          if (!/\/youtubei\/v1\/(player|next)/.test(url) || t.indexOf('adPlacements') < 0 && t.indexOf('playerAds') < 0 && t.indexOf('adSlots') < 0) return t;
          try { return JSON.stringify(prune(parse(t), 0)); } catch (e) { return t; }
        });
      };
      // Orbit 4.2: the same for answers read through XMLHttpRequest (an ad got through on 4.1)
      try {
        const XD = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'responseText'), RD = Object.getOwnPropertyDescriptor(XMLHttpRequest.prototype, 'response');
        const fix = (xhr, t) => {
          if (typeof t !== 'string' || !/\/youtubei\/v1\/(player|next)/.test(xhr.responseURL || '') || (t.indexOf('adPlacements') < 0 && t.indexOf('playerAds') < 0 && t.indexOf('adSlots') < 0)) return t;
          try { return JSON.stringify(prune(parse(t), 0)); } catch (e) { return t; }
        };
        if (XD && XD.get) Object.defineProperty(XMLHttpRequest.prototype, 'responseText', { configurable: true, get() { return fix(this, XD.get.call(this)); } });
        if (RD && RD.get) Object.defineProperty(XMLHttpRequest.prototype, 'response', { configurable: true, get() { const r = RD.get.call(this); return typeof r === 'string' ? fix(this, r) : (r && typeof r === 'object' && looksAd(r) ? prune(r, 0) : r); } });
      } catch (e) {}
      // 6.6 (desktop 5.8.2): the site's log requests are blocked (ruleJSON), and it kept every failed one to try again, for ever. They are
      // answered here instead, and what had piled up is thrown away.
      const LOG = /^(https:\/\/[\w.]+)?\/youtubei\/v1\/log_event/, ask = window.fetch;
      window.fetch = function (r) { return LOG.test(String((r && r.url) || r).replace('https://music.youtube.com', '')) ? Promise.resolve(new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })) : ask.apply(this, arguments); };
      setTimeout(async () => {
        try {
          for (const d of await indexedDB.databases()) {
            if (!/^(LogsDatabaseV2|ServiceWorkerLogsDatabase)/.test(d.name)) continue;
            const q = indexedDB.open(d.name, d.version);
            q.onupgradeneeded = () => q.transaction.abort();   // it went away meanwhile: leave it to the site
            q.onsuccess = () => { const db = q.result; db.onversionchange = () => db.close(); try { const names = [...db.objectStoreNames], t = names.length && db.transaction(names, 'readwrite'); if (t) { for (const n of names) t.objectStore(n).clear(); t.oncomplete = t.onabort = () => db.close(); } else db.close(); } catch (e) { db.close(); } };
          }
        } catch (e) { /* only tidying */ }
      }, 6000);
      // Nobody sees this page, but its endless animations ran all day. Each plays once and stops; those that end still end, in case the
      // site waits for one.
      try { const calm = new CSSStyleSheet(); calm.replaceSync('*,*::before,*::after{animation-iteration-count:1!important}'); document.adoptedStyleSheets = [...document.adoptedStyleSheets, calm]; } catch (e) { /* before iOS 16.4: as it was */ }

      let initial;
      try {
        Object.defineProperty(window, 'ytInitialPlayerResponse', { configurable: true, get: () => initial, set: (v) => { initial = prune(v, 0); } });
      } catch (e) {}

      // 2. The page always counts as visible and in use (no "paused, continue listening?").
      try {
        Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get: () => false });
        Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get: () => 'visible' });
      } catch (e) {}
      for (const t of ['visibilitychange', 'webkitvisibilitychange', 'pagehide', 'blur']) {
        window.addEventListener(t, e => e.stopImmediatePropagation(), true);
        document.addEventListener(t, e => e.stopImmediatePropagation(), true);
      }

      const player = () => document.getElementById('movie_player');
      const video = () => document.querySelector('#movie_player video') || document.querySelector('video');
      const currentId = () => {
        try { const p = player(); const d = p && p.getVideoData && p.getVideoData(); if (d && d.video_id) return d.video_id; } catch (e) {}
        try { return new URL(location.href).searchParams.get('v') || ''; } catch (e) { return ''; }
      };
      const adShowing = () => { const p = player(); return !!(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting'))); };

      let wantPlay = /[?&]v=/.test(location.search), adWas = false, readySent = false;   // the home page (warm shell) stays silent
      const report = (event, extra) => {
        const v = video();
        post(Object.assign({
          event, id: currentId(), t: v ? v.currentTime : 0, d: v ? v.duration : 0,
          paused: v ? v.paused : true, ended: v ? v.ended : false, ad: adShowing(), at: Date.now(),
          ps: (() => { try { const p = player(); return p && p.getPlayerState ? p.getPlayerState() : -9; } catch (e) { return -9; } })()
        }, extra || {}));
      };

      // 3. Orbit's controls.
      window.__orbit = {
        load(id, start) {
          wantPlay = true;
          const p = player();
          if (!p || !p.loadVideoById) return 'none';
          try { p.loadVideoById({ videoId: id, startSeconds: start || 0 }); } catch (e) { return 'none'; }
          report('accepted', { want: id });
          setTimeout(() => { const v = video(); if (v && v.paused && wantPlay) v.play().catch(() => {}); }, 400);
          return 'api';
        },
        play() { wantPlay = true; const v = video(); if (v) v.play().catch(e => report('error', { message: 'play: ' + e.name })); },
        pause() { wantPlay = false; const v = video(); if (v) v.pause(); try { if (navigator.mediaSession) navigator.mediaSession.playbackState = 'paused'; } catch (e) {} },
        seek(s) {
          const v = video(), p = player();
          if (!v || !Number.isFinite(s)) return;
          const target = Math.max(0, Math.min(s, Number.isFinite(v.duration) ? Math.max(0, v.duration - .05) : s));
          try {
            if (p && typeof p.seekTo === 'function') p.seekTo(target, true);
            else v.currentTime = target;
            if (wantPlay && v.paused) v.play().catch(() => {});
          } catch (e) { report('error', { message: 'seek: ' + e.name }); }
        },
        release() { wantPlay = false; try { const p = player(); if (p && p.stopVideo) p.stopVideo(); } catch (e) {} },
        keepGoing() { const v = video(); if (v && wantPlay && v.paused && !v.ended) v.play().catch(() => {}); }
      };

      // 4. What the <video> does, to Orbit (media events don't bubble, so they're caught on the way down).
      for (const t of ['playing', 'pause', 'ended', 'error', 'waiting', 'loadedmetadata']) {
        document.addEventListener(t, e => {
          if (!e.target || e.target.tagName !== 'VIDEO') return;
          // iOS pauses the page as the app is left or the screen locks: play on in the same moment
          if (t === 'pause' && wantPlay && !e.target.ended && Date.now() < (window.__orbitLeaving || 0)) e.target.play().catch(() => {});
          report(t, t === 'error' && e.target.error ? { message: 'media error ' + e.target.error.code } : null);
        }, true);
      }

      // 5. Every quarter second: report, skip any ad that slipped through, keep the volume up, keep "you're there".
      let n = 0;
      setInterval(() => {
        const v = video();
        const ad = adShowing();
        if (v && ad) {
          v.muted = true;
          if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.1) v.currentTime = v.duration;
          for (const b of document.querySelectorAll('.ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-skip-ad-button, button[id^="skip-button"]')) { try { b.click(); } catch (e) {} }
        } else if (v && adWas) {
          v.muted = false;
        }
        if (ad && !adWas) report('ad');
        adWas = ad;
        if (v && !ad) {
          if (v.muted) v.muted = false;
          const want = typeof window.__orbitVol === 'number' ? window.__orbitVol : 1;   // TARS ducks the music (setVolume)
          if (Math.abs(v.volume - want) > 0.01) v.volume = want;
        }
        if (!readySent) { const p = player(); if (p && typeof p.loadVideoById === 'function') { readySent = true; post({ event: 'ready' }); } }
        if (++n % 2 === 0 && v) report('tick');
        if (n % 20 === 0) {
          window._lact = Date.now();
          for (const b of document.querySelectorAll('ytmusic-you-there-renderer button, tp-yt-paper-dialog ytmusic-you-there-renderer #button')) { try { b.click(); } catch (e) {} }
        }
      }, 250);

      // 6. Lock screen / headphone next and previous go to Orbit's queue, not the site's.
      const bindSession = () => {
        try {
          if (!navigator.mediaSession) return;
          navigator.mediaSession.setActionHandler('nexttrack', () => post({ remote: 'next' }));
          navigator.mediaSession.setActionHandler('previoustrack', () => post({ remote: 'previous' }));
          navigator.mediaSession.setActionHandler('play', () => post({ remote: 'play' }));
          navigator.mediaSession.setActionHandler('pause', () => post({ remote: 'pause' }));
          try { navigator.mediaSession.setActionHandler('stop', () => post({ remote: 'pause' })); } catch (e) {}
          navigator.mediaSession.setActionHandler('seekforward', null);
          navigator.mediaSession.setActionHandler('seekbackward', null);
        } catch (e) {}
      };
      setInterval(bindSession, 3000);   // the site re-registers its handlers when a new video loads
      if (navigator.mediaSession) {
        const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
        navigator.mediaSession.setActionHandler = (a, h) => {
          if (a === 'nexttrack') return set(a, () => post({ remote: 'next' }));
          if (a === 'previoustrack') return set(a, () => post({ remote: 'previous' }));
          // Orbit 4.4: play / pause / stop from the Lock Screen go to Orbit (it keeps the song on the Lock Screen)
          if (a === 'play') return set(a, () => post({ remote: 'play' }));
          if (a === 'pause') return set(a, () => post({ remote: 'pause' }));
          if (a === 'stop') return set(a, () => post({ remote: 'pause' }));
          // Orbit 4.2: a song's controls, not a video's: never the site's ±10 s skip buttons
          if (a === 'seekforward' || a === 'seekbackward' || a === 'skipad') { try { set(a, null); } catch (e) {} return; }
          return set(a, h);
        };
        try { set('seekforward', null); set('seekbackward', null); } catch (e) {}
        // Orbit 4.5: the same rules for a call through the prototype (the site's player does that), so the Lock Screen
        // never shows the site's ±10 s buttons, not even for the first seconds of a song
        try {
          const proto = window.MediaSession && MediaSession.prototype, pset = proto && proto.setActionHandler;
          if (pset) proto.setActionHandler = function (a, h) { return navigator.mediaSession.setActionHandler(a, h); };
        } catch (e) {}
        // and they are put back the moment a new song's media starts, not up to 3 s later
        for (const ev of ['loadstart', 'loadedmetadata', 'play', 'playing']) document.addEventListener(ev, () => { bindSession(); if (window.__orbitMineMeta) try { window.__orbitMineMeta(); } catch (e) {} }, true);
      }
      document.addEventListener('DOMContentLoaded', bindSession);

      // 7. Orbit Lab: the Lock Screen shows Orbit's song info (WebKit hands the page's media session to iOS).
      //    The site's own metadata writes are ignored once Orbit has set its own.
      try {
        const MS = window.MediaSession && MediaSession.prototype, d = MS && Object.getOwnPropertyDescriptor(MS, 'metadata');
        let mine = null;
        if (d && d.set && navigator.mediaSession) {
          // Orbit 4.2: the site's own metadata never reaches the Lock Screen (an ad wrote "Advertisement" there before
          // Orbit's arrived). A write that looks like an ad also mutes and skips it at once.
          Object.defineProperty(navigator.mediaSession, 'metadata', { configurable: true, get() { return d.get.call(this); }, set(v) {
            try { if (v && /advertisement|^ad\b|sponsored/i.test(`${v.artist || ''} ${v.album || ''}`)) { const x = video(); if (x) { x.muted = true; if (isFinite(x.duration) && x.duration > 0) x.currentTime = x.duration; } } } catch (e) {}
            if (mine) d.set.call(this, mine);
          } });
          window.__orbitMineMeta = () => { if (mine) d.set.call(navigator.mediaSession, mine); };
          window.orbitMeta = m => {
            try {
              const kind = /^data:/.test(m.art || '') ? 'image/jpeg' : '';
              mine = new MediaMetadata({ title: m.title || '', artist: m.artist || '', album: m.album || '', artwork: m.art ? [{ src: m.art, sizes: '640x640', ...(kind ? { type: kind } : {}) }] : [] });
              d.set.call(navigator.mediaSession, mine);
              navigator.mediaSession.playbackState = m.playing ? 'playing' : 'paused';
              if (m.duration > 0 && navigator.mediaSession.setPositionState) navigator.mediaSession.setPositionState({ duration: m.duration, position: Math.min(m.duration, Math.max(0, m.position || 0)), playbackRate: 1 });
            } catch (e) {}
          };
        }
      } catch (e) {}
    })();
    """#
}
