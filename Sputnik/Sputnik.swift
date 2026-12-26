#if SPUTNIK
import Combine
import UIKit
import WebKit

// Sputnik: Orbit's test copy. The same app, with four things around it that a broken design can't take away, because they are not
// part of the page: designs from the internet (DesignStore.swift), the lime frame and tag (Skin.swift), its panel (Panel.swift) and
// the check-up (CheckUp.swift). Everything here runs on the main thread, except downloads.
final class Sputnik: ObservableObject {
    static let shared = Sputnik()
    /// Goes up when the app itself learns something a design may need (Ports.swift). A design says the lowest it can run on.
    static let engine = 1
    private static let keys = ["2bV/FBqwXaKfmtpWmexo/qgOgUz7JMYYkfEmIGDzxbo="]
    /// Where the signed list and its files are. Any address is safe: what isn't signed with our key is refused.
    private static let places = ["https://raw.githubusercontent.com/j9rd8472r4-source/orbit-ios/sputnik/", "https://cdn.jsdelivr.net/gh/j9rd8472r4-source/orbit-ios@sputnik/"]

    let store: DesignStore
    let ports = Ports()
    private(set) weak var player: Player?
    private(set) weak var web: WKWebView?
    private var reload: (() -> Void)?
    private var watch: AnyCancellable?

    @Published var busy: String?                 // the design that is downloading
    @Published var part = 0.0                    // how far, 0 to 1
    @Published var said = ""                     // the last thing worth telling, shown in the panel
    @Published private(set) var checkedAt: Date?
    @Published private(set) var turn = 0         // goes up when anything in the store changed, so the panel draws again
    @Published var marks: [URL] = []
    private func changed() { turn += 1; Skin.shared.update() }

