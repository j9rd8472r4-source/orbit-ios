import UIKit
import WebKit

@main
final class SignalPlaybackProbe: UIResponder, UIApplicationDelegate {
    var window: UIWindow?
    private let root = UIViewController()
    private let pool = WKProcessPool()
    private static let origin = "http://127.0.0.1:18357"

    func application(_ application: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        let window = UIWindow(frame: UIScreen.main.bounds)
        window.rootViewController = root
        root.view.backgroundColor = .black
        window.makeKeyAndVisible()
        self.window = window
        Task { await run() }
        return true
    }

    private func makeView(hidden: Bool) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.processPool = pool
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []
        let view = WKWebView(frame: root.view.bounds, configuration: config)
        view.alpha = hidden ? 0 : 1
        root.view.addSubview(view)
        return view
    }

    private func nap(_ milliseconds: UInt64) async {
        try? await Task.sleep(nanoseconds: milliseconds * 1_000_000)
    }

    private func until(_ deadline: TimeInterval, _ action: () async -> Bool) async -> Bool {
        while ProcessInfo.processInfo.systemUptime < deadline {
            if await action() { return true }
            await nap(30)
        }
        return false
    }

    private func load(_ view: WKWebView, name: String, media: Int) {
        let url = URL(string: "\(Self.origin)/watch?run=\(name)&delay=\(media)")!
        view.load(URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData))
    }

    private func sample(name: String, ready: Bool, partial: Bool, competitor: Bool, yieldCompetitor: Bool, iteration: Int) async {
        let watch = makeView(hidden: (ready && name == "ready") || partial)
        var background: WKWebView?
        defer {
            watch.stopLoading()
            watch.removeFromSuperview()
            background?.stopLoading()
            background?.removeFromSuperview()
        }
        let prepareAt = ProcessInfo.processInfo.systemUptime
        let media = name == "slow" ? 1800 : 400
        if competitor {
            background = makeView(hidden: true)
            if let background { load(background, name: "competing-\(name)-\(iteration)", media: 1000) }
            await nap(140)
        }
        if ready || partial { load(watch, name: "\(name)-\(iteration)", media: media) }
        if ready {
            let ok = await until(prepareAt + 8) {
                (try? await watch.evaluateJavaScript("window.buffered?.() >= 0.75")) as? Bool == true
            }
            let state = (try? await watch.evaluateJavaScript("window.probeState?.() ?? 'no-document'")) as? String ?? "unavailable"
            print("SIGNAL_BUFFER \(name) \(iteration) \(state)")
            if !ok { print("SIGNAL_PROBE \(name) \(iteration) no-ready"); fflush(stdout); return }
        } else if partial { await nap(240) }
        let tapped = ProcessInfo.processInfo.systemUptime
        if yieldCompetitor {
            background?.stopLoading()
            background?.removeFromSuperview()
            background = nil
        }
        watch.alpha = 1
        if !ready && !partial { load(watch, name: "\(name)-\(iteration)", media: media) }
        var scheduled = false
        var frame: Double?
        _ = await until(tapped + 9) {
            if !scheduled {
                scheduled = (try? await watch.evaluateJavaScript("window.begin ? (window.begin(), true) : false")) as? Bool == true
            }
            if scheduled, let ms = (try? await watch.evaluateJavaScript("window.frameEpochMs ?? null")) as? Double {
                frame = ms
                return true
            }
            return false
        }
        if let frame {
            let tapEpoch = Date().timeIntervalSince1970 * 1000 - (ProcessInfo.processInfo.systemUptime - tapped) * 1000
            print("SIGNAL_PROBE \(name) \(iteration) \(String(format: "%.1f", frame - tapEpoch)) ms")
        } else { print("SIGNAL_PROBE \(name) \(iteration) no-frame") }
        fflush(stdout)
    }

    private func run() async {
        for i in 0..<3 {
            await sample(name: "ordinary", ready: false, partial: false, competitor: false, yieldCompetitor: false, iteration: i)
            await sample(name: "ready", ready: true, partial: false, competitor: false, yieldCompetitor: false, iteration: i)
            await sample(name: "visible", ready: true, partial: false, competitor: false, yieldCompetitor: false, iteration: i)
            await sample(name: "partial", ready: false, partial: true, competitor: false, yieldCompetitor: false, iteration: i)
            await sample(name: "slow", ready: false, partial: false, competitor: false, yieldCompetitor: false, iteration: i)
            let order = i.isMultiple(of: 2) ? [false, true] : [true, false]
            for shouldYield in order {
                await sample(name: shouldYield ? "yield" : "compete", ready: false, partial: false, competitor: true, yieldCompetitor: shouldYield, iteration: i)
            }
        }
        print("SIGNAL_PROBE_DONE")
        fflush(stdout)
        exit(0)
    }
}
