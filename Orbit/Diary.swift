#if !SIGNAL && !VIDEOS
import AVFoundation
import MetricKit
import UIKit
import WebKit

// What happened in Orbit, so a problem on the phone can be found without the phone: one short line per event, in a file, so it is
// still there after a crash. Nothing is ever sent: Settings > App > Copy everything for Claude puts it on the clipboard.
// The page adds its own lines (Web side: probe.js): errors, taps and how fast they were answered, pictures that didn't load.
final class Diary: NSObject, MXMetricManagerSubscriber {
    static let shared = Diary()
    private static let q = DispatchQueue(label: "orbit.diary", qos: .utility)
    private let dir: URL, now: URL, before: URL, crashes: URL
    private var handle: FileHandle?, size = 0
    private var recent: [(at: Date, line: String)] = []      // the last minutes, for Mark this moment
    private(set) var closedOnScreen = false                  // last time it ended while it was in front of you
    private var began = false

    private override init() {
        dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Diary", isDirectory: true)
        now = dir.appendingPathComponent("now.log"); before = dir.appendingPathComponent("before.log"); crashes = dir.appendingPathComponent("crashes.log")
        super.init()
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var v = URLResourceValues(); v.isExcludedFromBackup = true; var d = dir; try? d.setResourceValues(v)
        try? FileManager.default.removeItem(at: before); try? FileManager.default.moveItem(at: now, to: before)
        open()
    }
    private func open() { FileManager.default.createFile(atPath: now.path, contents: nil, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication]); handle = try? FileHandle(forWritingTo: now); size = 0 }

    /// At launch: what the phone itself reports.
    func start() {
        guard !began else { return }; began = true
        closedOnScreen = UserDefaults.standard.bool(forKey: "diary.front")
        note("app", "opened \(Diary.version), iOS \(UIDevice.current.systemVersion), \(Diary.model)\(closedOnScreen ? ", after it ended while on screen" : "")")
        MXMetricManager.shared.add(self)
        let c = NotificationCenter.default
        func on(_ n: Notification.Name, _ f: @escaping (Notification) -> Void) { c.addObserver(forName: n, object: nil, queue: .main, using: f) }
        on(UIApplication.didBecomeActiveNotification) { _ in UserDefaults.standard.set(true, forKey: "diary.front"); self.note("app", "in front, \(Bridge.footprintMB()) MB") }
        on(UIApplication.willResignActiveNotification) { _ in UserDefaults.standard.set(false, forKey: "diary.front"); self.note("app", "left") }
        on(UIApplication.didEnterBackgroundNotification) { _ in self.note("app", "in the background") }
        on(UIApplication.willTerminateNotification) { _ in UserDefaults.standard.set(false, forKey: "diary.front"); self.note("app", "closed") }
        on(UIApplication.didReceiveMemoryWarningNotification) { _ in self.note("memory", "iOS asked for memory back, \(Bridge.footprintMB()) MB in use") }
        on(UIApplication.userDidTakeScreenshotNotification) { _ in self.note("app", "screenshot taken") }
        on(ProcessInfo.thermalStateDidChangeNotification) { _ in self.note("heat", Diary.heat) }
        on(.NSProcessInfoPowerStateDidChange) { _ in self.note("power", ProcessInfo.processInfo.isLowPowerModeEnabled ? "Low Power Mode on" : "Low Power Mode off") }
        on(AVAudioSession.routeChangeNotification) { _ in self.note("sound", "goes to " + (AVAudioSession.sharedInstance().currentRoute.outputs.first?.portType.rawValue ?? "nothing")) }
    }

    static func note(_ kind: String, _ text: String) { shared.note(kind, text) }
    func note(_ kind: String, _ text: String) {
        let at = Date(), clean = Redact.clean(String(text.prefix(700))).replacingOccurrences(of: "\n", with: " / ")
        Diary.q.async { [self] in
            let line = "\(Diary.clock.string(from: at)) \(kind): \(clean)"
            recent.append((at, line)); if recent.count > 800 { recent.removeFirst(recent.count - 600) }
            if size > 600_000 { try? handle?.close(); try? FileManager.default.removeItem(at: before); try? FileManager.default.moveItem(at: now, to: before); open() }
            let d = Data((line + "\n").utf8); try? handle?.write(contentsOf: d); size += d.count
        }
    }
    private static let clock: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "HH:mm:ss.SSS"; return f }()
    /// The lines of the last seconds.
    func last(_ seconds: Double) -> String { Diary.q.sync { let from = Date().addingTimeInterval(-seconds); return recent.filter { $0.at >= from }.map(\.line).joined(separator: "\n") } }
    private func tail(_ f: URL, _ most: Int) -> String {
        guard let d = try? Data(contentsOf: f), !d.isEmpty else { return "" }
        let s = String(decoding: d.suffix(most), as: UTF8.self)
        return d.count > most ? "(older lines left out)\n" + (s.split(separator: "\n", maxSplits: 1, omittingEmptySubsequences: true).last.map(String.init) ?? s) : s
    }

    // MARK: crashes and hangs, as iOS reports them (usually at the next launch)
    func didReceive(_ payloads: [MXDiagnosticPayload]) {
        for p in payloads {
            for c in p.crashDiagnostics ?? [] { keep("CRASH \(c.terminationReason ?? "") type \(c.exceptionType ?? 0) code \(c.exceptionCode ?? 0) signal \(c.signal ?? 0), \(c.metaData.applicationBuildVersion) on \(c.metaData.osVersion)", c.callStackTree) }
            for h in p.hangDiagnostics ?? [] { keep(String(format: "HANG %.1f s", h.hangDuration.converted(to: .seconds).value), h.callStackTree) }
        }
    }
    func didReceive(_ payloads: [MXMetricPayload]) {}
    private func keep(_ head: String, _ tree: MXCallStackTree) {
        // the first frames of the thread that failed: "Orbit+123456", enough to find the line
        var frames = [String]()
        func walk(_ any: Any) {
            guard frames.count < 24 else { return }
            if let d = any as? [String: Any] {
                if let n = d["binaryName"] as? String, let o = d["offsetIntoBinaryTextSegment"] as? NSNumber { frames.append("\(n)+\(o)") }
                for k in ["callStackRootFrames", "subFrames"] { if let l = d[k] as? [Any] { l.forEach(walk) } }
            }
        }
        let root = (try? JSONSerialization.jsonObject(with: tree.jsonRepresentation())) as? [String: Any], stacks = root?["callStacks"] as? [[String: Any]] ?? []
        if let s = stacks.first(where: { ($0["threadAttributed"] as? Bool) == true }) ?? stacks.first { walk(s) }
        let text = "\(ISO8601DateFormatter().string(from: Date())) \(head)\n  \(frames.joined(separator: " < "))\n"
        Diary.q.async { [self] in
            let old = (try? String(contentsOf: crashes, encoding: .utf8)) ?? ""
            try? String((old + text).suffix(20_000)).write(to: crashes, atomically: true, encoding: .utf8)
        }
    }

    // MARK: the whole report

    static var version: String {
        let i = Bundle.main.infoDictionary ?? [:]
        return "\(i["CFBundleDisplayName"] as? String ?? "Orbit") \(i["CFBundleShortVersionString"] as? String ?? "?") (\(i["CFBundleVersion"] as? String ?? "?"))"
    }
    static var model: String { var u = utsname(); uname(&u); return withUnsafeBytes(of: &u.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) } }
    static var heat: String { ["normal", "warm", "hot", "too hot"][min(3, max(0, ProcessInfo.processInfo.thermalState.rawValue))] }
    static func size(of dir: URL) -> Int64 {
        var n: Int64 = 0
        guard let all = FileManager.default.enumerator(at: dir, includingPropertiesForKeys: [.totalFileAllocatedSizeKey]) else { return 0 }
        for case let f as URL in all { n += Int64((try? f.resourceValues(forKeys: [.totalFileAllocatedSizeKey]).totalFileAllocatedSize) ?? 0) }
        return n
    }
    private static func mb(_ n: Int64) -> String { String(format: n > 1_000_000_000 ? "%.2f GB" : "%.1f MB", Double(n) / (n > 1_000_000_000 ? 1e9 : 1e6)) }

    @MainActor func report(_ player: Player, _ web: WKWebView?) async -> String {
        let page = await ask(web, "return window.orbitProbe ? await window.orbitProbe.report() : 'The page has no helper script.'")
        let soundLog = player.soundLog, lock = [player.lockState] + player.lockLog, timings = String(player.timingsJSON().prefix(6000)), sync = String(BackgroundSync.logJSON.suffix(1500))
        var extra = ""
        #if SPUTNIK
        extra = Sputnik.shared.report()
        #endif
        let low = ProcessInfo.processInfo.isLowPowerModeEnabled, ends = Install.expires, screen = UIScreen.main.bounds.size, tz = TimeZone.current.identifier
        let head = "\(Diary.version), \(Date().formatted(.iso8601)), \(tz)\niOS \(UIDevice.current.systemVersion) on \(Diary.model), \(Int(screen.width))x\(Int(screen.height)), heat \(Diary.heat), Low Power Mode \(low ? "on" : "off"), Reduce Motion \(UIAccessibility.isReduceMotionEnabled ? "on" : "off"), \(Bridge.footprintMB()) MB in use\(closedOnScreen ? "\nLast time it ended while it was on screen (a crash, or iOS closed it)." : "")"
        return await Task.detached(priority: .userInitiated) { [self] () -> String in
            let fm = FileManager.default, support = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0], caches = fm.urls(for: .cachesDirectory, in: .userDomainMask)[0]
            let folders = ((try? fm.contentsOfDirectory(at: support, includingPropertiesForKeys: nil)) ?? []).map { "\($0.lastPathComponent) \(Diary.mb($0.hasDirectoryPath ? Diary.size(of: $0) : Int64((try? $0.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0)))" }
            let free = (try? support.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 0
            let parts: [(String, String)] = [
                ("", head),
                ("INSTALL", ends.map { "stops opening \($0.formatted(.iso8601))" } ?? "no end date found"),
                ("STORAGE", "free on the phone \(Diary.mb(free)); " + folders.sorted().joined(separator: ", ") + "; caches \(Diary.mb(Diary.size(of: caches)))"),
                ("SPUTNIK", extra),
                ("PAGE", page),
                ("CRASHES AND HANGS, FROM iOS", self.tail(self.crashes, 6000)),
                ("PAGE STOPPED BY iOS", self.tail(caches.appendingPathComponent("webkit-terminations.log"), 1500)),
                ("SOUND", soundLog.joined(separator: "\n")),
                ("LOCK SCREEN", lock.joined(separator: "\n")),
                ("SONG STARTS", timings),
                ("LAPTOP SYNC", sync),
                ("DIARY, THIS TIME", Diary.q.sync { self.tail(self.now, 60_000) }),
                ("DIARY, THE TIME BEFORE", self.tail(self.before, 25_000)),
            ]
            return parts.filter { !$0.1.isEmpty && $0.1 != "[]" }.map { ($0.0.isEmpty ? "" : "== \($0.0)\n") + Redact.clean($0.1) }.joined(separator: "\n\n")
        }.value
    }
    /// Asks the page, but never waits longer than 4 s: the page may be the thing that is broken.
    @MainActor private func ask(_ web: WKWebView?, _ js: String) async -> String {
        guard let web else { return "no page" }
        return await withCheckedContinuation { c in
            var done = false
            func end(_ s: String) { if !done { done = true; c.resume(returning: s) } }
            web.callAsyncJavaScript(js, arguments: [:], in: nil, in: .page) { r in
                switch r { case .success(let v): end(v as? String ?? "nothing"); case .failure(let e): end("The page failed to answer: \((e as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? e.localizedDescription)") }
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + 4) { end("The page didn't answer within 4 seconds.") }
        }
    }

    /// Settings > App > Copy everything for Claude: text to paste, or a file when it is too long for a message.
    @MainActor func share(_ player: Player, _ web: WKWebView?) async -> String {
        let text = await report(player, web)
        if text.utf8.count <= 45_000 { UIPasteboard.general.string = text; return "Copied. Paste it to Claude." }
        let f = FileManager.default.temporaryDirectory.appendingPathComponent("orbit-log-\(Int(Date().timeIntervalSince1970)).txt")
        guard (try? text.write(to: f, atomically: true, encoding: .utf8)) != nil else { UIPasteboard.general.string = text; return "Copied. Paste it to Claude." }
        presentOnTop(UIActivityViewController(activityItems: [f], applicationActivities: nil))
        return "Too long to paste, so it's a file."
    }
}
#endif
