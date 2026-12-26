import UIKit
import Network

// One video at a time: opens it in YouTube's app, follows what YouTube's player does, and tells Signal's page in the words
// it already knows (started, progress, ended, next …). Also keeps the start times and stops for Settings › Player checks.
final class Playback {
    struct Segment { let from, to: Double; let category: String }
    struct Video {
        let id: String, title: String
        var generation: Int?
        var start: Double
        var live: Bool
        let tapped: Double                       // when you chose it
        let opened = CACurrentMediaTime()        // when YouTube was asked
        var waited = 0.0, lookedAt = CACurrentMediaTime()   // seconds this app was really running since then
        var linkTried = false
        var there = false                        // YouTube has this video on its watch page
        var firstTime: Double?                   // the position it began from
        var started = false, ended = false, warned = false
        var lastTime = -1.0, lastMove = CACurrentMediaTime(), lastProgress = 0.0
        var stopping = false, told = true
        var state = Int.min, offPage = 0
    }

    private unowned let host: LayerController
    private let engine = SLEngine.shared
    private(set) var current: Video?
    private(set) var playing = false
    private var tappedAt: (id: String, at: Double)?
    private var nextUp: (forId: String, id: String, title: String, channel: String, generation: Int?, start: Double, live: Bool)?
    private var askedNext = ""
    private var toggledAt = 0.0
    private var armedAt = 0.0
    private var timer: Timer?, fast: Timer?
    // YouTube's player as it was a tenth of a second ago at most
    private(set) var position = 0.0, duration = 0.0, stalled = false, pip = false, adPlaying = false, startedAt = 0.0
    private var movedAt = 0.0, sampled = -1.0
    private let path = NWPathMonitor()
    private(set) var network = ""

