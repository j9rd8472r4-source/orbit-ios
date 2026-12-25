import Foundation
#if canImport(CryptoKit)
import CryptoKit
#else
import Crypto   // the same code is tested on Linux: tests/sputnik/run.sh
#endif

// Sputnik: the designs that arrive over the internet, kept on the phone. This file decides what may run and what happens when it
// doesn't work; it knows nothing about screens or the network (Designs.swift does), so all of it can be tested without a phone.
//
// - The feed is one signed list. Only our key can sign it; the key is not in this app or in the repository.
// - Every file is named by its own fingerprint (SHA-256), and the fingerprints are in the signed list, so a changed file never runs.
// - A design counts as good once it has opened properly. One that doesn't is left by itself: back to the last good one, else to
//   the design inside the app, which is always there.

struct DesignInfo: Codable, Equatable {
    var id: String            // letters, digits and dashes
    var rev: Int              // a newer rev of the same id replaces it
    var name: String
    var note: String
    var made: String          // 2026-12-25
    var needs: Int            // the lowest Sputnik.engine that can run it
    var manifest: String      // the fingerprint of its list of files
    var key: String { "\(id).\(rev)" }
}
struct DesignManifest: Codable { var id: String; var rev: Int; var files: [String: String]; var bytes: Int }
struct DesignFeed: Codable {
    var v: Int
    var serial: Int                    // only ever goes up: an old list can't be played back
    var made: String
    var designs: [DesignInfo]
    var pulled: [String]?              // keys that must not run any more
    var engine: [String: Double]?      // engine settings changed from here (EngineSwitches.swift)
    var tools: [String: String]?       // newer versions of the app's own helper scripts: name -> fingerprint
}
struct SignedFeed: Codable { var payload: String; var sig: String }

enum DesignError: LocalizedError, Equatable {
    case signature, old, broken(String), tooBig, missing(String), engine
    var errorDescription: String? {
        switch self {
        case .signature: return "Not signed with our key."
        case .old: return "Older than the list this phone already has."
        case .broken(let s): return "Damaged: \(s)."
        case .tooBig: return "Too big."
        case .missing(let s): return "\(s) is missing."
        case .engine: return "Needs a newer Sputnik."
        }
    }
}

final class DesignStore {
    static let builtIn = "built-in"
    static let biggestFile = 25_000_000, biggestDesign = 80_000_000

    struct State: Codable, Equatable {
        var current = DesignStore.builtIn
        var good = DesignStore.builtIn
        var previous = DesignStore.builtIn
        var waiting: String?                 // chosen while music played: opens when it stops
        var starts = 0                       // openings since the last time it opened properly
        var failed: [String: String] = [:]   // key -> why
        var serial = 0
        var installed: [String: DesignInfo] = [:]
    }
    private(set) var state = State()
    private(set) var feed: DesignFeed?
    let engine: Int
    private let dir: URL, blobs: URL, keys: [Curve25519.Signing.PublicKey]
    private let bundled: (String) -> Data?          // a file of the design inside the app, by name
    private lazy var bundledNames: [String: String] = {   // fingerprint -> name, so a design never downloads what the app has
        var m = [String: String]()
        for n in bundledList { if let d = bundled(n) { m[Self.print(d)] = n } }
        return m
    }()
    private let bundledList: [String]
    private var manifests = [String: DesignManifest]()
    private let lock = NSRecursiveLock()

