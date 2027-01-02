#if !SIGNAL && !VIDEOS
import UIKit
import UniformTypeIdentifiers
import UserNotifications
import WebKit

// One tap saves playlists, covers, likes and plays to a file (Files, AirDrop, or straight into Sputnik), one tap brings them back.
// Orbit also keeps its own copies: before anything replaces the library, and the first time a new version opens.
@MainActor final class Backup: NSObject, UIDocumentPickerDelegate {
    static let shared = Backup()
    weak var web: WKWebView?
    var reload: (() -> Void)?            // loads the page again with the library on disk (Bridge)
    #if SPUTNIK
    static let tests = true
    #else
    static let tests = false
    #endif

    private var pageSettings: String { get async {
        guard let web else { return "{}" }
        return await withCheckedContinuation { c in
            web.callAsyncJavaScript("if (window.orbitLocal) window.orbitLocal.call('flush').catch(() => {}); await new Promise(r => setTimeout(r, 250)); const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); o[k] = localStorage.getItem(k); } return JSON.stringify(o)", arguments: [:], in: nil, in: .page) { r in
                if case .success(let v) = r, let s = v as? String { c.resume(returning: s) } else { c.resume(returning: "{}") }
            }
        }
    } }

    func save() async -> String {
        let page = (try? JSONSerialization.jsonObject(with: Data(await pageSettings.utf8))) as? [String: String] ?? [:], at = Date()
        guard let d = LibraryFile.pack(library: Library.load(), page: page, app: Diary.version, at: at) else { return "Nothing to back up yet." }
        let day = at.formatted(.iso8601.year().month().day()), f = FileManager.default.temporaryDirectory.appendingPathComponent("Orbit \(day).\(LibraryFile.ending)")
        do { try d.write(to: f, options: .atomic) } catch { return "Couldn't make the file: \(error.localizedDescription)" }
        // checked before you get it: it opens, and holds what the library holds
        guard let back = LibraryFile.open(d, forTests: false) else { return "The backup came out damaged. Nothing was saved." }
        Diary.note("backup", "made, \(back.summary.text), \(d.count / 1000) KB")
        presentOnTop(UIActivityViewController(activityItems: [f], applicationActivities: nil))
        return back.summary.text
    }