    init(_ host: LayerController) {
        self.host = host
        engine.onFailure = { [weak self] message in self?.failed(message) }
        let t = Timer(timeInterval: 0.25, repeats: true) { [weak self] _ in self?.look() }
        t.tolerance = 0.03
        RunLoop.main.add(t, forMode: .common)
        timer = t
        let f = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in self?.sample() }
        f.tolerance = 0.01
        RunLoop.main.add(f, forMode: .common)
        fast = f
        path.pathUpdateHandler = { [weak self] p in
            guard p.status == .satisfied else { return }
            let kind = p.usesInterfaceType(.wifi) ? "wifi" : p.usesInterfaceType(.cellular) ? "cell" : "other"
            DispatchQueue.main.async { guard let self, kind != self.network else { return }; self.network = kind; self.host.bridge.sendNet() }
        }
        path.start(queue: .global(qos: .utility))
        NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in self?.leaving() }
    }

    // What the player on the screen shows: only ever this video, never the one before it.
    private func sample() {
        let now = CACurrentMediaTime()
        if let v = current, v.there {
            let s = engine.state()
            if s.videoID == v.id {
                position = s.time; duration = s.total; pip = s.pip; adPlaying = s.ad
                if abs(s.time - sampled) > 0.01 { sampled = s.time; movedAt = now }
                playing = s.playerState == 3 && !s.ad
                stalled = s.playerState != 2 && !s.finished && !s.ad && now - movedAt > 0.6
            }
        }
        host.player.look(now)
    }

    // MARK: from the page

    func preparing(_ id: String) { tappedAt = (id, CACurrentMediaTime()) }

    func play(id: String, title: String, generation: Int?, start: Double, live: Bool) {
        if let old = current, old.id != id { report(old, "progress") }   // the one being replaced keeps its resume point
        finishLog()
        var v = Video(id: id, title: title, generation: generation, start: live ? 0 : start, live: live, tapped: tappedAt?.id == id ? tappedAt!.at : CACurrentMediaTime())
        tappedAt = nil
        nextUp = nil; askedNext = ""
        playing = false; reset()
        Log.shared.begin(id: id, title: title, net: network, away: UIApplication.shared.applicationState == .background)
        let same = engine.state().videoID == id && !engine.state().hiddenWatch
        v.there = same
        current = v
        if same { if start > 1 { engine.seek(start) }; engine.play(); return }
        if !engine.open(id, start: v.start) { current?.linkTried = true; _ = engine.open(byLink: id, start: v.start) }
    }

    func resume() { toggledAt = CACurrentMediaTime(); engine.play() }
    func pause() { toggledAt = CACurrentMediaTime(); engine.pause() }
    func seek(_ s: Double) {
        toggledAt = CACurrentMediaTime(); movedAt = toggledAt
        position = s
        engine.seek(s)
    }
    private func reset() { position = 0; duration = 0; stalled = false; pip = false; adPlaying = false; sampled = -1; movedAt = CACurrentMediaTime() }
    // stops it without a word to the page
    func drop() {
        guard current != nil else { return }
        finishLog()
        current = nil; playing = false; nextUp = nil; reset()
        engine.closeWatch()
    }
    func close(tellPage: Bool) {
        guard let v = current else { return }
        report(v, "progress")
        drop()
        if tellPage { host.bridge.video(event(v, "closed")) }
        host.player.end()
    }
    func setNextUp(forId: String, id: String, title: String, channel: String, generation: Int?, start: Double, live: Bool) {
        if current?.id == forId { nextUp = (forId, id, title, channel, generation, start, live) }
    }

    // MARK: to the page

    private func event(_ v: Video, _ name: String, _ extra: [String: Any] = [:]) -> [String: Any] {
        var e: [String: Any] = ["event": name, "id": v.id]
        if let g = v.generation { e["generation"] = g }
        return e.merging(extra) { _, new in new }
    }
    private func report(_ v: Video, _ name: String) {
        let s = engine.state()
        guard s.videoID == v.id, v.started, !s.ad else { return }
        host.bridge.video(event(v, name, ["position": s.time, "duration": s.total, "playing": playing]))
    }

    private func failed(_ message: String) {
        guard let v = current, !v.warned else { return }
        current?.warned = true
        Log.shared.error(message)
        host.bridge.video(event(v, "error", ["message": message, "afterStart": v.started]))
    }

    // MARK: four times a second

    private func look() {
        guard var v = current else { return }
        let s = engine.state(), now = CACurrentMediaTime()
        v.waited += min(0.5, now - v.lookedAt)   // a locked phone or a busy moment doesn't count against YouTube
        v.lookedAt = now
        if s.videoID == v.id, !s.hiddenWatch {
            if !v.there { v.there = true; v.offPage = 0; Log.shared.mark("onPage", now - v.tapped) }
        } else if !v.there {
            // YouTube hasn't taken it: ask the second way after 2.5 s, give up after 25
            if !v.linkTried, v.waited > 2.5 { v.linkTried = true; Log.shared.mark("byLink", now - v.tapped); _ = engine.open(byLink: v.id, start: v.start) }
            current = v
            if v.waited > 25 { failed("YouTube's app didn't open this video.") }
            return
        } else if let other = s.videoID, !s.hiddenWatch {
            current = v
            return moved(from: v, to: other)
        } else {
            // the watch page is gone (closed from inside YouTube's app)
            v.offPage += 1
            current = v
            if v.offPage > 8 { finishLog(); current = nil; playing = false; host.bridge.video(event(v, "closed")); host.player.end() }
            return
        }

        if s.ad { Log.shared.ad() }
        if s.playerState != v.state { v.state = s.playerState; Log.shared.state(s.playerState, now - v.tapped) }
        let isPlaying = s.playerState == 3 && !s.ad
        let step = s.time - v.lastTime
        if v.firstTime == nil, isPlaying { v.firstTime = s.time }
        let advanced = isPlaying && v.lastTime >= 0 && step > 0.05
        if !v.started {
            if advanced, let f = v.firstTime, s.time > f {
                v.started = true
                Log.shared.started(now - v.tapped)
                playing = true; startedAt = now
                host.bridge.video(event(v, "started", ["position": s.time, "duration": s.total, "playing": true]))
                v.lastProgress = now
            } else if Int(now * 4) % 12 == 0 {
                host.bridge.video(event(v, "bufferProgress"))   // still coming: the page waits instead of giving up
            }
            if v.waited > 25, !v.started { v.lastTime = s.time; current = v; return failed("YouTube's player opened this video but it didn't start.") }
        } else {
            if advanced, step < 2 { Log.shared.watched(step) }
            // stopped by itself: it says it's playing (or left "playing" without you touching anything) but time stands still
            if advanced { v.lastMove = now; if v.stopping { v.stopping = false; Log.shared.stopEnded() } }
            else if !v.stopping, !s.finished, now - v.lastMove > 1.5, now - v.lastMove < 2.5, s.time < s.total - 2 || v.live,
                    now - toggledAt > 3, UIApplication.shared.applicationState == .active, s.playerState != 2 {
                v.stopping = true; Log.shared.stopBegan(1.5)
            }
        }
        v.lastTime = s.time

        if v.started, isPlaying, UIApplication.shared.applicationState == .active, now - armedAt > 2 { armedAt = now; _ = engine.armPictureInPicture() }
        if v.started {
            if isPlaying != v.told { v.told = isPlaying; current = v; report(v, "progress"); v.lastProgress = now }
            else if now - v.lastProgress > 5, isPlaying { v.lastProgress = now; current = v; report(v, "progress"); Log.shared.drawing(engine.drawingStory()) }
            let atEnd = !v.live && s.total > 5 && s.time >= s.total - 0.6 && !isPlaying
            if v.ended, s.time < s.total - 5, isPlaying { v.ended = false }
            if !v.ended, s.finished || atEnd { v.ended = true; current = v; return ended(v, s) }
            if !v.live, s.total > 0, s.total - s.time < 75, UIApplication.shared.applicationState != .active { askNext(v.id) }
        }
        current = v
        stayOpen(v, s)
    }

    // YouTube's own page, underneath and out of sight, stays open: it only keeps playing properly that way.
    private func stayOpen(_ v: Video, _ s: SLState) {
        guard v.there, host.view.window?.isHidden == false, UIApplication.shared.applicationState == .active else { return }
        if s.expanded || s.fullscreen || !s.collapsed { current?.offPage = 0; return }
        current?.offPage += 1
        let n = current?.offPage ?? 0
        if n == 2 || n % 12 == 0 { engine.expandWatch() }
    }

    private func ended(_ v: Video, _ s: SLState) {
        if host.player.mode == .short { current?.ended = false; engine.seek(0); engine.play(); return }   // Shorts loop
        playing = false
        // The page chooses what's next. When it's asleep (screen off, another app) the video it chose earlier starts here.
        if UIApplication.shared.applicationState == .background, let n = nextUp, n.forId == v.id {
            play(id: n.id, title: n.title, generation: n.generation, start: n.start, live: n.live)
            var e: [String: Any] = ["event": "autoNext", "from": v.id, "id": n.id]
            if let g = n.generation { e["generation"] = g }
            host.bridge.video(e)
            host.player.begin(VideoPlayer.Info(id: n.id, title: n.title, channel: n.channel, art: nil, generation: n.generation), live: n.live)
            host.bridge.prepareNext(n.id, prepare: false)
            return
        }
        host.bridge.video(event(v, "ended", ["position": s.total, "duration": s.total, "playing": false]))
    }

    private func askNext(_ id: String) {
        guard askedNext != id else { return }
        askedNext = id
        host.bridge.prepareNext(id, prepare: true)
    }
    private func leaving() {
        guard let v = current, v.started else { return }
        report(v, "progress"); askNext(v.id)
        guard playing else { return }
        let ready = engine.armPictureInPicture(), small = host.player.mode == .mini
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
            guard let self, self.current?.id == v.id, UIApplication.shared.applicationState == .background else { return }
            Log.shared.floating("\(self.engine.state().pip ? "floated" : "didn't float") (\(small ? "small player" : "video page"), \(ready); \(self.engine.drawingStory())")
        }
    }

    // YouTube went to another video by itself: its next button, an end card, the Lock Screen.
    private func moved(from v: Video, to id: String) {
        let d = engine.videoDetails() ?? [:]
        guard d["title"] != nil || CACurrentMediaTime() - v.lastMove > 3 else { return }   // wait for its title
        finishLog()
        var n = Video(id: id, title: d["title"] as? String ?? "", generation: nil, start: 0, live: false, tapped: CACurrentMediaTime())
        n.there = true
        current = n
        playing = false; nextUp = nil; askedNext = ""; reset()
        host.player.begin(VideoPlayer.Info(id: id, title: n.title, channel: d["channel"] as? String ?? "", art: nil, generation: nil))
        Log.shared.begin(id: id, title: n.title, net: network, away: UIApplication.shared.applicationState == .background)
        Log.shared.mark("byYouTube", 0)
        host.bridge.adopt(d.merging(["id": id]) { _, new in new }) { [weak self] generation in
            // 0: the page doesn't want this one (members only): it picks another or closes the player itself
            guard let generation, generation > 0 else { return }
            if self?.current?.id == id { self?.current?.generation = generation; self?.host.player.number(id, generation) }
        }
    }

    private func finishLog() { Log.shared.end() }
}