    private init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Designs", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let inside = Bundle.main.resourceURL!.appendingPathComponent("Web", isDirectory: true)
        let names = ((try? FileManager.default.contentsOfDirectory(atPath: inside.path)) ?? []).filter(DesignStore.isName)
        store = DesignStore(dir: dir, keys: Self.keys, engine: Self.engine, bundledList: names) { n in
            DesignStore.isName(n) ? try? Data(contentsOf: inside.appendingPathComponent(n)) : nil
        }
        Engine.set(online: store.feed?.engine ?? [:]); Engine.set(mine: mine)
        marks = Self.savedMarks()
    }

    // MARK: - the page

    /// Before the page is made: which design opens, and what it is told.
    func prepare(_ config: WKWebViewConfiguration, _ player: Player) {
        self.player = player
        if let w = store.state.waiting, store.ready(w) { try? store.choose(w) }
        if store.mustLeave { store.stepBack("taken back") }
        let left = store.state.current
        if store.opening() { said = "\(store.name(of: left)) didn't open twice, so \(store.name) is back."; Diary.note("design", said) }
        Diary.note("design", "opening \(store.state.current)")
        config.userContentController.addUserScript(WKUserScript(source: hello, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        config.userContentController.addScriptMessageHandler(ports, contentWorld: .page, name: "sputnik")
        ports.player = player
    }
    /// The first line of every page in Sputnik. sputnik.call(name, values) reaches Ports.swift.
    var hello: String {
        let o: [String: Any] = ["engine": Self.engine, "design": store.state.current, "name": store.name, "flags": Engine.changes, "calls": Ports.names]
        let j = (try? JSONSerialization.data(withJSONObject: o, options: .sortedKeys)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return "window.SPUTNIK = \(j); window.sputnik = { call: (name, values = {}) => webkit.messageHandlers.sputnik.postMessage({ name, values }), on: {} }; document.documentElement.classList.add('sputnik');"
    }
    func page(_ web: WKWebView, reload: @escaping () -> Void) {
        self.web = web; self.reload = reload; ports.web = web
        Skin.shared.show()
        if #available(iOS 16.4, *) { web.isInspectable = true }
        waitForPage()
        // music stopped for three seconds: the design that was waiting opens
        watch = player?.$isPlaying.removeDuplicates().sink { [weak self] on in
            guard !on else { return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) { self?.openWaiting() }
        }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            if Date().timeIntervalSince(self.checkedAt ?? .distantPast) > 600 { self.check() } else { self.openWaiting() }
        }
    }
    func serve(_ name: String) -> Data? { store.serve(name) }
    func tool(_ name: String) -> String? { store.tool(name).flatMap { String(data: $0, encoding: .utf8) } }

    // MARK: - a design that doesn't work

    private var waitId = 0, deaths = [Date]()
    private(set) var answering = false
    private func waitForPage() {
        waitId += 1; let id = waitId; answering = false; var seconds = 0
        func look() {
            DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in
                guard let self, self.waitId == id, !self.answering else { return }
                if UIApplication.shared.applicationState == .active { seconds += 1 }   // only time you spend looking at it counts
                if seconds >= 15 { self.leave("it wasn't there after 15 seconds") } else { look() }
            }
        }
        look()
    }
    /// The page is drawn and answers (probe.js).
    func alive() {
        answering = true; store.opened(); if said.hasPrefix(Self.silent) { said = "" }   // it was only slow
        changed()
    }
    private static let silent = "The built-in design isn't answering"
    private func leave(_ why: String) {
        let bad = store.name
        guard store.stepBack(why) else { said = "\(Self.silent): \(why). Close Sputnik and open it again."; Diary.note("design", said); changed(); return }
        said = "\(bad) was closed: \(why). \(store.name) is back."; Diary.note("design", said); show()
    }
    /// iOS stopped the page. True: it keeps happening to this design, and another one is opening now.
    func pageDied() -> Bool {
        deaths = deaths.filter { Date().timeIntervalSince($0) < 90 } + [Date()]
        guard deaths.count >= 3, store.state.current != DesignStore.builtIn else { waitForPage(); return false }
        deaths = []; leave("iOS stopped it 3 times in a row"); return true
    }

    // MARK: - changing design

    private func show() { ports.quiet(); store.opening(); waitForPage(); changed(); reload?() }

    /// Your tap. While music plays it waits for a pause, unless you say now. The music itself never stops for it.
    func open(_ key: String, now: Bool = false) {
        if !now, player?.isPlaying == true, key != store.state.current { store.wait(key); said = "\(store.name(of: key)) opens when the music stops."; changed(); return }
        Task { @MainActor in
            // the page that leaves writes its library first, and a copy of it is kept: a design may hold a mistake
            _ = await self.js("if (window.orbitLocal) window.orbitLocal.call('flush').catch(() => {}); await new Promise(r => setTimeout(r, 200)); return ''", within: 1.5)
            Backup.keepCopy("before-\(key)")
            do { try self.store.choose(key) } catch { self.said = error.localizedDescription; self.changed(); return }
            Library.frozen = true
            self.said = "\(self.store.name) is open."; Diary.note("design", "chosen \(key)")
            self.show()
        }
    }
    func openWaiting() {
        guard player?.isPlaying != true, UIApplication.shared.applicationState == .active, Skin.shared.panelClosed else { return }
        if store.mustLeave { leave("it was taken back"); return }
        if let w = store.state.waiting { open(w, now: true) }
    }
    /// A backup that Orbit's share list sent here: used once the page is there to take it.
    func received(_ u: URL, tries: Int = 60) {
        guard answering else { if tries > 0 { DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) { self.received(u, tries: tries - 1) } }; return }
        Skin.shared.closePanel { DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { Task { @MainActor in Backup.shared.bring(u) } } }
    }
    func cancelWaiting() { store.wait(nil); said = ""; changed() }

    func js(_ code: String, within seconds: Double) async -> String? {
        guard let web else { return nil }
        return await withCheckedContinuation { c in
            var done = false
            func end(_ s: String?) { if !done { done = true; c.resume(returning: s) } }
            DispatchQueue.main.async {
                web.callAsyncJavaScript(code, arguments: [:], in: nil, in: .page) { r in if case .success(let v) = r { end(v as? String) } else { end(nil) } }
                DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { end(nil) }
            }
        }
    }

    // MARK: - the internet

    private let net: URLSession = {
        let c = URLSessionConfiguration.ephemeral; c.timeoutIntervalForRequest = 15; c.timeoutIntervalForResource = 180
        c.requestCachePolicy = .reloadIgnoringLocalCacheData; c.httpMaximumConnectionsPerHost = 6
        return URLSession(configuration: c)
    }()
    /// Another place to look, if GitHub is ever not an option. Empty: only the usual ones.
    var extraPlace: String {
        get { UserDefaults.standard.string(forKey: "sputnik.place") ?? "" }
        set { UserDefaults.standard.set(newValue.trimmingCharacters(in: .whitespacesAndNewlines), forKey: "sputnik.place"); checkedAt = nil; check() }
    }
    private var places: [URL] {
        ([extraPlace] + Self.places).filter { $0.hasPrefix("https://") }.compactMap { URL(string: $0.hasSuffix("/") ? $0 : $0 + "/") }
    }
    private func get(_ path: String, fresh: Bool = false) async throws -> Data {
        var last: Error = URLError(.cannotConnectToHost)
        for p in places {
            do {
                let (d, r) = try await net.data(from: URL(string: path + (fresh ? "?t=\(Int(Date().timeIntervalSince1970))" : ""), relativeTo: p)!)
                if (r as? HTTPURLResponse)?.statusCode == 200 { return d }
                last = URLError(.fileDoesNotExist)
            } catch { last = error }
        }
        throw last
    }
    private var checking = false
    /// Looks for new designs and engine settings. It never opens another design by itself: only a newer version of the open one waits.
    func check(byHand: Bool = false) {
        guard !checking else { return }; checking = true
        Task { @MainActor in
            defer { self.checking = false; self.changed(); if self.store.mustLeave { self.openWaiting() } }
            do {
                // every place is asked until one has a list that isn't older than ours
                var found = false, last: Error = URLError(.fileDoesNotExist)
                for p in self.places where !found {
                    do {
                        let (d, r) = try await self.net.data(from: URL(string: "feed.json?t=\(Int(Date().timeIntervalSince1970))", relativeTo: p)!)
                        guard (r as? HTTPURLResponse)?.statusCode == 200 else { last = URLError(.fileDoesNotExist); continue }
                        if try self.store.take(d) { Diary.note("design", "new list \(self.store.state.serial)") }
                        found = true
                    } catch { last = error }
                }
                guard found else { throw last }
                self.checkedAt = Date(); Engine.set(online: self.store.feed?.engine ?? [:])
                for (_, p) in self.store.feed?.tools ?? [:] where !self.store.has(p) { try? self.store.put(await self.get("files/\(p)"), as: p) }
                if byHand { self.said = self.store.fresh.isEmpty ? "No new designs." : "" }
                if let n = self.store.newer, await self.bring(n) { self.store.wait(n.key); self.said = "A newer \(n.name) opens when the music stops." }
                self.store.tidy()
            } catch {
                self.checkedAt = Date()
                if byHand { self.said = (error as? URLError)?.code == .fileDoesNotExist ? "No designs have been put online yet." : "Couldn't look for designs: \(error.localizedDescription)" }
                Diary.note("design", "list not read: \(error.localizedDescription)")
            }
        }
    }
    /// Downloads what this phone hasn't got of a design. True: it is ready to open.
    @MainActor @discardableResult func bring(_ i: DesignInfo) async -> Bool {
        guard busy == nil else { return false }
        busy = i.key; part = 0; defer { busy = nil; changed() }
        do {
            if !store.has(i.manifest) { try store.put(try await get("files/\(i.manifest)"), as: i.manifest) }
            let left = try store.missing(i); var done = 0
            for start in stride(from: 0, to: left.count, by: 6) {   // six at a time
                let few = Array(left[start..<min(left.count, start + 6)])
                let got = try await withThrowingTaskGroup(of: (String, Data).self) { g -> [(String, Data)] in
                    for p in few { g.addTask { (p, try await self.get("files/\(p)")) } }
                    var l = [(String, Data)](); for try await x in g { l.append(x) }; return l
                }
                for (p, d) in got { try store.put(d, as: p); done += 1 }
                part = Double(done) / Double(max(1, left.count))
            }
            try store.installed(i); Diary.note("design", "\(i.key) is on the phone, \(left.count) files"); return true
        } catch {
            said = "\(i.name) didn't arrive: \(error.localizedDescription)"; Diary.note("design", said); return false
        }
    }
    func bringAndOpen(_ i: DesignInfo) { Task { @MainActor in if await self.bring(i) { self.open(i.key) } } }

    // MARK: - engine settings on this phone (they win over the online ones)

    var mine: [String: Double] { UserDefaults.standard.dictionary(forKey: "sputnik.engine") as? [String: Double] ?? [:] }
    func set(_ k: Engine.Key, _ v: Double?) {
        var m = mine; m[k.rawValue] = v; UserDefaults.standard.set(m, forKey: "sputnik.engine"); Engine.set(mine: m)
        Diary.note("engine", "\(k.rawValue) \(v.map { "\($0)" } ?? "as normal")"); changed()
        web?.evaluateJavaScript("if (window.SPUTNIK) { SPUTNIK.flags = \((try? JSONSerialization.data(withJSONObject: Engine.changes)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"); dispatchEvent(new Event('sputnik-flags')); }", completionHandler: nil)
    }

    // MARK: - Mark this moment: the screen, and what happened in the minute before

    static let marksDir: URL = {
        var d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Marks", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        var v = URLResourceValues(); v.isExcludedFromBackup = true; try? d.setResourceValues(v); return d
    }()
    private static func savedMarks() -> [URL] {
        ((try? FileManager.default.contentsOfDirectory(at: marksDir, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "jpg" }.sorted { $0.lastPathComponent > $1.lastPathComponent }
    }
    func mark() {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd HH.mm.ss"
        let name = f.string(from: Date()), windows = Skin.shared.windows
        guard let size = windows.first?.bounds.size else { return }
        let picture = UIGraphicsImageRenderer(size: size).image { _ in for w in windows { w.drawHierarchy(in: w.bounds, afterScreenUpdates: false) } }
        Diary.note("mark", "marked by hand"); UINotificationFeedbackGenerator().notificationOccurred(.success); Skin.shared.flash()
        let song = player?.current.map { "\($0.title), \($0.artistLine), at \(Int(player?.livePosition ?? 0)) s, \(player?.isPlaying == true ? "playing" : "paused")" } ?? "no song"
        let words = "Marked \(name) in \(Diary.version), design \(store.state.current)\nSong: \(song)\n\n" + Diary.shared.last(60)
        DispatchQueue.global(qos: .userInitiated).async {
            try? picture.jpegData(compressionQuality: 0.8)?.write(to: Self.marksDir.appendingPathComponent(name + ".jpg"), options: .atomic)
            try? words.write(to: Self.marksDir.appendingPathComponent(name + ".txt"), atomically: true, encoding: .utf8)
            for old in Self.savedMarks().dropFirst(20) { try? FileManager.default.removeItem(at: old); try? FileManager.default.removeItem(at: old.deletingPathExtension().appendingPathExtension("txt")) }
            let all = Self.savedMarks(); DispatchQueue.main.async { self.marks = all }
        }
    }
    func forget(_ m: URL) { for u in [m, m.deletingPathExtension().appendingPathExtension("txt")] { try? FileManager.default.removeItem(at: u) }; marks = Self.savedMarks() }

    // MARK: - for the log

    func report() -> String {
        let s = store.state
        return ["design \(s.current), last good \(s.good), before that \(s.previous)\(s.waiting.map { ", waiting \($0)" } ?? ""), \(answering ? "answering" : "NOT ANSWERING"), engine \(Self.engine), list \(s.serial)",
                "on the phone: \(s.installed.keys.sorted().joined(separator: ", "))", s.failed.isEmpty ? "" : "didn't work: " + s.failed.map { "\($0.key) (\($0.value))" }.joined(separator: ", "),
                Engine.changes.isEmpty ? "engine settings normal" : "engine settings changed: \(Engine.changes)", said.isEmpty ? "" : "last message: \(said)",
                "marks: \(marks.count)", CheckUp.shared.last.isEmpty ? "" : "LAST CHECK-UP\n" + CheckUp.shared.last].filter { !$0.isEmpty }.joined(separator: "\n")
    }
}
#endif
