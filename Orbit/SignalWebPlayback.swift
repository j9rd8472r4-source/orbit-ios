#if SIGNAL
import UIKit
import WebKit

/// Owns the playback document. The bundled Signal page continues to own the watch screen and library.
final class SignalWebPlayback: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
    private let world = WKContentWorld.world(name: "SignalWebPlayback")
    private let chrome = VideoView(frame: .zero)
    private let viewport = UIView()
    private let pictureBounds = UIView()
    private let controlsTouchSurface = UIView()
    private let loadingCover = UIView()
    private let returnToSignal = UIButton(type: .system)
    private let haptic = UIImpactFeedbackGenerator(style: .light)
    private let pageSize = CGSize(width: 1024, height: 900)
    private var view: WKWebView?
    private var crop: CGRect?
    private var selectedID: String?
    private var navigation: WKNavigation?
    private var requestedAt = 0.0
    private var resumeAt = 0.0
    private var restricted = false
    private var pinned = false
    private var segments: [[String: Any]] = []
    private var rect = CGRect.zero
    private var mode: VideoPlayer.Mode = .hidden
    private var miniCorner = CGPoint(x: 1, y: 1)
    private var inFullscreen = false
    private var signalFullscreen = false
    private var providerControls = true
    private var providerRequested = false
    private var adPlaying = false
    private var autoplay = true
    private var position = 0.0, duration = 0.0
    private var playing = false
    private var milestones: [String: Int] = [:]
    private var attemptAt = 0.0
    private var firstPicture = false
    private var waitingAt: Double?
    private var stallLogs = 0
    var receive: (([String: Any]) -> Void)?
    var report: ((String, [String: Any]) -> Void)?

    override init() {
        super.init()
        viewport.backgroundColor = .black
        viewport.clipsToBounds = true
        pictureBounds.clipsToBounds = true
        chrome.installWebSurface(viewport)
        controlsTouchSurface.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        loadingCover.backgroundColor = .black
        loadingCover.isUserInteractionEnabled = false
        loadingCover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        var button = UIButton.Configuration.filled()
        button.image = UIImage(systemName: "arrow.uturn.backward")
        button.baseBackgroundColor = UIColor.black.withAlphaComponent(0.78)
        button.baseForegroundColor = .white
        returnToSignal.configuration = button
        returnToSignal.accessibilityLabel = "Return to Signal playback controls"
        returnToSignal.frame = CGRect(x: 8, y: 8, width: 44, height: 44)
        returnToSignal.addAction(UIAction { [weak self] _ in self?.useProviderControls(false) }, for: .touchUpInside)
        chrome.onWebLayout = { [weak self] in self?.positionSurface() }
        chrome.miniTarget = { [weak self] in self?.miniFrame() ?? .zero }
        chrome.onAction = { [weak self] in self?.handle($0) }
    }

    func layout(_ mode: VideoPlayer.Mode, in rect: CGRect) {
        let animate = !signalFullscreen && self.mode != mode && (self.mode == .mini || mode == .mini) && chrome.window != nil
        self.mode = mode
        self.rect = rect
        if mode == .hidden && signalFullscreen { setSignalFullscreen(false) }
        placeChrome(animated: animate)
    }

    private func placeChrome(animated: Bool = false) {
        guard selectedID != nil, mode != .hidden, rect.width > 10, rect.height > 10 else {
            if !pinned && !inFullscreen { chrome.isHidden = true }
            return
        }
        chrome.isHidden = false
        let frame: CGRect
        if signalFullscreen, let host = chrome.superview {
            chrome.style = .full
            chrome.fullInsets = host.safeAreaInsets
            frame = host.bounds
        } else {
            chrome.fullInsets = nil
            switch mode {
            case .watch: chrome.style = .inline
            case .short: chrome.style = .short
            case .mini: chrome.style = .mini
            case .hidden: return
            }
            frame = mode == .mini ? miniFrame() : rect
        }
        let place = {
            if self.chrome.frame != frame, !self.chrome.dragging {
                self.chrome.transform = .identity
                self.chrome.frame = frame
            }
            self.chrome.setNeedsLayout()
            if animated { self.chrome.layoutIfNeeded() }
        }
        if animated, !UIAccessibility.isReduceMotionEnabled {
            UIView.animate(withDuration: 0.33, delay: 0, usingSpringWithDamping: 0.86,
                           initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState], animations: place)
        } else {
            place()
        }
    }

    private func setSignalFullscreen(_ on: Bool) {
        guard on != signalFullscreen, let host = chrome.superview else { return }
        signalFullscreen = on
        chrome.showControls(true)
        if on { host.bringSubviewToFront(chrome) }
        placeChrome(animated: true)
        if UIDevice.current.userInterfaceIdiom != .pad {
            OrbitAppDelegate.allowLandscape(on)
            if on, let scene = host.window?.windowScene {
                // A denied rotation leaves the same full-window player usable in portrait.
                let side: UIInterfaceOrientationMask = UIDevice.current.orientation == .landscapeRight ? .landscapeLeft : .landscapeRight
                scene.requestGeometryUpdate(.iOS(interfaceOrientations: side))
            }
        }
    }

    func hostDidLayout() {
        if signalFullscreen { placeChrome() }
    }

    private func miniFrame() -> CGRect {
        guard let host = chrome.superview else { return .zero }
        let width = min(176, host.bounds.width * 0.42)
        let height = width * 9 / 16
        let insets = host.safeAreaInsets
        let bottom = min(host.bounds.height - insets.bottom - VideoPlayer.miniLift, mode == .mini ? rect.maxY : .infinity)
        return CGRect(x: miniCorner.x == 0 ? 8 : host.bounds.width - width - 8,
                      y: miniCorner.y == 0 ? insets.top + 8 : bottom - height,
                      width: width, height: height)
    }

    func open(_ id: String, resume: Double, title: String, channel: String, autoplay: Bool, in parent: WKWebView) {
        guard id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { return }
        resumeAt = resume.isFinite ? max(0, resume) : 0
        guard let view = begin(id, title: title, channel: channel, autoplay: autoplay, in: parent) else { return }
        var url = URLComponents(string: "https://www.youtube.com/watch")!
        url.queryItems = [URLQueryItem(name: "v", value: id)]
        if resumeAt >= 1 { url.queryItems?.append(URLQueryItem(name: "t", value: "\(Int(min(resumeAt, 604800)))s")) }
        navigation = view.load(URLRequest(url: url.url!))
    }

    private func begin(_ id: String, title: String, channel: String, autoplay: Bool, in parent: WKWebView) -> WKWebView? {
        guard let host = parent.superview, let web = view ?? makeView() else { return nil }
        if chrome.superview !== host { host.addSubview(chrome) }
        (host as? SignalPlaybackHost)?.onLayout = { [weak self] in self?.hostDidLayout() }
        requestedAt = Date().timeIntervalSince1970 * 1000
        attemptAt = ProcessInfo.processInfo.systemUptime
        milestones.removeAll(keepingCapacity: true)
        firstPicture = false
        waitingAt = nil
        stallLogs = 0
        setSignalFullscreen(false)
        selectedID = id
        restricted = false
        pinned = false
        inFullscreen = false
        adPlaying = false
        providerRequested = false
        loadingCover.isHidden = false
        segments = []
        crop = nil
        position = 0
        duration = 0
        playing = false
        web.stopLoading()
        chrome.setPip(false)
        chrome.setTitle(title, channel: channel)
        chrome.setChapters([])
        chrome.setHeat([], [])
        setAutoplay(autoplay)
        chrome.update(position: 0, duration: 0, playing: false, buffering: false)
        preferProviderControls(true)
        placeChrome()
        positionSurface()
        return web
    }

    private func positionSurface() {
        guard let web = view, !inFullscreen, !pinned,
              viewport.bounds.width > 0, viewport.bounds.height > 0 else { return }
        let picture = crop ?? CGRect(x: 0, y: 65, width: 872, height: 490)
        let scale = min(viewport.bounds.width / picture.width, viewport.bounds.height / picture.height)
        let displayed = CGSize(width: picture.width * scale, height: picture.height * scale)
        pictureBounds.frame = CGRect(x: viewport.bounds.midX - displayed.width / 2,
                                     y: viewport.bounds.midY - displayed.height / 2,
                                     width: displayed.width, height: displayed.height)
        web.transform = CGAffineTransform(scaleX: scale, y: scale)
        web.center = CGPoint(x: pictureBounds.bounds.midX + (pageSize.width / 2 - picture.midX) * scale,
                             y: pictureBounds.bounds.midY + (pageSize.height / 2 - picture.midY) * scale)
    }

    private func preferProviderControls(_ on: Bool) {
        providerControls = on
        let providerTakesTouches = on || adPlaying
        controlsTouchSurface.isHidden = providerTakesTouches
        chrome.showProviderControls(providerTakesTouches)
        returnToSignal.isHidden = !providerRequested || adPlaying
    }

    private func useProviderControls(_ on: Bool) {
        providerRequested = on
        preferProviderControls(on || !firstPicture)
        command("provider", value: on ? 1 : 0)
    }

    func close() {
        if pinned { command("pip") }
        if inFullscreen { command("fullscreen") }
        setSignalFullscreen(false)
        selectedID = nil
        navigation = nil
        pinned = false
        view?.stopLoading()
        chrome.isHidden = true
        view?.loadHTMLString("<!doctype html><meta name=color-scheme content=dark><body style='background:#000'>", baseURL: nil)
    }

    func command(_ command: String, value: Double = 0) {
        guard !restricted, let id = selectedID, value.isFinite, let view else { return }
        view.callAsyncJavaScript("return window.signalPlayback?.(id, action, value) === true",
          arguments: ["id": id, "action": command, "value": value], in: nil, in: world) { [weak self] result in
            if (try? result.get() as? Bool) != true, self?.selectedID == id {
                if ["pip", "fullscreen", "captions"].contains(command) { self?.useProviderControls(true) }
                if command == "provider" { return }
                self?.receive?(["state": "command", "action": command])
            }
        }
    }

    func setSegments(_ rows: [[String: Any]]) {
        segments = rows
        guard !restricted, let id = selectedID, let view else { return }
        view.callAsyncJavaScript("return window.signalPlayback?.(id, 'segments', rows)",
          arguments: ["id": id, "rows": rows], in: nil, in: world, completionHandler: nil)
    }

    private func makeView() -> WKWebView? {
        guard let url = Bundle.main.url(forResource: "signal-playback", withExtension: "js", subdirectory: "Web"),
              let script = try? String(contentsOf: url, encoding: .utf8) else {
            receive?(["state": "error", "code": -5]); return nil
        }
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .default()
        config.defaultWebpagePreferences.preferredContentMode = .desktop
        config.allowsInlineMediaPlayback = true
        config.allowsPictureInPictureMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        if #available(iOS 16.4, *) { config.preferences.isElementFullscreenEnabled = true }
        config.userContentController.add(WeakMessages(self), contentWorld: world, name: "signalPlayback")
        config.userContentController.addUserScript(WKUserScript(source: script, injectionTime: .atDocumentStart, forMainFrameOnly: true, in: world))
        let web = WKWebView(frame: CGRect(origin: .zero, size: pageSize), configuration: config)
        web.navigationDelegate = self
        web.isOpaque = true
        web.backgroundColor = .black
        web.underPageBackgroundColor = .black
        web.overrideUserInterfaceStyle = .dark
        web.scrollView.backgroundColor = .black
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.scrollView.isScrollEnabled = false
        viewport.addSubview(pictureBounds)
        pictureBounds.addSubview(web)
        loadingCover.frame = viewport.bounds
        viewport.addSubview(loadingCover)
        controlsTouchSurface.frame = viewport.bounds
        viewport.addSubview(controlsTouchSurface)
        viewport.addSubview(returnToSignal)
        view = web
        return web
    }

    func setAutoplay(_ on: Bool) {
        autoplay = on
        chrome.setAutoplay(on)
    }

    func setChapters(_ chapters: [(String, Double)]) { chrome.setChapters(chapters) }
    func setHeat(_ heat: [Double], _ marks: [VideoPlayer.Replayed]) { chrome.setHeat(heat, marks) }
    func showMore(_ sections: [MoreVideosView.Section]) { if signalFullscreen { chrome.showMore(sections) } }

    private func handle(_ action: VideoView.Action) {
        switch action {
        case .toggle, .next, .previous, .fullScreen, .minimise, .expand, .seekBy, .autoplay: haptic.impactOccurred()
        default: break
        }
        switch action {
        case .toggle: command("toggle")
        case .seekBy(let value): command("skip", value: value)
        case .seekTo(let value): command("seek", value: value)
        case .hold(let on): command("hold", value: on ? 1 : 0)
        case .fullScreen:
            if !pinned { setSignalFullscreen(!signalFullscreen) }
        case .captions: command("captions")
        case .previous:
            if position > 3 { command("seek") } else { report?("previous", [:]) }
        case .next: report?("next", [:])
        case .minimise:
            if signalFullscreen { setSignalFullscreen(false) }
            else { report?("minimise", [:]) }
        case .expand: report?("expand", [:])
        case .close: report?("closeRequested", [:])
        case .dragProgress(let value): report?("drag", ["p": value])
        case .miniMoved(let frame):
            guard let host = chrome.superview else { return }
            miniCorner = CGPoint(x: frame.midX < host.bounds.midX ? 0 : 1, y: frame.midY < host.bounds.midY ? 0 : 1)
            UIView.animate(withDuration: 0.32, delay: 0, usingSpringWithDamping: 0.86,
                           initialSpringVelocity: 0, options: [.allowUserInteraction, .beginFromCurrentState]) {
                self.chrome.frame = self.miniFrame()
            }
        case .autoplay: setAutoplay(!autoplay); report?("autoplay", ["on": autoplay])
        case .settings:
            let sheet = UIAlertController(title: "Playback", message: nil, preferredStyle: .actionSheet)
            sheet.addAction(UIAlertAction(title: "Picture in Picture", style: .default) { [weak self] _ in self?.command("pip") })
            sheet.addAction(UIAlertAction(title: "YouTube player controls", style: .default) { [weak self] _ in self?.useProviderControls(true) })
            sheet.addAction(UIAlertAction(title: "Cancel", style: .cancel))
            sheet.popoverPresentationController?.sourceView = chrome
            sheet.popoverPresentationController?.sourceRect = chrome.bounds
            presentOnTop(sheet)
        case .share: report?("action", ["action": "share"])
        case .comments: setSignalFullscreen(false); report?("action", ["action": "comments"])
        case .save: report?("action", ["action": "save"])
        case .rate: report?("action", ["action": "rate"])
        case .dislike: report?("action", ["action": "dislike"])
        case .upNext:
            if signalFullscreen { report?("moreVideos", [:]) }
            else { report?("action", ["action": "upNext"]) }
        case .chapters: setSignalFullscreen(false); report?("action", ["action": "chapters"])
        case .pick(let id): chrome.hideMore(); report?("pick", ["pick": id])
        case .openYouTube: report?("openYouTube", [:])
        case .scrub, .segmentSkip, .segmentKeep, .segmentUndo, .goLive: break
        }
    }

    private func stop(_ code: Int) {
        guard selectedID != nil, !restricted else { return }
        restricted = true
        view?.stopLoading()
        receive?(["state": "error", "code": code, "stages": milestones, "ms": attemptMS])
    }

    private var attemptMS: Int { Int((ProcessInfo.processInfo.systemUptime - attemptAt) * 1000) }
    private func record(_ stage: String) {
        if milestones[stage] == nil { milestones[stage] = attemptMS }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !restricted, message.webView === view, message.frameInfo.isMainFrame,
              acceptsMessage(from: message.frameInfo),
              let data = message.body as? [String: Any], let id = data["id"] as? String, id == selectedID,
              let document = data["document"] as? Double, document >= requestedAt - 2,
              let state = data["state"] as? String else { return }
        if state == "restriction" { stop(401); return }
        if state == "geometry" {
            let width = data["width"] as? Double ?? 0
            let height = data["height"] as? Double ?? 0
            let x = data["x"] as? Double ?? 0
            let y = data["y"] as? Double ?? 0
            let pageWidth = data["pageWidth"] as? Double ?? 0
            guard [x, y, width, height, pageWidth].allSatisfy(\.isFinite),
                  width >= 64, height >= 36, pageWidth >= 200 else { return }
            let scale = pageSize.width / pageWidth
            crop = CGRect(x: x * scale, y: y * scale, width: width * scale, height: height * scale)
            positionSurface()
            record("geometry")
            loadingCover.isHidden = true
            return
        }
        if state == "metadata" || state == "ready" || state == "playing" { record(state) }
        if state == "error" { stop((data["code"] as? NSNumber)?.intValue ?? -1); return }
        if state == "ready", !segments.isEmpty { setSegments(segments) }
        if state == "ad" {
            adPlaying = data["on"] as? Bool ?? false
            if adPlaying { waitingAt = nil }
            preferProviderControls(providerControls)
            return
        }
        if state == "fullscreen" {
            inFullscreen = data["on"] as? Bool ?? false
            if !inFullscreen { placeChrome(); positionSurface() }
            return
        }
        if state == "pip" {
            pinned = data["on"] as? Bool ?? false
            chrome.setPip(pinned)
            if pinned { setSignalFullscreen(false) }
            if !pinned { placeChrome(); positionSurface() }
        }
        if state == "frame" {
            firstPicture = true
            record("frame")
            preferProviderControls(providerRequested)
            var sample = data
            sample["stages"] = milestones
            receive?(sample)
            #if DEBUG
            if fixture != nil, ProcessInfo.processInfo.environment["SIGNAL_RENDER_FULLSCREEN"] == "1" {
                setSignalFullscreen(true)
            }
            #endif
            return
        }
        if state == "skipped", let from = data["from"] as? Double, let to = data["to"] as? Double,
           from.isFinite, to.isFinite, to > from, to - from < 604800 {
            chrome.showSkipped(seconds: Int(to - from), from: from, to: to, duration: duration)
        }
        if ["playing", "paused", "buffering", "progress", "ended"].contains(state) {
            if state == "buffering", firstPicture, playing, !adPlaying, waitingAt == nil,
               UIApplication.shared.applicationState == .active || pinned {
                waitingAt = ProcessInfo.processInfo.systemUptime
            } else if let at = waitingAt, state == "playing" || state == "paused" || state == "ended" {
                waitingAt = nil
                let duration = Int((ProcessInfo.processInfo.systemUptime - at) * 1000)
                if state == "playing", duration >= 1000, stallLogs < 3 {
                    stallLogs += 1
                    receive?(["state": "stall", "ms": duration])
                }
            }
            if let value = data["position"] as? Double, value.isFinite { position = value }
            if let value = data["duration"] as? Double, value.isFinite { duration = value }
            if state == "playing" || state == "progress" { playing = true }
            if state == "paused" || state == "ended" { playing = false }
            chrome.update(position: position, duration: duration, playing: playing, buffering: state == "buffering")
        }
        if state == "seekable", resumeAt > 0, let at = data["position"] as? Double {
            let resume = resumeAt
            resumeAt = 0
            if abs(at - resume) > 3 { command("seek", value: resume) }
        }
        receive?(data)
    }

    private func acceptsMessage(from frame: WKFrameInfo) -> Bool {
        #if DEBUG
        if let fixture, frame.request.url == fixture { return true }
        #endif
        return frame.securityOrigin.protocol == "https" && ["www.youtube.com", "m.youtube.com"].contains(frame.securityOrigin.host)
    }

    #if DEBUG
    private var fixture: URL?
    func openFixture(_ url: URL, in parent: WKWebView) {
        fixture = url
        parent.superview?.layoutIfNeeded()
        layout(.watch, in: CGRect(x: 0, y: 80, width: 390, height: 220))
        if let web = begin("Fixture0001", title: "Video render fixture", channel: "Signal", autoplay: false, in: parent) {
            navigation = web.loadFileURL(url, allowingReadAccessTo: url.deletingLastPathComponent())
        }
    }
    #endif

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame != false, let url = action.request.url else { return decisionHandler(.allow) }
        #if DEBUG
        if url == fixture { return decisionHandler(.allow) }
        #endif
        if selectedID == nil, url.scheme == "about" { return decisionHandler(.allow) }
        if url.scheme == "https", ["www.youtube.com", "m.youtube.com"].contains(url.host ?? ""), url.path == "/watch",
           URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "v" })?.value == selectedID, !restricted {
            return decisionHandler(.allow)
        }
        decisionHandler(.cancel)
        if url.host == "consent.youtube.com" || url.host == "accounts.google.com" { stop(401) }
        else if action.navigationType == .linkActivated && url.scheme == "https" { UIApplication.shared.open(url) }
    }

    func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse, decisionHandler: @escaping (WKNavigationResponsePolicy) -> Void) {
        if response.isForMainFrame, selectedID != nil { record("response") }
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, [401, 403, 429].contains(http.statusCode) {
            decisionHandler(.cancel); stop(http.statusCode); return
        }
        decisionHandler(.allow)
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        if let navigation, navigation === self.navigation { record("commit") }
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        if let navigation, self.navigation === navigation, (error as NSError).code != NSURLErrorCancelled { stop(-1) }
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        self.webView(webView, didFail: navigation, withError: error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { stop(-1) }

    private final class WeakMessages: NSObject, WKScriptMessageHandler {
        weak var owner: SignalWebPlayback?
        init(_ owner: SignalWebPlayback) { self.owner = owner }
        func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
            owner?.userContentController(controller, didReceive: message)
        }
    }
}
#endif