    static func print(_ d: Data) -> String { SHA256.hash(data: d).map { String(format: "%02x", $0) }.joined() }
    static func isPrint(_ s: String) -> Bool { s.count == 64 && s.allSatisfy { "0123456789abcdef".contains($0) } }
    static func isName(_ s: String) -> Bool { s.range(of: #"^[A-Za-z0-9_-]{1,60}\.[a-z0-9]{1,8}$"#, options: .regularExpression) != nil }
    private static func isId(_ s: String) -> Bool { s.range(of: #"^[a-z0-9-]{1,40}$"#, options: .regularExpression) != nil }

    init(dir: URL, keys: [String], engine: Int, bundledList: [String], bundled: @escaping (String) -> Data?) {
        self.dir = dir; self.engine = engine; self.bundled = bundled; self.bundledList = bundledList
        blobs = dir.appendingPathComponent("files", isDirectory: true)
        self.keys = keys.compactMap { Data(base64Encoded: $0) }.compactMap { try? Curve25519.Signing.PublicKey(rawRepresentation: $0) }
        try? FileManager.default.createDirectory(at: blobs, withIntermediateDirectories: true)
        if let d = try? Data(contentsOf: dir.appendingPathComponent("state.json")), let s = try? JSONDecoder().decode(State.self, from: d) { state = s }
        // the list as it was last time, so designs and settings also work without internet
        if let d = try? Data(contentsOf: dir.appendingPathComponent("feed.json")) { feed = try? read(d) }
        // a file that went missing on the phone: that design can't open
        for k in [state.current, state.good, state.previous] where k != Self.builtIn && !complete(k) { drop(k, "a file of it is missing on this phone") }
        applyPulled()
    }

    private func save() { if let d = try? JSONEncoder().encode(state) { try? d.write(to: dir.appendingPathComponent("state.json"), options: .atomic) } }

    // MARK: - the list

    private func read(_ data: Data) throws -> DesignFeed {
        guard data.count < 2_000_000, let env = try? JSONDecoder().decode(SignedFeed.self, from: data),
              let payload = Data(base64Encoded: env.payload), let sig = Data(base64Encoded: env.sig) else { throw DesignError.broken("the list can't be read") }
        guard keys.contains(where: { $0.isValidSignature(sig, for: payload) }) else { throw DesignError.signature }
        guard var f = try? JSONDecoder().decode(DesignFeed.self, from: payload) else { throw DesignError.broken("the list can't be read") }
        f.designs = f.designs.filter { Self.isId($0.id) && $0.rev > 0 && Self.isPrint($0.manifest) }
        return f
    }
    /// True: it is new. The same list again is fine and changes nothing.
    @discardableResult func take(_ data: Data) throws -> Bool {
        let f = try read(data)
        lock.lock(); defer { lock.unlock() }
        if f.serial < state.serial { throw DesignError.old }
        if f.serial == state.serial, feed != nil { return false }
        feed = f; state.serial = f.serial
        try? data.write(to: dir.appendingPathComponent("feed.json"), options: .atomic)
        applyPulled(); save(); return true
    }
    private func applyPulled() {
        for k in feed?.pulled ?? [] {
            if state.waiting == k { state.waiting = nil }
            if state.previous == k { state.previous = Self.builtIn }
            if state.good == k { state.good = Self.builtIn }
            if state.failed[k] == nil { state.failed[k] = "taken back" }
        }
        save()
    }
    /// The running design was taken back: the page has to change to another one.
    var mustLeave: Bool { state.current != Self.builtIn && (feed?.pulled ?? []).contains(state.current) }

    // MARK: - files

    private func file(_ p: String) -> URL { blobs.appendingPathComponent(p) }
    func has(_ p: String) -> Bool {
        if FileManager.default.fileExists(atPath: file(p).path) { return true }
        lock.lock(); defer { lock.unlock() }
        return bundledNames[p] != nil
    }
    func put(_ data: Data, as p: String) throws {
        guard data.count <= Self.biggestFile else { throw DesignError.tooBig }
        guard Self.isPrint(p), Self.print(data) == p else { throw DesignError.broken("a file isn't the one that was signed") }
        try data.write(to: file(p), options: .atomic)
    }
    func blob(_ p: String) -> Data? {
        guard Self.isPrint(p) else { return nil }
        if let d = try? Data(contentsOf: file(p)) { return d }
        lock.lock(); let n = bundledNames[p]; lock.unlock()
        return n.flatMap(bundled)
    }
    func manifest(_ info: DesignInfo) throws -> DesignManifest {
        guard let d = blob(info.manifest) else { throw DesignError.missing("the list of files") }
        guard let m = try? JSONDecoder().decode(DesignManifest.self, from: d), m.id == info.id, m.rev == info.rev else { throw DesignError.broken("the list of files") }
        guard m.files["index.html"] != nil else { throw DesignError.missing("index.html") }
        guard m.bytes <= Self.biggestDesign else { throw DesignError.tooBig }
        for (n, p) in m.files where !Self.isName(n) || !Self.isPrint(p) { throw DesignError.broken("a file name") }
        return m
    }
    /// What still has to be downloaded for this design.
    func missing(_ info: DesignInfo) throws -> [String] { Set(try manifest(info).files.values).filter { !has($0) }.sorted() }

    /// Everything is here: from now on it can be opened, also without internet.
    func installed(_ info: DesignInfo) throws {
        guard info.needs <= engine else { throw DesignError.engine }
        if let m = try missing(info).first { throw DesignError.missing(String(m.prefix(8))) }
        // the files it shares with the app are copied too: the next install of the app may no longer have them
        for p in Set(try manifest(info).files.values) where !FileManager.default.fileExists(atPath: file(p).path) { if let d = blob(p) { try put(d, as: p) } }
        lock.lock(); defer { lock.unlock() }
        state.installed[info.key] = info; save()
    }
    private func complete(_ key: String) -> Bool {
        guard let i = state.installed[key], let left = try? missing(i) else { return false }
        return left.isEmpty
    }
    func ready(_ key: String) -> Bool { key == Self.builtIn || complete(key) }

    /// A file for the page. nil: the running design has no such file.
    func serve(_ name: String) -> Data? {
        lock.lock(); defer { lock.unlock() }
        guard state.current != Self.builtIn else { return bundled(name) }
        let key = state.current
        if manifests[key] == nil { manifests = [:]; manifests[key] = state.installed[key].flatMap { try? manifest($0) } }
        return manifests[key]?.files[name].flatMap(blob)
    }

    /// Files no design needs any more. Kept: what is installed and still in the list, and the ones in use.
    func tidy() {
        lock.lock(); defer { lock.unlock() }
        let inUse = Set([state.current, state.good, state.previous, state.waiting ?? ""]), listed = Set((feed?.designs ?? []).map(\.key))
        if feed != nil { for k in state.installed.keys where !inUse.contains(k) && !listed.contains(k) { state.installed[k] = nil; state.failed[k] = nil } }
        var keep = Set((feed?.tools ?? [:]).values)
        for i in state.installed.values { keep.insert(i.manifest); if let m = try? manifest(i) { keep.formUnion(m.files.values) } }
        for n in (try? FileManager.default.contentsOfDirectory(atPath: blobs.path)) ?? [] where !keep.contains(n) { try? FileManager.default.removeItem(at: file(n)) }
        save()
    }

    // MARK: - opening, and going back

    var name: String { name(of: state.current) }
    func name(of key: String) -> String { key == Self.builtIn ? "Built in" : state.installed[key]?.name ?? feed?.designs.first { $0.key == key }?.name ?? key }

    /// Your choice, or a newer version of what is open. The page has to be loaded again afterwards.
    func choose(_ key: String) throws {
        lock.lock(); defer { lock.unlock() }
        guard ready(key) else { throw DesignError.missing(name(of: key)) }
        if (feed?.pulled ?? []).contains(key) { throw DesignError.broken("this design was taken back") }
        if key != state.current { state.previous = state.current }
        state.current = key; state.starts = 0; state.failed[key] = nil; state.waiting = nil; save()
    }
    func wait(_ key: String?) { lock.lock(); state.waiting = key; save(); lock.unlock() }

    /// Called just before the page is loaded. True: the design kept failing and another one is open now.
    @discardableResult func opening() -> Bool {
        lock.lock(); defer { lock.unlock() }
        // chances: two for a design that never opened properly yet, three for one that has
        if state.current != Self.builtIn, state.starts >= (state.current == state.good ? 3 : 2) { stepBack("it didn't open \(state.starts) times"); state.starts = 1; save(); return true }
        state.starts += 1; save(); return false
    }
    /// The page is drawn and answers.
    func opened() { lock.lock(); defer { lock.unlock() }; guard state.starts != 0 || state.good != state.current else { return }; state.starts = 0; state.good = state.current; save() }

    /// Leaves the running design. False: it is the one inside the app, there is nothing to go back to.
    @discardableResult func stepBack(_ why: String) -> Bool {
        lock.lock(); defer { lock.unlock() }
        guard state.current != Self.builtIn else { state.starts = 0; save(); return false }
        let bad = state.current
        state.failed[bad] = why
        state.current = state.good != bad && ready(state.good) ? state.good : Self.builtIn
        if state.good == bad { state.good = Self.builtIn }
        if state.previous == bad { state.previous = Self.builtIn }
        state.starts = 0; save(); return true
    }
    private func drop(_ k: String, _ why: String) {
        state.failed[k] = why; state.installed[k] = nil
        if state.current == k { state.current = state.good != k && ready(state.good) ? state.good : Self.builtIn; state.starts = 0 }
        if state.good == k { state.good = Self.builtIn }
        if state.previous == k { state.previous = Self.builtIn }
        save()
    }

    /// Designs in the list this phone hasn't got the newest of.
    var fresh: [DesignInfo] { (feed?.designs ?? []).filter { state.installed[$0.key] == nil && state.failed[$0.key] == nil && $0.needs <= engine && !(feed?.pulled ?? []).contains($0.key) } }
    /// A newer version of the design that is open.
    var newer: DesignInfo? {
        guard let i = state.installed[state.current] else { return nil }
        return (feed?.designs ?? []).filter { $0.id == i.id && $0.rev > i.rev && $0.needs <= engine && state.failed[$0.key] == nil && !(feed?.pulled ?? []).contains($0.key) }.max { $0.rev < $1.rev }
    }
    func tool(_ name: String) -> Data? { feed?.tools?[name].flatMap(blob) }
}
