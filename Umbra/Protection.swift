import WebKit

// Website protection: a compiled WebKit content-blocking list (known ad, tracker and pop-under networks plus a few
// cosmetic ad slots), a tap tracker (so Umbra knows which pop-ups and jumps you asked for), and an invisible
// click-overlay guard. Pop-up and redirect decisions live in BrowserViewController's navigation delegate.
enum Protection {
    static let tapHandlerName = "umbraTap"
    private(set) static var ruleList: WKContentRuleList?

    static let adDomains: [String] = [
        // ad exchanges and networks
        "doubleclick.net", "googlesyndication.com", "googleadservices.com", "googletagservices.com",
        "adservice.google.com", "adnxs.com", "adsrvr.org", "advertising.com", "amazon-adsystem.com",
        "criteo.com", "criteo.net", "taboola.com", "outbrain.com", "pubmatic.com", "rubiconproject.com",
        "openx.net", "casalemedia.com", "indexww.com", "smartadserver.com", "adform.net", "yieldmo.com",
        "sharethrough.com", "triplelift.com", "33across.com", "media.net", "adroll.com", "bidswitch.net",
        "contextweb.com", "lijit.com", "sovrn.com", "teads.tv", "spotxchange.com", "spotx.tv",
        "springserve.com", "undertone.com", "zemanta.com", "mgid.com", "revcontent.com", "zedo.com",
        "adcolony.com", "applovin.com", "unityads.unity3d.com", "inmobi.com", "smaato.net", "yandexadexchange.net",
        "adsafeprotected.com", "moatads.com", "doubleverify.com", "serving-sys.com", "flashtalking.com",
        "adtech.de", "yieldlab.net", "districtm.io", "gumgum.com", "kargo.com", "nativo.com",
        "carbonads.net", "buysellads.com", "infolinks.com", "vibrantmedia.com", "adblade.com",
        // pop-under, redirect and push-spam networks
        "popads.net", "popcash.net", "propellerads.com", "propellerclick.com", "adsterra.com",
        "adsterratech.com", "exoclick.com", "exosrv.com", "exdynsrv.com", "juicyads.com", "trafficjunky.net",
        "trafficjunky.com", "adcash.com", "hilltopads.net", "clickadu.com", "onclickads.net", "onclkds.com",
        "popmyads.com", "admaven.com", "ad-maven.com", "adskeeper.co.uk", "adskeeper.com", "adspyglass.com",
        "a-ads.com", "coinzilla.com", "cointraffic.io", "galaksion.com", "richpush.co", "pushame.com",
        "realsrv.com", "tsyndicate.com", "trafficstars.com", "twinrdsrv.com", "clickaine.com",
        "bebi.com", "popunder.net", "zeropark.com", "monetag.com", "highperformanceformat.com",
        "profitablecpmrate.com", "displaycontentnetwork.com", "acint.net", "adxpansion.com",
        // trackers and analytics beacons
        "google-analytics.com", "scorecardresearch.com", "quantserve.com", "quantcount.com",
        "chartbeat.com", "chartbeat.net", "hotjar.com", "bat.bing.com", "ads-twitter.com",
        "analytics.twitter.com", "facebook.com/tr", "branch.io", "app-measurement.com", "crwdcntrl.net",
        "bluekai.com", "demdex.net", "everesttech.net", "krxd.net", "rlcdn.com", "agkn.com",
        "tapad.com", "exelator.com", "mathtag.com", "adsymptotic.com", "omtrdc.net", "newrelic.com/nr-",
        "nr-data.net", "mookie1.com", "turn.com", "bounceexchange.com", "pixel.wp.com",
    ]

    /// Ad slots that are safe to hide on every site.
    static let cosmeticSelectors = [
        "ins.adsbygoogle", ".adsbygoogle", "iframe[id^=\"google_ads_iframe\"]", "div[id^=\"div-gpt-ad\"]",
        "div[id^=\"taboola-\"]", ".trc_related_container", ".OUTBRAIN", "amp-ad", "amp-embed[type=\"taboola\"]",
        "amp-sticky-ad", "div[data-google-query-id]", "iframe[src*=\"googlesyndication.com\"]",
        "iframe[src*=\"doubleclick.net\"]", "div[id^=\"mgid_\"]", "div[class^=\"mgbox\"]",
    ]

    static var domainCount: Int { adDomains.count }

    static func rulesJSON() -> String {
        var rules: [[String: Any]] = []
        for d in adDomains {
            let pattern: String
            if d.contains("/") {
                // a host plus a path prefix
                let parts = d.split(separator: "/", maxSplits: 1).map(String.init)
                pattern = "^https?://([^/]+\\.)?" + escape(parts[0]) + "/" + escape(parts[1])
            } else {
                pattern = "^https?://([^/]+\\.)?" + escape(d) + "[:/]"
            }
            rules.append(["trigger": ["url-filter": pattern], "action": ["type": "block"]])
        }
        rules.append([
            "trigger": ["url-filter": ".*"],
            "action": ["type": "css-display-none", "selector": cosmeticSelectors.joined(separator: ", ")],
        ])
        let data = (try? JSONSerialization.data(withJSONObject: rules)) ?? Data("[]".utf8)
        return String(data: data, encoding: .utf8) ?? "[]"
    }

