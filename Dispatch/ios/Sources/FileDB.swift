import Foundation

/// The mail cache on iPhone: one JSON file per table in Application Support/Dispatch, written atomically with complete
/// file protection (unreadable while the phone is locked before first unlock). The engine batches writes; every batch is
/// applied in memory and then each touched table is rewritten atomically, so a crash leaves either the old or the new file.
/// Phase 4 (optimisation) replaces this with SQLite for large mailboxes; the bridge API stays the same.
final class FileDB {
    static let shared = FileDB()
    private var tables: [String: [String: Any]] = [:]
    private let queue = DispatchQueue(label: "app.dispatch.filedb")
    private let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Dispatch", isDirectory: true)
        try? FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        var v = base; var rv = URLResourceValues(); rv.isExcludedFromBackup = true; try? v.setResourceValues(rv)
        return base
    }()
    private static let valid: Set<String> = ["accounts", "folders", "messages", "bodies", "outbox", "sync", "drafts", "prefs"]

    private func file(_ t: String) -> URL { dir.appendingPathComponent("\(t).json") }

    private func table(_ t: String) -> [String: Any] {
        if let m = tables[t] { return m }
        let m = (try? JSONSerialization.jsonObject(with: Data(contentsOf: file(t)))) as? [String: Any] ?? [:]
        tables[t] = m
        return m
    }

    func load(table t: String) -> [String: Any] { queue.sync { Self.valid.contains(t) ? table(t) : [:] } }
    func get(table t: String, key: String) -> Any? { queue.sync { Self.valid.contains(t) ? table(t)[key] : nil } }

    func write(ops: [[String: Any]]) throws {
        try queue.sync {
            var touched: [String: [String: Any]] = [:]
            for op in ops {
                guard let t = op["table"] as? String, Self.valid.contains(t), let k = op["key"] as? String else { continue }
                var m = touched[t] ?? table(t)
                if let v = op["value"], !(v is NSNull) { m[k] = v } else { m.removeValue(forKey: k) }
                touched[t] = m
            }
            for (t, m) in touched {
                let data = try JSONSerialization.data(withJSONObject: m)
                try data.write(to: file(t), options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
            }
            for (t, m) in touched { tables[t] = m }   // only after every file is safely written
        }
    }

    func clear() {
        queue.sync { tables = [:]; for t in Self.valid { try? FileManager.default.removeItem(at: file(t)) } }
    }
}
