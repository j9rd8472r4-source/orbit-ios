import Foundation

// Songs kept on the phone, so they play without internet (Orbit 1.0). One file per song id in Application Support/
// Offline, shared by every list: a song kept because playlist A was downloaded also plays offline from playlist C, a
// search or the queue. The page (Web/local.js offline) says what to keep:
//   - every song you play ("auto"): kept until the auto space (app.config.js offline.autoMB) is full, then the ones
//     played longest ago are removed first
//   - songs of downloaded playlists ("kept"): never removed while their playlist is downloaded
// Files are fetched in 1 MB ranges (one unbounded request is slowed to playing speed by YouTube's servers).
// Player.swift plays a kept file instead of asking for a stream address.
final class Downloads {
    static let shared = Downloads()

    weak var backend: Backend?
    var onChange: (() -> Void)?            // WebShell tells the page (window.orbitOffline)
    var hold: (() -> Bool)?                // true while a song is starting: downloads wait a moment (main thread)
    private(set) var reasons = [String: String]()   // songs that couldn't be fetched yet, and why
    private var urgent = Set<String>()     // the song that plays now: it doesn't wait for a free place
    private var swept = false

    private let dir: URL
    private var kept = Set<String>()       // ids in downloaded playlists
    private var autoLimit: Int64 = 2000 * 1_000_000
    private var parallel = 2
    private var waiting: [Track] = []
    private var active = Set<String>()
    private var cancelled = Set<String>()  // removed while being fetched: the file is dropped when it arrives
    private var touched: [String: Date] = [:]

    private init() {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        dir = base.appendingPathComponent("Offline", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        var noBackup = URLResourceValues(); noBackup.isExcludedFromBackup = true   // can be fetched again: not in iCloud backups
        var d = dir; try? d.setResourceValues(noBackup)
        kept = Set(UserDefaults.standard.stringArray(forKey: "offlineKept") ?? [])
    }

    private static let safeId = try! NSRegularExpression(pattern: "^[A-Za-z0-9_-]{1,64}$")
    private func path(_ id: String) -> URL? {
        guard Self.safeId.firstMatch(in: id, range: NSRange(id.startIndex..., in: id)) != nil else { return nil }
        return dir.appendingPathComponent("\(id).m4a")
    }

    // A kept song's file (and it counts as just played, for the auto space), or nil.
    func file(for id: String) -> URL? {
        guard let url = path(id), FileManager.default.fileExists(atPath: url.path) else { return nil }
        // the date is written once an hour at most: this is asked for many times while one song plays
        if Date().timeIntervalSince(touched[id] ?? .distantPast) > 3600 {
            touched[id] = Date()
            try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: url.path)
        }
        return url
    }

    var ids: [String] {
        ((try? FileManager.default.contentsOfDirectory(atPath: dir.path)) ?? [])
            .filter { $0.hasSuffix(".m4a") }.map { String($0.dropLast(4)) }
    }

    var bytes: Int64 {
        ids.compactMap { path($0) }.reduce(0) { $0 + Int64((try? $1.resourceValues(forKeys: [.fileSizeKey]).fileSize) ?? 0) }
    }

    // From the page: the songs to fetch, the full set of kept ids (downloaded playlists) and the limits.
    // front: these come before the ones that are already waiting (the song that plays now, or the next one).
    func update(want: [Track], front: Bool = false, kept newKept: [String]?, autoMB: Double?, parallel p: Int?) {
        if let newKept {
            kept = Set(newKept)
            UserDefaults.standard.set(Array(kept), forKey: "offlineKept")
        }
        if let autoMB, autoMB >= 0 { autoLimit = Int64(autoMB * 1_000_000) }
        if let p, p > 0 { parallel = min(p, 4) }
        if !swept { swept = true; sweep() }
        let have = Set(ids)
        for t in want { cancelled.remove(t.id) }
        if front { urgent.formUnion(want.map { $0.id }) }
        if front { let first = Set(want.map { $0.id }); waiting.removeAll { first.contains($0.id) } }
        var queued = Set(waiting.map { $0.id }), fresh: [Track] = []
        for t in want where path(t.id) != nil && !have.contains(t.id) && !active.contains(t.id) && queued.insert(t.id).inserted {
            fresh.append(t)
        }
        waiting = front ? fresh + waiting : waiting + fresh
        pump()
        trim()
    }

    // Takes files off the phone (Settings › Downloads). The page has already stopped asking for them.
    func remove(_ gone: [String], all: Bool) {
        let list = all ? Array(Set(ids).union(gone)) : gone, set = Set(list)
        waiting.removeAll { all || set.contains($0.id) }
        if all { failed.removeAll(); reasons.removeAll() }
        cancelled.formUnion(all ? active : active.intersection(set))
        for id in list { failed[id] = nil; reasons[id] = nil; if let url = path(id) { try? FileManager.default.removeItem(at: url) }; touched[id] = nil }
        onChange?()
    }

    // Before 6.6.1 a fetch whose answer didn't say how long the file is stopped after its first 1 MB piece and was kept as if
    // whole. Such a file is exactly a number of pieces long; a real song never is. They are fetched again.
    private func sweep() {
        for id in ids {
            guard let url = path(id), let n = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize, n % (1 << 20) == 0 else { continue }
            try? FileManager.default.removeItem(at: url)
            note("\(id): only part of it was on the phone, fetched again")
        }
    }

