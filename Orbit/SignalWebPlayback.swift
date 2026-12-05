#if SIGNAL
import UIKit
import WebKit

/// Owns the playback document. The bundled Signal page continues to own the watch screen and library.
final class SignalWebPlayback: NSObject, WKNavigationDelegate, WKScriptMessageHandler, UIGestureRecognizerDelegate {
    private let world = WKContentWorld.world(name: "SignalWebPlayback")
    private weak var parent: WKWebView?
    private var view: WKWebView?
    private var selectedID: String?
    private var navigation: WKNavigation?
    private var requestedAt = 0.0
    private var resumeAt = 0.0
    private var restricted = false
    private var pinned = false
    private var segments: [[String: Any]] = []
    private var rect = CGRect.zero
    var receive: (([String: Any]) -> Void)?

    func layout(_ mode: VideoPlayer.Mode, in rect: CGRect) {
        guard mode != .hidden, rect.width > 10, rect.height > 10 else {
            if !pinned { view?.isHidden = true }
            return
        }
        self.rect = rect
        view?.frame = rect
        view?.isHidden = selectedID == nil
    }

    func open(_ id: String, resume: Double, in parent: WKWebView) {
        guard id.range(of: #"^[A-Za-z0-9_-]{11}$"#, options: .regularExpression) != nil else { return }
        if let old = view, self.parent !== parent { old.removeFromSuperview(); view = nil }
        guard let view = view ?? makeView(in: parent) else { return }
        requestedAt = Date().timeIntervalSince1970 * 1000
        resumeAt = resume.isFinite ? max(0, resume) : 0
        restricted = false
        selectedID = id
        segments = []
        view.stopLoading()
        view.isHidden = false
        var url = URLComponents(string: "https://www.youtube.com/watch")!
        url.queryItems = [URLQueryItem(name: "v", value: id)]
        if resumeAt >= 1 { url.queryItems?.append(URLQueryItem(name: "t", value: "\(Int(min(resumeAt, 604800)))s")) }
        navigation = view.load(URLRequest(url: url.url!))
    }

    func close() {
        selectedID = nil
        navigation = nil
        pinned = false
        view?.stopLoading()
        view?.isHidden = true
        view?.loadHTMLString("<!doctype html><title></title>", baseURL: nil)
    }

    func command(_ command: String, value: Double = 0) {
        guard !restricted, let id = selectedID, value.isFinite, let view else { return }
        view.callAsyncJavaScript("return window.signalPlayback?.(id, action, value) === true",
          arguments: ["id": id, "action": command, "value": value], in: nil, in: world) { [weak self] result in
            if (try? result.get() as? Bool) != true, self?.selectedID == id {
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

    private func makeView(in parent: WKWebView) -> WKWebView? {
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
        let web = WKWebView(frame: rect, configuration: config)
        web.navigationDelegate = self
        web.isOpaque = false
        web.backgroundColor = .black
        web.scrollView.isScrollEnabled = false
        web.tag = PageView.floatTag
        // Two-finger taps are handled by UIKit without replacing YouTube's single-finger controls.
        let gesture = UITapGestureRecognizer(target: self, action: #selector(seekGesture(_:)))
        gesture.numberOfTouchesRequired = 2
        gesture.cancelsTouchesInView = false
        gesture.delegate = self
        web.addGestureRecognizer(gesture)
        parent.addSubview(web)
        self.parent = parent
        view = web
        return web
    }

    @objc private func seekGesture(_ gesture: UITapGestureRecognizer) {
        guard let view else { return }
        command("skip", value: gesture.location(in: view).x < view.bounds.midX ? -10 : 10)
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    private func stop(_ code: Int) {
        guard selectedID != nil, !restricted else { return }
        restricted = true
        view?.stopLoading()
        receive?(["state": "error", "code": code])
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard !restricted, message.webView === view, message.frameInfo.isMainFrame,
              ["www.youtube.com", "m.youtube.com"].contains(message.frameInfo.securityOrigin.host),
              let data = message.body as? [String: Any], let id = data["id"] as? String, id == selectedID,
              let document = data["document"] as? Double, document >= requestedAt - 2,
              let state = data["state"] as? String else { return }
        if state == "restriction" { stop(401); return }
        if state == "ready", !segments.isEmpty { setSegments(segments) }
        if state == "pip" { pinned = data["on"] as? Bool ?? false }
        if state == "seekable", resumeAt > 0, let at = data["position"] as? Double {
            let resume = resumeAt
            resumeAt = 0
            if abs(at - resume) > 3 { command("seek", value: resume) }
        }
        receive?(data)
    }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard action.targetFrame?.isMainFrame != false, let url = action.request.url else { return decisionHandler(.allow) }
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
        if response.isForMainFrame, let http = response.response as? HTTPURLResponse, [401, 403, 429].contains(http.statusCode) {
            decisionHandler(.cancel); stop(http.statusCode); return
        }
        decisionHandler(.allow)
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
