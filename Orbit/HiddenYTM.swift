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
        return UserDefaults.standard.bool(forKey: enabledKey)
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
    }

    var onState: ((State) -> Void)?
    var onRemote: ((String) -> Void)?   // "next" / "previous" from the site's media session (lock screen, headphones)

    private var web: WKWebView?
    private var pageReady = false
    private var closeButton: UIButton?
    private var pendingId: String?
    private var rules: WKContentRuleList?

    private static let desktopUA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15"

    override init() {
        super.init()
        // Ad and tracking hosts never load (compiled once; the page waits for it, a few ms).
        WKContentRuleListStore.default().compileContentRuleList(forIdentifier: "orbit-ytm-ads", encodedContentRuleList: Self.ruleJSON) { [weak self] list, _ in
            DispatchQueue.main.async {
                self?.rules = list
                if let list, let web = self?.web { web.configuration.userContentController.add(list) }
            }
        }
        NotificationCenter.default.addObserver(self, selector: #selector(background), name: UIApplication.didEnterBackgroundNotification, object: nil)
    }

    // MARK: - Control (from Player)

    // Plays this id: inside the already-open site when its player is there (no page load), otherwise by opening the page.
    func load(_ id: String, at start: Double = 0) {
        pendingId = id
        let web = ensureWeb()
        guard pageReady else { return open(id, in: web) }
        let js = "window.__orbit ? window.__orbit.load(\(Self.quote(id)), \(start)) : 'none'"
        web.evaluateJavaScript(js) { [weak self] result, _ in
            guard let self, self.pendingId == id else { return }
            if (result as? String) != "api" { self.open(id, in: web) }
        }
    }

    // A full page load: the slow path, and the fallback when the in-page player doesn't take the id.
    func reload(_ id: String) {
        pendingId = id
        open(id, in: ensureWeb())
    }

    func play() { run("window.__orbit && window.__orbit.play()") }
    func pause() { run("window.__orbit && window.__orbit.pause()") }
    func seek(_ seconds: Double) { run("window.__orbit && window.__orbit.seek(\(seconds))") }
    func stop() { pendingId = nil; run("window.__orbit && window.__orbit.pause()") }

    private func run(_ js: String) { web?.evaluateJavaScript(js, completionHandler: nil) }

    private func open(_ id: String, in web: WKWebView) {
        pageReady = false
        var c = URLComponents(string: "https://music.youtube.com/watch")!
        c.queryItems = [URLQueryItem(name: "v", value: id)]
        web.load(URLRequest(url: c.url!))
    }

    // iOS may pause a web page's media when Orbit goes to the background. If it was playing, ask it to keep going.
    @objc private func background() {
        guard pendingId != nil else { return }
        for delay in [0.3, 1.2, 3.0] {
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
        ucc.addUserScript(WKUserScript(source: Self.script, injectionTime: .atDocumentStart, forMainFrameOnly: true))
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

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        pageReady = true
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { failedLoad(error) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { failedLoad(error) }
    private func failedLoad(_ error: Error) {
        if (error as NSError).code == NSURLErrorCancelled { return }
        guard let id = pendingId else { return }
        onState?(State(id: id, time: 0, length: 0, paused: true, ended: false, ad: false, event: "error", message: error.localizedDescription))
    }

    // The page crashed or iOS reclaimed it: start again from the song Orbit wants.
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        pageReady = false
        if let id = pendingId { open(id, in: webView) }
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
        let num: (String) -> Double = { k in
            let v = (d[k] as? NSNumber)?.doubleValue ?? 0
            return v.isFinite ? v : 0
        }
        let s = State(id: d["id"] as? String ?? "", time: num("t"), length: num("d"),
                      paused: d["paused"] as? Bool ?? true, ended: d["ended"] as? Bool ?? false, ad: d["ad"] as? Bool ?? false,
                      event: d["event"] as? String ?? "tick", message: d["message"] as? String)
        onState?(s)
    }

    private static func quote(_ s: String) -> String {
        let data = try? JSONSerialization.data(withJSONObject: [s])
        let arr = data.flatMap { String(data: $0, encoding: .utf8) } ?? "[\"\"]"
        return String(arr.dropFirst().dropLast())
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

      let wantPlay = true, adWas = false;
      const report = (event, extra) => {
        const v = video();
        post(Object.assign({
          event, id: currentId(), t: v ? v.currentTime : 0, d: v ? v.duration : 0,
          paused: v ? v.paused : true, ended: v ? v.ended : false, ad: adShowing()
        }, extra || {}));
      };

      // 3. Orbit's controls.
      window.__orbit = {
        load(id, start) {
          wantPlay = true;
          const p = player();
          if (!p || !p.loadVideoById) return 'none';
          try { p.loadVideoById({ videoId: id, startSeconds: start || 0 }); } catch (e) { return 'none'; }
          setTimeout(() => { const v = video(); if (v && v.paused && wantPlay) v.play().catch(() => {}); }, 400);
          return 'api';
        },
        play() { wantPlay = true; const v = video(); if (v) v.play().catch(e => report('error', { message: 'play: ' + e.name })); },
        pause() { wantPlay = false; const v = video(); if (v) v.pause(); },
        seek(s) { const v = video(); if (v && isFinite(s)) v.currentTime = s; },
        keepGoing() { const v = video(); if (v && wantPlay && v.paused && !v.ended) v.play().catch(() => {}); }
      };

      // 4. What the <video> does, to Orbit (media events don't bubble, so they're caught on the way down).
      for (const t of ['playing', 'pause', 'ended', 'error', 'waiting', 'loadedmetadata']) {
        document.addEventListener(t, e => { if (e.target && e.target.tagName === 'VIDEO') report(t, t === 'error' && e.target.error ? { message: 'media error ' + e.target.error.code } : null); }, true);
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
          if (v.volume < 1) v.volume = 1;
        }
        if (++n % 2 === 0) report('tick');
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
        } catch (e) {}
      };
      if (navigator.mediaSession) {
        const set = navigator.mediaSession.setActionHandler.bind(navigator.mediaSession);
        navigator.mediaSession.setActionHandler = (a, h) => {
          if (a === 'nexttrack') return set(a, () => post({ remote: 'next' }));
          if (a === 'previoustrack') return set(a, () => post({ remote: 'previous' }));
          return set(a, h);
        };
      }
      document.addEventListener('DOMContentLoaded', bindSession);
    })();
    """#
}
