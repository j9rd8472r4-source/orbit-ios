import Foundation
import Network
import UIKit

/// One tap on a video, from the touch to the first frame shown while playing.
struct Trial: Codable {
    var id: Int
    var start: Double              // epoch ms of the touch
    var clock: String              // local time of the touch, for reading
    var video: String
    var net: String
    var route = "in-page"          // in-page (YouTube's own router) or document (whole watch page loaded)
    var approxTap = false          // no tap seen on a link; start is the last touch or the navigation
    var noAd: Bool
    var cold: Bool
    var marks: [String: Double] = [:]   // ms after the touch
    var info: [String: String] = [:]
    var outcome = "running"        // ok, slow, timeout, refused, superseded, error
    var total: Double?             // ms touch -> first playing frame

    static let order = ["nav", "doc", "req", "head", "resp", "pend", "playcall", "media", "mhead",
                        "loadstart", "loadedmetadata", "canplay", "frame0", "playing", "frame"]
}

struct Settings {
    static var noAd: Bool {
        get { UserDefaults.standard.object(forKey: "noAd") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "noAd") }
    }
    static var cold: Bool {
        get { UserDefaults.standard.object(forKey: "cold") as? Bool ?? true }
        set { UserDefaults.standard.set(newValue, forKey: "cold") }
    }
    static var js: String { "window.__s7cfg={noAd:\(noAd),cold:\(cold)};" }
}

final class Diagnostics {
    static let shared = Diagnostics()

    private(set) var trials: [Trial] = []
    private var active: Trial?
    private var timeoutWork: DispatchWorkItem?
    private var finalizeWork: DispatchWorkItem?
    private let monitor = NWPathMonitor()
    private(set) var network = "?"
    private var env: [String: String] = [:]
    private var launch: [String: Double] = [:]     // ms after process start
    let processStart = Diagnostics.processStartEpochMs()
    var onChange: (() -> Void)?

    private init() {
        if let data = UserDefaults.standard.data(forKey: "trials"),
           let saved = try? JSONDecoder().decode([Trial].self, from: data) {
            trials = saved
        }
        monitor.pathUpdateHandler = { [weak self] path in
            let kind: String
            if path.status != .satisfied { kind = "OFFLINE" }
            else if path.usesInterfaceType(.wifi) { kind = "WIFI" }
            else if path.usesInterfaceType(.cellular) { kind = "CELL" }
            else if path.usesInterfaceType(.wiredEthernet) { kind = "WIRED" }
            else { kind = "OTHER" }
            DispatchQueue.main.async { self?.network = kind }
        }
        monitor.start(queue: .global(qos: .utility))
    }

    static func nowMs() -> Double { Date().timeIntervalSince1970 * 1000 }

    static func processStartEpochMs() -> Double {
        var info = kinfo_proc()
        var size = MemoryLayout<kinfo_proc>.stride
        var mib: [Int32] = [CTL_KERN, KERN_PROC, KERN_PROC_PID, getpid()]
        guard sysctl(&mib, u_int(mib.count), &info, &size, nil, 0) == 0 else { return nowMs() }
        let tv = info.kp_proc.p_un.__p_starttime
        return Double(tv.tv_sec) * 1000 + Double(tv.tv_usec) / 1000
    }

    // MARK: launch

    func launchMark(_ name: String) {
        guard launch[name] == nil else { return }
        launch[name] = Diagnostics.nowMs() - processStart
        onChange?()
    }

    // MARK: events from the page