// The last 60 videos: how long each took to start, whether it stopped, what YouTube's player went through. On the phone only.
final class Log {
    static let shared = Log()
    private var plays: [[String: Any]] = []
    private var stopAt: Double?
    private let file = Library.folder.appendingPathComponent("Player-checks.json")
    private init() {
        if let d = try? Data(contentsOf: file), let l = try? JSONSerialization.jsonObject(with: d) as? [[String: Any]] { plays = l }
    }
    private func edit(_ change: (inout [String: Any]) -> Void) { guard !plays.isEmpty else { return }; change(&plays[plays.count - 1]) }
    private let queue = DispatchQueue(label: "signal.log", qos: .utility)
    private func save() {
        let now = plays, file = file   // written away from the screen's own thread
        queue.async { if let d = try? JSONSerialization.data(withJSONObject: now) { try? d.write(to: file, options: .atomic) } }
    }

    func begin(id: String, title: String, net: String, away: Bool) {
        plays.append(["id": id, "title": String(title.prefix(120)), "net": net, "at": Int(Date().timeIntervalSince1970), "states": [String]()])
        if away { edit { $0["away"] = true } }
        plays = Array(plays.suffix(60))
        stopAt = nil
        save()
    }
    func mark(_ name: String, _ seconds: Double) { edit { $0[name] = Int(seconds * 1000) } }
    func state(_ n: Int, _ seconds: Double) {
        edit { var l = $0["states"] as? [String] ?? []; if l.count < 40 { l.append("\(n)@\(String(format: "%.1f", seconds))") }; $0["states"] = l }
    }
    func started(_ seconds: Double) { edit { $0["startMs"] = Int(seconds * 1000) }; save() }
    // how the picture got on the screen, and where it was if it wasn't there by itself
    func picture(_ how: String, _ story: String?) { edit { $0["picture"] = how; if let story { $0["pictureStory"] = String(story.prefix(1200)) } }; save() }
    func drawing(_ how: String) { edit { $0["drawing"] = how } }
    func floating(_ how: String) { edit { $0["left"] = how }; save() }
    func ad() { edit { $0["ad"] = true } }
    func watched(_ seconds: Double) { edit { $0["watched"] = ($0["watched"] as? Double ?? 0) + seconds } }
    func stopBegan(_ already: Double) { stopAt = CACurrentMediaTime() - already; edit { $0["stops"] = ($0["stops"] as? Int ?? 0) + 1 } }
    func stopEnded() {
        guard let t = stopAt else { return }
        stopAt = nil
        edit { $0["stopMs"] = ($0["stopMs"] as? Int ?? 0) + Int((CACurrentMediaTime() - t) * 1000) }
        save()
    }
    func error(_ message: String) { edit { $0["error"] = String(message.prefix(200)) }; save() }
    func end() { stopEnded(); save() }
    func clear() { plays = []; stopAt = nil; save() }
    func report() -> [String: Any] {
        ["youtube": SLEngine.shared.youtubeVersion, "app": Bridge.version, "ios": UIDevice.current.systemVersion, "plays": plays, "checks": SLEngine.shared.checks()]
    }
}