    func pick() {
        let p = UIDocumentPickerViewController(forOpeningContentTypes: [.data], asCopy: true)
        p.delegate = self; presentOnTop(p)
    }
    func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) { if let u = urls.first { bring(u) } }

    /// A backup file: says what is in it, then replaces the library if you want that.
    func bring(_ url: URL) {
        let scoped = url.startAccessingSecurityScopedResource(); defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        guard let d = try? Data(contentsOf: url), let b = LibraryFile.open(d, forTests: Backup.tests) else { return tell("That isn't an Orbit backup", "Pick the file Orbit made. Its name ends in .\(LibraryFile.ending).") }
        let made = ISO8601DateFormatter().date(from: b.made)?.formatted(date: .abbreviated, time: .shortened) ?? "an unknown day"
        let now = (try? JSONSerialization.jsonObject(with: Data(Library.load().utf8))) as? [String: Any], here = now.map(LibraryFile.summary) ?? .init()
        let a = UIAlertController(title: "Use this backup?", message: "From \(made): \(b.summary.text).\n\nIt replaces what is in \(Backup.name) now: \(here.text). A copy of that is kept.", preferredStyle: .alert)
        a.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        a.addAction(UIAlertAction(title: "Use it", style: .default) { _ in Task { await self.use(b) } })
        presentOnTop(a)
    }
    private func use(_ b: LibraryFile.Opened) async {
        Backup.keepCopy("before-backup")
        // the page must not write its old library over the new one while it is being replaced
        Library.frozen = true
        let settings = (try? JSONSerialization.data(withJSONObject: b.page)).flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        _ = try? await web?.callAsyncJavaScript("for (const [k, v] of Object.entries(JSON.parse(o))) try { localStorage.setItem(k, v); } catch {} return 1", arguments: ["o": settings], in: nil, contentWorld: .page)
        Library.frozen = false; Library.save(b.library); Library.frozen = true
        Diary.note("backup", "used, \(b.summary.text)")
        reload?()
    }
    static var name: String { Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Orbit" }
    private func tell(_ t: String, _ m: String) { let a = UIAlertController(title: t, message: m, preferredStyle: .alert); a.addAction(UIAlertAction(title: "OK", style: .default)); presentOnTop(a) }

    // MARK: copies on the phone
    nonisolated private static var copies: URL {
        let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Library copies", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true); return d
    }
    nonisolated static func keepCopy(_ why: String) {
        let s = Library.load(); guard s != "null" else { return }
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd-HHmmss"
        try? Data(s.utf8).write(to: copies.appendingPathComponent("\(f.string(from: Date())) \(why).json"), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        let all = ((try? FileManager.default.contentsOfDirectory(atPath: copies.path)) ?? []).sorted()
        for n in all.dropLast(6) { try? FileManager.default.removeItem(at: copies.appendingPathComponent(n)) }
    }
    /// The first launch of another version: the library as the last one left it.
    nonisolated static func newVersion() {
        let v = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "", d = UserDefaults.standard
        if d.string(forKey: "lastBuild") != v { keepCopy("before-build-\(v)"); d.set(v, forKey: "lastBuild") }
    }
}

// Magneto 1.0 had Signal and Splashdown inside this same app. Their files are still on the phone; Orbit only hands out copies and
// never changes or removes them, so a later Magneto finds everything where it was. Their sign-ins are not in these files.
@MainActor enum Leftovers {
    nonisolated private static let places = [("Signal", "Library.json"), ("Splashdown", "Splashdown.json")]
    nonisolated private static var found: [(name: String, url: URL)] {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        return places.map { (name: $0.0, url: root.appendingPathComponent($0.0, isDirectory: true).appendingPathComponent($0.1)) }.filter { FileManager.default.fileExists(atPath: $0.url.path) }
    }
    nonisolated static var json: String { "[\(found.map { "'\($0.name)'" }.joined(separator: ","))]" }   // for Settings
    /// Copies through the share list; what to say when there is nothing to share.
    static func share() -> String? {
        let day = Date().formatted(.iso8601.year().month().day()), fm = FileManager.default
        let files: [URL] = found.compactMap { side in
            guard let d = try? Data(contentsOf: side.url), (try? JSONSerialization.jsonObject(with: d)) is [String: Any] else { return nil }
            let f = fm.temporaryDirectory.appendingPathComponent("\(side.name) \(day).json")
            return (try? d.write(to: f, options: .atomic)) == nil ? nil : f
        }
        guard !files.isEmpty else { return "Nothing readable was left." }
        Diary.note("backup", "Magneto's other sides: \(files.count) files handed out")
        presentOnTop(UIActivityViewController(activityItems: files, applicationActivities: nil))
        return nil
    }
}

// A free Apple ID signs an app for seven days. The exact end is in the paper the installer puts inside the app.
enum Install {
    static let expires: Date? = Bundle.main.url(forResource: "embedded", withExtension: "mobileprovision").flatMap { try? Data(contentsOf: $0) }.flatMap(Redact.expiry)
    private static let key = "expiry.remind"
    static var reminding: Bool { UserDefaults.standard.bool(forKey: key) }

    /// Off -> asks iOS for permission; the answer is what the switch then shows.
    static func remind(_ on: Bool, done: @escaping (Bool) -> Void) {
        let c = UNUserNotificationCenter.current()
        guard on else { UserDefaults.standard.set(false, forKey: key); c.removePendingNotificationRequests(withIdentifiers: ids); return done(false) }
        c.requestAuthorization(options: [.alert, .sound]) { ok, _ in DispatchQueue.main.async { UserDefaults.standard.set(ok, forKey: key); plan(); done(ok) } }
    }
    private static let ids = ["expiry.day", "expiry.hours"]
    /// At every launch: the end date moves with each install.
    static func plan() {
        let c = UNUserNotificationCenter.current(); c.removePendingNotificationRequests(withIdentifiers: ids)
        guard reminding, let end = expires else { return }
        let name = Bundle.main.object(forInfoDictionaryKey: "CFBundleDisplayName") as? String ?? "Orbit"
        for (id, before, text) in [(ids[0], 24 * 3600.0, "tomorrow"), (ids[1], 4 * 3600.0, "in 4 hours")] {
            let wait = end.timeIntervalSinceNow - before; guard wait > 60 else { continue }
            let n = UNMutableNotificationContent(); n.title = "\(name) stops opening \(text)"; n.body = "Install it again with Sideloadly. Don't delete it first: your library stays."; n.sound = .default
            c.add(UNNotificationRequest(identifier: id, content: n, trigger: UNTimeIntervalNotificationTrigger(timeInterval: wait, repeats: false)))
        }
    }
    static var json: String { "{ ends: \(expires.map { String(Int($0.timeIntervalSince1970 * 1000)) } ?? "null"), remind: \(reminding) }" }
}
#endif
