// Can the page hand the app a request as big as a playlist cover? The page's requests travel inside the address of an
// orbit:// request (Web/local.js net -> Orbit/WebShell.swift relay). Runs on the build Mac, in the same WebKit:
//   swift tests/bridge-size.swift
import AppKit
import WebKit

final class Check: NSObject, WKURLSchemeHandler, WKScriptMessageHandler {
    struct Req: Decodable { let url: String; let method: String?; let body: String? }
    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let url = task.request.url!
        var type = "text/html", body = Data("<!doctype html><title>x</title>".utf8)
        if url.path == "/net" {
            type = "application/json"
            let raw = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "r" }?.value
            body = Data((raw.flatMap { try? JSONDecoder().decode(Req.self, from: Data($0.utf8)) }?.body ?? "unreadable").utf8)
        }
        task.didReceive(HTTPURLResponse(url: url, statusCode: 200, httpVersion: "HTTP/1.1", headerFields: ["Content-Type": type])!)
        task.didReceive(body)
        task.didFinish()
    }
    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {}
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        print(m.body)
        exit((m.body as? String)?.hasPrefix("OK") == true ? 0 : 1)
    }
}

let check = Check(), config = WKWebViewConfiguration()
config.setURLSchemeHandler(check, forURLScheme: "orbit")
config.userContentController.add(check, name: "done")
config.userContentController.addUserScript(WKUserScript(source: """
(async () => {
  try {
    const seen = [];
    for (const n of [1e5, 4e5, 5.2e5, 1.5e6]) {
      const body = JSON.stringify({ name: 'syncApply', args: [[{ op: 'plCover', cover: 'data:image/jpeg;base64,' + 'aB3+/9Zx'.repeat(n / 8) }]] });
      const r = await fetch(`net?r=${encodeURIComponent(JSON.stringify({ url: 'http://192.168.1.2/api/call', method: 'POST', body }))}`);
      if (await r.text() !== body) throw new Error(`${n} characters came through changed`);
      seen.push(n);
    }
    webkit.messageHandlers.done.postMessage('OK: ' + seen.join(', ') + ' characters came through unchanged');
  } catch (e) { webkit.messageHandlers.done.postMessage('FAILED: ' + e); }
})();
""", injectionTime: .atDocumentEnd, forMainFrameOnly: true))
let app = NSApplication.shared
let view = WKWebView(frame: .init(x: 0, y: 0, width: 300, height: 300), configuration: config)
view.load(URLRequest(url: URL(string: "orbit://app/index.html")!))
DispatchQueue.main.asyncAfter(deadline: .now() + 60) { print("FAILED: no answer in 60 s"); exit(1) }
app.run()