    private static func escape(_ s: String) -> String {
        var out = ""
        for ch in s {
            if ".+*?^$()[]{}|\\".contains(ch) { out.append("\\") }
            out.append(ch)
        }
        return out
    }

    static func prepare(_ done: @escaping () -> Void) {
        guard let store = WKContentRuleListStore.default() else { done(); return }
        store.compileContentRuleList(forIdentifier: "umbra-protection-v1", encodedContentRuleList: rulesJSON()) { list, error in
            DispatchQueue.main.async {
                if let error = error { NSLog("Umbra: content rules failed to compile: \(error)") }
                ruleList = list
                done()
            }
        }
    }

    static func apply(_ enabled: Bool, to controller: WKUserContentController) {
        guard let list = ruleList else { return }
        controller.remove(list)
        if enabled { controller.add(list) }
    }

    /// Runs in every frame: reports real taps, and lets a tap through an invisible, empty, page-sized layer.
    static let pageScript = """
    (function () {
      if (window.__umbra) return; window.__umbra = true;
      function say(m) { try { window.webkit.messageHandlers.umbraTap.postMessage(m); } catch (e) {} }
      document.addEventListener('touchstart', function () { say('tap'); }, { capture: true, passive: true });
      document.addEventListener('mousedown', function () { say('tap'); }, true);
      document.addEventListener('keydown', function () { say('tap'); }, true);
      if (window.top !== window) return;
      document.addEventListener('click', function (e) {
        var el = e.target;
        if (!el || el === document.body || el === document.documentElement || !el.getBoundingClientRect) return;
        var r = el.getBoundingClientRect();
        if (r.width * r.height < innerWidth * innerHeight * 0.5) return;
        var cs = getComputedStyle(el);
        if (cs.position !== 'fixed' && cs.position !== 'absolute') return;
        if ((el.textContent || '').trim().length > 0) return;
        if (el.querySelector && el.querySelector('img,video,iframe,canvas,svg,button,input,select,textarea')) return;
        var bg = cs.backgroundColor || '';
        var clear = (bg === 'transparent' || /rgba\\(.*,\\s*0(\\.0+)?\\)$/.test(bg)) && cs.backgroundImage === 'none';
        if (!(clear || parseFloat(cs.opacity) < 0.1)) return;
        e.preventDefault(); e.stopImmediatePropagation();
        el.style.setProperty('pointer-events', 'none', 'important');
        var under = document.elementFromPoint(e.clientX, e.clientY);
        if (under && under !== el && under.click) under.click();
        say('overlay');
      }, true);
    })();
    """
}

/// Keeps WebKit's message handler from holding the browser strongly.
final class WeakScriptHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ target: WKScriptMessageHandler) { self.target = target }
    func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
        target?.userContentController(c, didReceive: message)
    }
}

/// One browser tab: a real WebKit page plus what Umbra knows about it.
final class Tab: NSObject {
    let id = UUID()
    let isPrivate: Bool
    let webView: WKWebView
    var showingHome = true
    var pendingURL: URL?          // a restored tab loads when first shown
    var lastTap = Date.distantPast
    var blockedPopups = 0
    var blockedRedirects = 0
    var overlaysPassed = 0
    var desktopMode = false
    var observations: [NSKeyValueObservation] = []

    private static var _privateStore: WKWebsiteDataStore?
    static var privateStore: WKWebsiteDataStore {
        if let s = _privateStore { return s }
        let s = WKWebsiteDataStore.nonPersistent()
        _privateStore = s
        return s
    }
    static func resetPrivateStore() { _privateStore = nil }

    init(isPrivate: Bool, configuration: WKWebViewConfiguration) {
        self.isPrivate = isPrivate
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.allowsBackForwardNavigationGestures = true
        webView.allowsLinkPreview = true
        webView.isFindInteractionEnabled = true
        webView.backgroundColor = Palette.ink
        webView.isOpaque = false
        webView.scrollView.backgroundColor = Palette.ink
        webView.scrollView.contentInsetAdjustmentBehavior = .automatic
    }

    var userTappedRecently: Bool { Date().timeIntervalSince(lastTap) < 2.0 }

    var displayTitle: String {
        if showingHome { return "Home" }
        if let t = webView.title, !t.isEmpty { return t }
        if let u = webView.url ?? pendingURL { return Domain.display(u) }
        return "New tab"
    }

    var currentURL: URL? { webView.url ?? pendingURL }
}