    func handle(_ b: [String: Any]) {
        guard let type = b["type"] as? String else { return }
        let t = (b["t"] as? Double) ?? Diagnostics.nowMs()
        let str = { (k: String) in (b[k] as? String) ?? (b[k].map { "\($0)" } ?? "") }
        switch type {
        case "env":
            env["MSE"] = str("mse"); env["ManagedMSE"] = str("mms"); env["frameCallback"] = str("rvfc")
        case "tap":
            begin(at: t, video: str("v"), approx: false)
        case "nav":
            let v = str("v")
            guard !v.isEmpty else { return }
            if let r = active ?? trials.first, r.video == v, t - r.start < 30000 {
                if active?.video == v { mark("nav", t) }
                break
            }
            let down = (b["down"] as? Double) ?? 0
            begin(at: down > 0 && t - down < 3000 ? down : t, video: v, approx: true)
            mark("nav", t)
        case "doc":
            let v = str("v")
            guard !v.isEmpty else { return }
            if let r = active ?? trials.first, r.video == v, t - r.start < 30000 {
                guard active?.video == v else { break }
            } else {
                begin(at: t, video: v, approx: true)
            }
            active?.route = "document"
            mark("doc", t)
        case "preq":
            mark("req", t)
            setInfo("request", "\(str("ep")) via \(str("via"))")
            setInfo("no-ad flag", str("flag"))
        case "phead":
            mark("head", t)
            if str("status") != "200" { setInfo("player HTTP", str("status")) }
        case "presp":
            mark("resp", t)
            let status = str("status")
            setInfo("playability", status)
            if status != "OK" && status != "UNSEEN" {
                setInfo("reason", str("reason"))
                finish(status == "LOGIN_REQUIRED" ? "refused" : "error")
            }
        case "pend":
            mark("pend", t)
            setInfo("ads removed", str("ads"))
        case "embedded":
            mark("resp", t)
            setInfo("inline response", "ads \(str("ads")), \((b["dropped"] as? Bool) == true ? "dropped (fresh request)" : "kept")")
            let status = str("status")
            if !status.isEmpty { setInfo("playability", status) }
            if status == "LOGIN_REQUIRED" { setInfo("reason", "inline response refused"); finish("refused") }
        case "media":
            mark("media", t, keepEarliest: true)
        case "mhead":
            mark("mhead", t)
            if str("status") != "200" && str("status") != "204" { setInfo("media HTTP", str("status")) }
        case "vev":
            let e = str("e")
            if e == "waiting" {
                if var a = active { a.info["waiting"] = String((Int(a.info["waiting"] ?? "0") ?? 0) + 1); active = a }
            } else if e == "error" {
                setInfo("media error", str("code"))
            } else if Trial.order.contains(e) {
                mark(e, t)
            }
            if e == "loadstart" { setInfo("source", str("src")) }
            if e == "playing", let muted = b["muted"] as? Bool, muted { setInfo("muted", "yes") }
        case "playcall":
            mark("playcall", t)
        case "playerr":
            setInfo("play() refused", str("name"))
        case "frame0":
            if active?.marks["loadstart"] != nil { mark("frame0", t) }
        case "frame":
            guard var a = active, a.outcome == "running" || a.outcome == "ok" || a.outcome == "slow",
                  a.marks["loadstart"] != nil || a.marks["playing"] != nil || a.marks["canplay"] != nil,
                  a.marks["frame"] == nil else { return }
            let ms = max(0, t - a.start)
            a.marks["frame"] = ms
            a.total = ms
            a.outcome = ms <= 3000 ? "ok" : "slow"
            if let w = b["w"], let h = b["h"] { a.info["frame size"] = "\(w)x\(h)" }
            active = a
            timeoutWork?.cancel()
            // late resource-timing entries (media start) still arrive for a moment
            let work = DispatchWorkItem { [weak self] in self?.archive() }
            finalizeWork = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 2, execute: work)
        case "ad":
            setInfo("AD SHOWN", "yes")
        default:
            break
        }
        onChange?()
    }

    private func begin(at t: Double, video: String, approx: Bool) {
        if active != nil {
            if active?.outcome == "running" { active?.outcome = "superseded" }
            archive()
        }
        let df = DateFormatter()
        df.dateFormat = "d MMM HH:mm:ss"
        let id = (trials.first?.id ?? 0) + 1
        active = Trial(id: id, start: t, clock: df.string(from: Date(timeIntervalSince1970: t / 1000)),
                       video: video, net: network, approxTap: approx, noAd: Settings.noAd, cold: Settings.cold)
        timeoutWork?.cancel()
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.active?.id == id else { return }
            self.finish("timeout")
        }
        timeoutWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 30, execute: work)
    }

    private func mark(_ name: String, _ t: Double, keepEarliest: Bool = false) {
        guard var a = active else { return }
        let ms = max(0, t - a.start)
        if let frame = a.marks["frame"], ms > frame, name != "media" { return }
        if let old = a.marks[name] {
            guard keepEarliest, ms < old else { return }
        }
        a.marks[name] = ms
        active = a
    }

    private func setInfo(_ key: String, _ value: String) {
        guard !value.isEmpty, active != nil else { return }
        active?.info[key] = value
    }

    private func finish(_ outcome: String) {
        guard active != nil else { return }
        active?.outcome = outcome
        archive()
    }

    private func archive() {
        timeoutWork?.cancel()
        finalizeWork?.cancel()
        guard let a = active else { return }
        active = nil
        trials.removeAll { $0.id == a.id }
        trials.insert(a, at: 0)
        if trials.count > 200 { trials.removeLast(trials.count - 200) }
        if let data = try? JSONEncoder().encode(trials) { UserDefaults.standard.set(data, forKey: "trials") }
        onChange?()
    }

    func clear() {
        active = nil
        trials = []
        UserDefaults.standard.removeObject(forKey: "trials")
        onChange?()
    }

    // MARK: report

    var statusLine: String {
        if let a = active, a.outcome == "running" { return "timing…" }
        guard let last = active ?? trials.first else { return "tap a video" }
        switch last.outcome {
        case "ok", "slow": return String(format: "%.2f s %@", (last.total ?? 0) / 1000, last.outcome == "ok" ? "✓" : "✗")
        case "refused": return "refused by YouTube (\(last.net))"
        default: return last.outcome
        }
    }

    private static func pct(_ xs: [Double], _ p: Double) -> Double {
        let s = xs.sorted()
        guard !s.isEmpty else { return 0 }
        let rank = Int((p * Double(s.count)).rounded(.up)) - 1
        return s[min(max(rank, 0), s.count - 1)]
    }

    private func summary(_ list: [Trial], label: String) -> String {
        let timed = list.filter { $0.outcome == "ok" || $0.outcome == "slow" || $0.outcome == "timeout" }
        let totals = list.compactMap { $0.outcome == "ok" || $0.outcome == "slow" ? $0.total : nil }
        guard !timed.isEmpty else { return "\(label): no finished trials" }
        let within = list.filter { $0.outcome == "ok" }.count
        let timeouts = timed.count - totals.count
        var s = "\(label): \(within)/\(timed.count) within 3 s"
        if !totals.isEmpty {
            s += String(format: ", median %.2f s, p90 %.2f s, best %.2f s, worst %.2f s",
                        Diagnostics.pct(totals, 0.5) / 1000, Diagnostics.pct(totals, 0.9) / 1000,
                        (totals.min() ?? 0) / 1000, (totals.max() ?? 0) / 1000)
        }
        if timeouts > 0 { s += ", \(timeouts) no frame in 30 s" }
        return s
    }

    static func hint(_ t: Trial) -> String {
        let keys = Trial.order.filter { t.marks[$0] != nil }.sorted { t.marks[$0]! < t.marks[$1]! }
        var prev = ("tap", 0.0)
        var best = ("", "", 0.0)
        for k in keys {
            let v = t.marks[k]!
            if v - prev.1 > best.2 { best = (prev.0, k, v - prev.1) }
            prev = (k, v)
        }
        guard best.2 >= 800 else { return "" }
        let why: String
        switch best.1 {
        case "nav", "req", "doc": why = "page/router before the player request"
        case "head", "resp", "pend": why = "waiting on YouTube's player response (network)"
        case "playcall": why = "player setting up after the response"
        case "media": why = "player held media back after the response (ad backoff?)"
        case "mhead": why = "media server slow to answer (ad backoff?)"
        default: why = "media loading/decoding"
        }
        return String(format: "longest wait %@→%@ %.1f s: %@", best.0, best.1, best.2 / 1000, why)
    }

    private static func line(_ t: Trial) -> String {
        var head = "#\(t.id) \(t.clock) \(t.net) \(t.route)\(t.approxTap ? " (tap inferred)" : "") "
        head += "noAd=\(t.noAd ? "on" : "off") cold=\(t.cold ? "on" : "off") → "
        switch t.outcome {
        case "ok", "slow": head += String(format: "%@ %.2f s", t.outcome.uppercased(), (t.total ?? 0) / 1000)
        default: head += t.outcome.uppercased()
        }
        let marks = Trial.order.compactMap { k in t.marks[k].map { "\(k) \(Int($0))" } }.joined(separator: " | ")
        var out = head + "\n   tap 0 | " + marks
        let info = t.info.keys.sorted().map { "\($0): \(t.info[$0]!)" }.joined(separator: "; ")
        if !info.isEmpty { out += "\n   " + info }
        let h = hint(t)
        if !h.isEmpty { out += "\n   " + h }
        return out
    }

    func report() -> String {
        let info = Bundle.main.infoDictionary ?? [:]
        let version = "\(info["CFBundleShortVersionString"] ?? "?") (\(info["CFBundleVersion"] ?? "?"))"
        var sys = utsname()
        uname(&sys)
        let model = withUnsafePointer(to: &sys.machine) {
            $0.withMemoryRebound(to: CChar.self, capacity: 256) { String(cString: $0) }
        }
        let df = DateFormatter()
        df.dateFormat = "d MMM yyyy HH:mm"
        var lines = ["Signal \(version) diagnostics · \(model) iOS \(UIDevice.current.systemVersion) · \(df.string(from: Date()))"]
        lines.append("Settings now: no-ad request \(Settings.noAd ? "ON" : "OFF"), cold watch page fresh request \(Settings.cold ? "ON" : "OFF") · network \(network)")
        if !env.isEmpty { lines.append("WebKit: " + env.keys.sorted().map { "\($0) \(env[$0]!)" }.joined(separator: ", ")) }
        if !launch.isEmpty {
            lines.append("This launch (ms after process start): " +
                         ["webview", "home-commit", "home-ready"].compactMap { k in launch[k].map { "\(k) \(Int($0))" } }.joined(separator: ", "))
        }
        let done = trials
        lines.append("")
        lines.append("Tap to first playing frame (success = within 3 s):")
        lines.append("  " + summary(done, label: "All"))
        for net in ["WIFI", "CELL"] where done.contains(where: { $0.net == net }) {
            lines.append("  " + summary(done.filter { $0.net == net }, label: net))
        }
        for flag in [true, false] where done.contains(where: { $0.noAd == flag }) && done.contains(where: { $0.noAd != flag }) {
            lines.append("  " + summary(done.filter { $0.noAd == flag }, label: "no-ad request \(flag ? "on" : "off")"))
        }
        let refused = done.filter { $0.outcome == "refused" }
        if !refused.isEmpty {
            let byNet = Dictionary(grouping: refused, by: { $0.net }).map { "\($0.key) \($0.value.count)" }.joined(separator: ", ")
            lines.append("  Refused by YouTube's bot check (network, not app delay): \(refused.count) (\(byNet))")
        }
        let superseded = done.filter { $0.outcome == "superseded" }.count
        if superseded > 0 { lines.append("  Superseded by another tap (not counted): \(superseded)") }
        let ads = done.filter { $0.info["AD SHOWN"] != nil }.count
        lines.append("  Ads shown: \(ads)")
        lines.append("")
        lines.append("Marks are ms after the touch: nav=URL changed, req/head/resp/pend=player request sent/headers/playability/end, playcall=page called play(), media/mhead=first media request/answer, frame0=first frame while paused, frame=first frame while playing.")
        lines.append("")
        if let a = active { lines.append(Diagnostics.line(a)) }
        lines.append(contentsOf: done.prefix(60).map(Diagnostics.line))
        return lines.joined(separator: "\n")
    }
}
