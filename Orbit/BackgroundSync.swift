import BackgroundTasks
import UIKit

// The PC link syncing while Orbit isn't on screen (ORBIT_Phone_PC_Link_Research, phase 4). iOS decides when an app may
// run in the background, so these are chances, never a schedule:
//  - leaving the app: a few extra seconds to write the library and finish a sync (beginBackgroundTask)
//  - music playing in the background: a song changing is a natural moment; at most one sync per 10 minutes
//  - iOS's background refresh (BGAppRefreshTask "app.orbit.sync"): asked for every 30 minutes at the earliest; iOS runs
//    it when it sees fit, or not at all (Low Power Mode, Background App Refresh off, the app swiped away)
// The sync itself is the page's (Web/local.js syncNow: one snapshot and one batch of changes). Nothing plays silent audio
// to stay awake. Each attempt is logged (the last 30, no titles) and shown in Library under "Your PC".
enum BackgroundSync {
    static let taskId = "app.orbit.sync"
    static weak var backend: Backend?
    private static var lastSongSync = Date.distantPast

    // Only an app that lists the task in its Info.plist may register it (Signal and Videos don't; registering an unlisted
    // identifier would crash at launch).
    private static var permitted: Bool {
        (Bundle.main.object(forInfoDictionaryKey: "BGTaskSchedulerPermittedIdentifiers") as? [String])?.contains(taskId) ?? false
    }

    // At launch, before it finishes (OrbitAppDelegate).
    static func register() {
        guard permitted else { return }
        BGTaskScheduler.shared.register(forTaskWithIdentifier: taskId, using: .main) { task in
            guard let task = task as? BGAppRefreshTask else { task.setTaskCompleted(success: false); return }
            refresh(task)
        }
    }

    // Ask iOS for the next chance (each run asks for the one after it).
    static func schedule() {
        guard permitted else { return }
        let request = BGAppRefreshTaskRequest(identifier: taskId)
        request.earliestBeginDate = Date(timeIntervalSinceNow: 30 * 60)
        do { try BGTaskScheduler.shared.submit(request) } catch { log("schedule", ok: false, note: String(describing: error).prefix(60).description) }
    }

    private static func refresh(_ task: BGAppRefreshTask) {
        schedule()
        var finished = false
        let finish: (Bool) -> Void = { ok in
            DispatchQueue.main.async { guard !finished else { return }; finished = true; task.setTaskCompleted(success: ok) }
        }
        let work = Task { @MainActor in
            let ok = await sync("refresh")
            finish(ok)
        }
        task.expirationHandler = { work.cancel(); log("refresh", ok: false, note: "out of time"); finish(false) }
    }

    // Leaving the app: write and sync inside iOS's grace period, ended on every path.
    @MainActor
    static func enteringBackground() {
        schedule()
        var id = UIBackgroundTaskIdentifier.invalid
        let end = { if id != .invalid { UIApplication.shared.endBackgroundTask(id); id = .invalid } }
        id = UIApplication.shared.beginBackgroundTask(withName: "Orbit sync") { end() }
        Task { @MainActor in
            _ = await sync("leave", call: "flush")
            end()
        }
    }

    // A song started while Orbit is in the background (Player.swift): a sync, at most every 10 minutes.
    @MainActor
    static func songChanged() {
        guard UIApplication.shared.applicationState != .active, Date().timeIntervalSince(lastSongSync) > 10 * 60 else { return }
        lastSongSync = Date()
        Task { @MainActor in _ = await sync("song") }
    }

    @MainActor
    private static func sync(_ reason: String, call: String = "syncNow") async -> Bool {
        guard Engine.on(.backgroundSync) else { return true }
        guard let backend else { log(reason, ok: false, note: "app not ready"); return false }
        do {
            let st = try await backend.call(call) as? [String: Any]
            guard (st?["linked"] as? Bool) == true else { return true }   // no PC linked: nothing to do, not worth a log line
            let ok = (st?["ok"] as? Bool) == true   // the real outcome (syncNow and flush report it, even a quiet miss)
            log(reason, ok: ok, note: ok ? "" : String((st?["problem"] as? String ?? "").prefix(60)))
            return ok
        } catch {
            log(reason, ok: false, note: String(error.localizedDescription.prefix(60)))
            return false
        }
    }

    // The last 30 attempts: when, why, whether it worked. No titles, codes or addresses.
    static func log(_ reason: String, ok: Bool, note: String = "") {
        var list = UserDefaults.standard.array(forKey: "bgSyncLog") as? [[String: Any]] ?? []
        list.append(["at": Date().timeIntervalSince1970 * 1000, "why": reason, "ok": ok, "note": note])
        UserDefaults.standard.set(Array(list.suffix(30)), forKey: "bgSyncLog")
    }
    static var logJSON: String {
        let list = UserDefaults.standard.array(forKey: "bgSyncLog") as? [[String: Any]] ?? []
        guard let data = try? JSONSerialization.data(withJSONObject: list), let s = String(data: data, encoding: .utf8) else { return "[]" }
        return s
    }
}
