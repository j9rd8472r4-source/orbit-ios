#if SPUTNIK
import AVFoundation
import MediaPlayer
import SwiftUI
import WebKit

// The check-up: one tap, about two minutes. Sputnik goes through its own pages on your phone, times them, plays a few seconds of the
// song in the bar and looks at what only a real iPhone can show. The result is a list, and one picture with every page on it.
// The page's half is Dev/checkup.js. A step that hangs only fails itself.
final class CheckUp: ObservableObject {
    static let shared = CheckUp()
    struct Line: Identifiable { let id = UUID(); let name: String; let ok: Bool?; let text: String }   // ok nil: skipped
    @Published private(set) var lines = [Line]()
    @Published private(set) var running = false
    private var stop = false, pictures = [(String, UIImage)]()
    var last: String { UserDefaults.standard.string(forKey: "sputnik.checkup") ?? "" }
    static let sheet = Sputnik.marksDir.appendingPathComponent("check-up.png")   // not a mark: those are jpg

    @MainActor func cancel() { stop = true }
    @MainActor func start() {
        guard !running else { return }
        running = true; stop = false; lines = []; pictures = []
        Skin.shared.closePanel { Task { @MainActor in await self.run(); self.running = false; Skin.shared.working = nil; Skin.shared.openPanel() } }
    }
    @MainActor private func add(_ name: String, _ ok: Bool?, _ text: String) { lines.append(Line(name: name, ok: ok, text: text)); Diary.note("check", "\(ok == nil ? "skipped" : ok! ? "ok" : "PROBLEM") \(name): \(text)") }

    @MainActor private func run() async {
        let s = Sputnik.shared, began = Date()
        Diary.note("check", "started")
        guard let code = s.tool("checkup.js") ?? Bundle.main.url(forResource: "checkup", withExtension: "js").flatMap({ try? String(contentsOf: $0, encoding: .utf8) }),
              await s.js(code + "\nreturn 'ready'", within: 5) == "ready", let list = await s.js("return orbitCheck.list()", within: 5),
              let steps = (try? JSONSerialization.jsonObject(with: Data(list.utf8))) as? [[String: Any]] else {
            add("The page", false, "it doesn't answer, so its pages can't be checked"); await phone(); return finish(began)
        }
        for (i, step) in steps.enumerated() {
            if stop { add("Stopped", nil, "by you"); break }
            if UIApplication.shared.applicationState != .active { add("Stopped", nil, "Sputnik was left"); break }
            let name = step["name"] as? String ?? "?"; Skin.shared.working = "CHECKING \(i + 1) OF \(steps.count)"
            let answer = await s.js("return await orbitCheck.run(\(i))", within: (step["limit"] as? NSNumber)?.doubleValue ?? 20)
            if let a = answer.flatMap({ try? JSONSerialization.jsonObject(with: Data($0.utf8)) }) as? [String: Any] {
                if let why = a["skip"] as? String { add(name, nil, why); continue }
                add(name, a["ok"] as? Bool ?? false, a["text"] as? String ?? "")
            } else { add(name, false, "no answer in time") }
            if step["picture"] as? Bool == true { snap(name) }
        }
        await phone(); finish(began)
    }
    @MainActor private func snap(_ name: String) {
        guard let w = Skin.shared.windows.first else { return }
        let size = CGSize(width: 260, height: 260 * w.bounds.height / max(1, w.bounds.width)), f = UIGraphicsImageRendererFormat(); f.scale = 1
        pictures.append((name, UIGraphicsImageRenderer(size: size, format: f).image { _ in w.drawHierarchy(in: CGRect(origin: .zero, size: size), afterScreenUpdates: false) }))
    }