    // The player couldn't play this file: it goes, and is fetched again.
    func broken(_ t: Track, _ why: String) {
        guard let url = path(t.id) else { return }
        try? FileManager.default.removeItem(at: url)
        note("\(t.id): its file didn't play (\(why)), fetched again")
        onChange?()
        update(want: [t], front: true, kept: nil, autoMB: nil, parallel: nil)
    }
    private func note(_ s: String) {
        #if !SIGNAL && !VIDEOS
        Diary.note("download", s)
        #endif
    }

    // A download that broke off (a busy server, no internet, the app left) is tried again after 20 s, 40 s, 60 s and 80 s, and
    // a song of a downloaded list every ten minutes after that.
    private var failed = [String: Int]()
    private func again(_ t: Track) {
        let n = (failed[t.id] ?? 0) + 1; failed[t.id] = n
        guard n <= 4 || kept.contains(t.id) else { return }
        DispatchQueue.main.asyncAfter(deadline: .now() + (n <= 4 ? 20 * Double(n) : 600)) { [weak self] in
            guard let self, self.failed[t.id] == n, !self.active.contains(t.id), !self.waiting.contains(where: { $0.id == t.id }) else { return }   // taken off the phone in the meantime: failed is empty
            self.waiting.append(t); self.pump()
        }
    }
    private func pump() {
        while let t = waiting.first, active.count < min(parallel, Int(Engine.value(.downloads))) + (urgent.contains(t.id) ? 1 : 0) {
            waiting.removeFirst()
            urgent.remove(t.id)
            active.insert(t.id)
            Task { [weak self] in
                let why = await self?.fetch(t)
                await MainActor.run {
                    guard let self else { return }
                    self.active.remove(t.id)
                    if self.cancelled.remove(t.id) != nil { if let url = self.path(t.id) { try? FileManager.default.removeItem(at: url) } }
                    else if let url = self.path(t.id), !FileManager.default.fileExists(atPath: url.path) {
                        let reason = why ?? "the file couldn't be kept"
                        self.reasons[t.id] = reason; self.again(t)
                        self.note("\(t.id): not fetched (try \(self.failed[t.id] ?? 1)): \(reason)")
                    } else { self.failed[t.id] = nil; self.reasons[t.id] = nil }
                    self.trim()
                    self.onChange?()
                    self.pump()
                }
            }
        }
    }

    // nil when the whole song is on the phone, else why not.
    private func fetch(_ t: Track) async -> String? {
        guard let target = path(t.id), let backend else { return "the app isn't ready" }
        await quiet()
        let address: String
        switch await backend.call("prepare", [Backend.json(t)], within: 30) {
        case .success(let v):
            guard let v = v as? String else { return "no address" }
            address = v
        case .failure(let e): return e.localizedDescription
        }
        guard let url = URL(string: address) else { return "a bad address" }
        let part = target.appendingPathExtension("part")
        func stop(_ why: String) -> String { try? FileManager.default.removeItem(at: part); return why }
        // the address may be what is wrong (it runs out, and belongs to one network): the next try asks for a new one
        func refused(_ why: String) -> String { backend.fire("forgetStream", [t.id]); return stop(why) }
        FileManager.default.createFile(atPath: part.path, contents: nil)
        guard let out = try? FileHandle(forWritingTo: part) else { return stop("no room for the file") }
        defer { try? out.close() }
        let chunk: Int64 = 1 << 20
        var from: Int64 = 0
        // how long the file is: YouTube writes it in the address, and each answer says it too
        var total = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "clen" }?.value.flatMap { Int64($0) }
        while total == nil || from < total! {
            await quiet()
            var req = URLRequest(url: url, timeoutInterval: 30)
            req.setValue("bytes=\(from)-\(from + chunk - 1)", forHTTPHeaderField: "Range")
            let got: (Data, URLResponse)
            do { got = try await URLSession.shared.data(for: req) } catch { return stop(error.localizedDescription) }
            let data = got.0
            guard let http = got.1 as? HTTPURLResponse else { return stop("no answer") }
            guard http.statusCode == 206 || http.statusCode == 200, !data.isEmpty else { return refused("the server answered \(http.statusCode)") }
            do { try out.write(contentsOf: data) } catch { return stop("no room for the file") }
            from += Int64(data.count)
            if http.statusCode == 200 { total = total ?? from; break }   // the server sent the whole file at once
            if let range = http.value(forHTTPHeaderField: "Content-Range"), let size = range.split(separator: "/").last, let n = Int64(size) { total = n }
            else if total == nil, Int64(data.count) < chunk { total = from }   // a short piece is the last one
        }
        guard from == total else { return refused("\(from) of \(total ?? 0) bytes came") }
        try? out.close()
        try? FileManager.default.removeItem(at: target)
        do { try FileManager.default.moveItem(at: part, to: target) } catch { return stop("the file couldn't be kept") }
        return nil
    }
    // While a song is starting its sound goes first; never longer than 15 s.
    private func quiet() async {
        for _ in 0..<15 {
            guard await MainActor.run(body: { self.hold?() ?? false }) else { return }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
    }

    // Auto songs over their space: the ones played longest ago go first. Kept songs never count or go.
    private func trim() {
        let fm = FileManager.default
        var auto: [(url: URL, date: Date, size: Int64)] = ids.filter { !kept.contains($0) }.compactMap { id in
            guard let u = path(id), let v = try? u.resourceValues(forKeys: [.contentModificationDateKey, .fileSizeKey]) else { return nil }
            return (u, v.contentModificationDate ?? .distantPast, Int64(v.fileSize ?? 0))
        }
        var used = auto.reduce(0) { $0 + $1.size }
        guard used > autoLimit else { return }
        auto.sort { $0.date < $1.date }
        for f in auto where used > autoLimit {
            try? fm.removeItem(at: f.url)
            used -= f.size
        }
        onChange?()
    }
}