    /// What only the app can see.
    @MainActor private func phone() async {
        let s = Sputnik.shared, d = Downloads.shared, lib = LibraryFile.summary((try? JSONSerialization.jsonObject(with: Data(Library.load().utf8))) as? [String: Any] ?? [:])
        add("Library file", Library.load() != "null", lib.text)
        if let id = d.ids.first, let f = d.file(for: id) {
            let t = Date(), got = await SongEar.answer(file: f)
            add("Reading a downloaded song", got != nil, got.map { String(format: "%.1f s, %d KB", Date().timeIntervalSince(t), $0.count / 1000) } ?? "the file can't be read: \((try? f.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) bytes")
            if let g = got, g.count > 16, let l = try? await AVURLAsset(url: f).load(.duration).seconds {
                let real = Double(g.subdata(in: 12..<16).reversed().reduce(0) { $0 << 8 | Int($1) }) / 50   // SongEar's own count: 50 readings a second
                add("Its length", real > 20, String(format: "%.0f s of music", real) + (l > real * 1.5 ? String(format: ". iOS says %.0f s, which is wrong for these files; Orbit stops at the real end", l) : ""))
            }
        } else { add("Reading a downloaded song", nil, "no songs on the phone") }
        if let p = s.player { add("Lock Screen", p.lockState.contains("allowed"), p.lockState); let trouble = p.soundLog.filter { $0.contains("ran dry") || $0.contains("clip") }; add("Sound without gaps", trouble.isEmpty, trouble.isEmpty ? "nothing interrupted it since Sputnik opened" : trouble.suffix(5).joined(separator: "; ")) }
        for (name, url) in [("YouTube Music", "https://music.youtube.com/"), ("Apple's search", "https://itunes.apple.com/search?term=orbit&limit=1&media=music"), ("Lyrics service", "https://lrclib.net/api/search?q=hello"), ("Where designs come from", "https://raw.githubusercontent.com/")] {
            let t = Date(); var r = URLRequest(url: URL(string: url)!, timeoutInterval: 10); r.setValue("bytes=0-2000", forHTTPHeaderField: "Range")
            do { let (_, a) = try await URLSession.shared.data(for: r); let c = (a as? HTTPURLResponse)?.statusCode ?? 0; add(name, c < 500 && c != 403 && c != 429, String(format: "answered %d in %.1f s", c, Date().timeIntervalSince(t))) } catch { add(name, false, error.localizedDescription) }
        }
        let free = (try? Sputnik.marksDir.resourceValues(forKeys: [.volumeAvailableCapacityForImportantUsageKey]).volumeAvailableCapacityForImportantUsage) ?? 0
        add("Room on the phone", free > 1_000_000_000, String(format: "%.1f GB free", Double(free) / 1e9))
        add("Heat and memory", ProcessInfo.processInfo.thermalState.rawValue < 2, "\(Diary.heat), \(Bridge.footprintMB()) MB in use")
        add("Install", Install.expires.map { $0.timeIntervalSinceNow > 24 * 3600 }, Install.expires.map { "opens until \($0.formatted(date: .abbreviated, time: .shortened))" } ?? "no end date found")
    }
    @MainActor private func finish(_ began: Date) {
        let bad = lines.filter { $0.ok == false }.count
        let text = "\(Date().formatted(.iso8601)), \(Diary.version), design \(Sputnik.shared.store.state.current), \(bad) problems, \(Int(Date().timeIntervalSince(began))) s\n" + lines.map { "\($0.ok == nil ? "skip" : $0.ok! ? "ok  " : "BAD ") \($0.name): \($0.text)" }.joined(separator: "\n")
        UserDefaults.standard.set(text, forKey: "sputnik.checkup")
        guard !pictures.isEmpty else { return }
        let w: CGFloat = 260, h = pictures[0].1.size.height, across = min(6, pictures.count), down = (pictures.count + across - 1) / across, f = UIGraphicsImageRendererFormat(); f.scale = 1; f.opaque = true
        let all = UIGraphicsImageRenderer(size: CGSize(width: CGFloat(across) * (w + 10) + 10, height: CGFloat(down) * (h + 34) + 10), format: f).image { c in
            UIColor(white: 0.15, alpha: 1).setFill(); c.fill(CGRect(x: 0, y: 0, width: 4000, height: 9000))
            for (i, p) in pictures.enumerated() {
                let x = 10 + CGFloat(i % across) * (w + 10), y = 10 + CGFloat(i / across) * (h + 34)
                (p.0 as NSString).draw(at: CGPoint(x: x, y: y), withAttributes: [.font: Skin.font(19), .foregroundColor: Skin.lime]); p.1.draw(at: CGPoint(x: x, y: y + 22))
            }
        }
        try? all.pngData()?.write(to: Self.sheet, options: .atomic); pictures = []
    }
    /// The whole log with the check-up in it, and the picture.
    func share() {
        Task { @MainActor in
            guard let p = Sputnik.shared.player else { return }
            let text = await Diary.shared.report(p, Sputnik.shared.web), f = FileManager.default.temporaryDirectory.appendingPathComponent("sputnik-check-up.txt")
            try? text.write(to: f, atomically: true, encoding: .utf8)
            Skin.shared.present(UIActivityViewController(activityItems: [f] + (FileManager.default.fileExists(atPath: Self.sheet.path) ? [Self.sheet] : []), applicationActivities: nil))
        }
    }
}
#endif
