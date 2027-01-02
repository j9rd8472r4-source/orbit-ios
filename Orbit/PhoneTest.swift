#if targetEnvironment(simulator) && !SIGNAL && !VIDEOS
import UIKit
import WebKit
import MediaPlayer
import AVFoundation
import Vision

// Never in the app you install: only in the iPhone simulator, and only when started with ORBIT_TEST=1 (.github/workflows/build-ipa.yml,
// "simulator"). Opens the real pages, makes the real pictures, plays a real song, leaves the app, and writes down what happened
// in Documents/test. A file in Documents/want asks the script outside for a screenshot of that name.
@MainActor enum PhoneTest {
    private static let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    private static let out = docs.appendingPathComponent("test"), want = docs.appendingPathComponent("want")
    private static var started = false

    static func start(_ player: Player) {
        guard !started, ProcessInfo.processInfo.environment["ORBIT_TEST"] == "1" else { return }
        started = true
        for d in [out, want] { try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
        #if SPUTNIK
        Task { await rest(10); await sputnik(player); say("DONE") }
        #else
        Task { await rest(12); await tops(); await parts(); await pages(player); say("DONE") }
        #endif
    }
    static func say(_ s: String) {
        let line = String(format: "%.1f ", ProcessInfo.processInfo.systemUptime) + s + "\n", f = out.appendingPathComponent("log.txt")
        if let h = try? FileHandle(forWritingTo: f) { h.seekToEndOfFile(); h.write(Data(line.utf8)); try? h.close() } else { try? Data(line.utf8).write(to: f) }
    }
    private static func rest(_ s: Double) async { try? await Task.sleep(nanoseconds: UInt64(s * 1e9)) }
    private static func shot(_ name: String) async {
        let f = want.appendingPathComponent(name); try? Data().write(to: f)
        for _ in 0..<60 where FileManager.default.fileExists(atPath: f.path) { await rest(0.25) }
    }
    private static func web() -> WKWebView? {
        func look(_ v: UIView) -> WKWebView? { if let w = v as? WKWebView, w.url?.scheme == "orbit" { return w }; for s in v.subviews { if let w = look(s) { return w } }; return nil }
        for case let s as UIWindowScene in UIApplication.shared.connectedScenes { for w in s.windows { if let f = look(w) { return f } } }
        return nil
    }
    private static func js(_ code: String) async -> String {
        guard let w = web() else { return "no page" }
        do { return String(describing: try await w.callAsyncJavaScript(code, arguments: [:], in: nil, contentWorld: .page) ?? "nil") } catch { return "JS ERROR \(error.localizedDescription) \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? "")" }
    }
    private static func save(_ i: UIImage, _ name: String) { try? i.jpegData(compressionQuality: 0.7)?.write(to: out.appendingPathComponent(name + ".jpg")) }

    private static func pages(_ player: Player) async {
        say("page " + (await js("return document.title + ' ' + innerWidth + 'x' + innerHeight + ' song-reader ' + typeof OrbitEar + ' pictures ' + typeof ArtistTop")))
        await shot("home")
        say("play " + (await js("const a = await call('artist', 'UClYV6hHlupm_S_ObS1W-DYw'); play(a.songs, 0); openPlayer(); return a.songs.slice(0, 3).map(s => s.title).join()")))
        for i in 0..<14 {
            await rest(5)
            let s = await js("const t = current(), s = t && OrbitEar.song(t.id), m = OrbitEar.now(); return JSON.stringify({ t: t && t.title, playing: P.playing, loading: P.loading, at: Math.round(P.position), err: P.error, saved: offlineIds.has(t && t.id), heard: !!s, bars: m && [m.bass, m.kick, m.snare, m.voice] })")
            say("player \(s)"); if i == 1 { await shot("player-early") }
            if s.contains("\"heard\":true") { await rest(3); break }
        }
        await shot("player")
        say(player.lockState)
        // out of the app, as when you leave it; the page is frozen soon after
        if let u = URL(string: UIApplication.openSettingsURLString) { _ = await UIApplication.shared.open(u) }
        await rest(16); report(player, "away-1"); await rest(14); report(player, "away-2")
        player.next(); await rest(20); report(player, "away-next")
        say(player.lockLog.joined(separator: " | ")); say("sound: " + player.soundLog.joined(separator: " | "))
        try? Data().write(to: want.appendingPathComponent("BACK")); await rest(8)
        await shot("back")
    }
    private static func report(_ player: Player, _ name: String) {
        let i = MPNowPlayingInfoCenter.default().nowPlayingInfo ?? [:]
        say("\(name): state \(UIApplication.shared.applicationState.rawValue), \(i[MPMediaItemPropertyTitle] ?? "-") / \(i[MPMediaItemPropertyArtist] ?? "-"), keys \(i.keys.filter { $0.lowercased().contains("art") }.sorted()), \(player.lockState)")
        if let a = i[MPMediaItemPropertyArtwork] as? MPMediaItemArtwork, let im = a.image(at: CGSize(width: 600, height: 600)) { save(im, name) }
    }

    #if SPUTNIK
    // What only Sputnik has: the tag, the panel, a design from the internet, one that is broken, the ports, a mark, a backup, the check-up.
    private static func sputnik(_ player: Player) async {
        let s = Sputnik.shared; func ok(_ b: Bool, _ what: String) { say((b ? "ok   " : "FAIL ") + what) }
        ok(s.answering, "the built-in design answers"); await shot("panel-first")
        ok(!Skin.shared.panelClosed, "the panel opens by itself the first time")
        Skin.shared.closePanel(); await rest(1.5); await shot("home")
        ok(Skin.shared.panelClosed, "the panel closes")
        say("tells the page: " + (await js("return JSON.stringify(window.SPUTNIK).slice(0, 200) + ' ' + document.documentElement.className")))
        // ports
        let ports = [("info", "{}"), ("file.put", "{name:'a.json',text:'hello'}"), ("file.get", "{name:'a.json',as:'text'}"), ("file.list", "{}"), ("music.level", "{to:1}"), ("voice.list", "{}"), ("haptic.play", "{events:[{t:0}]}"), ("deck.where", "{}"), ("sound.play", "{data:'AAAA'}"), ("nothing", "{}")]
        for (n, v) in ports { say("port \(n): " + (await js("return await sputnik.call('\(n)', \(v)).then(x => 'answered ' + JSON.stringify(x).slice(0, 110), e => 'refused: ' + (e.message || e))"))) }
        // a song, so the check-up has something to play
        say("play " + (await js("const a = await call('artist', 'UClYV6hHlupm_S_ObS1W-DYw'); play(a.songs, 0); return a.songs[0].title"))); await rest(12)
        say(await js("return JSON.stringify({ playing: P.playing, at: Math.round(P.position), err: P.error })"))
        // online
        s.check(byHand: true); await rest(6)
        say("list \(s.store.state.serial), \((s.store.feed?.designs ?? []).map(\.key)), \(s.said)")
        if let d = s.store.feed?.designs.first {
            ok(await s.bring(d), "\(d.key) downloaded \(s.said)")
            s.open(d.key); await rest(1); say("while playing: \(s.said), open \(s.store.state.current)")
            s.open(d.key, now: true); await rest(8); ok(s.store.state.current == d.key && s.answering, "\(d.key) open and answering; \(await js("return getComputedStyle(document.documentElement).getPropertyValue('--ink')"))")
            ok(player.current != nil, "the song is still there, playing \(player.isPlaying)"); await shot("design")
            Skin.shared.openPanel(); await rest(2); await shot("panel"); Skin.shared.closePanel(); await rest(1)
        } else { ok(false, "no design online") }
        // a page that never answers: the watchdog brings the last good one back
        _ = await js("document.documentElement.innerHTML = ''; return ''")
        s.mark(); await rest(2); ok(!s.marks.isEmpty, "a moment is marked"); if let m = s.marks.first, let i = UIImage(contentsOfFile: m.path) { save(i, "mark") }
        s.open(DesignStore.builtIn, now: true); await rest(8); ok(s.store.state.current == DesignStore.builtIn && s.answering, "back to the built-in one")
        // a backup and back
        let lib = Library.load(), pack = LibraryFile.pack(library: lib, page: ["a": "b"], app: Diary.version, at: Date())
        ok(pack.flatMap { LibraryFile.open($0, forTests: true) } != nil, "a backup opens again, library \(lib.count) characters")
        // the check-up
        CheckUp.shared.start(); await rest(4); await shot("checking")
        for _ in 0..<150 where CheckUp.shared.running { await rest(2) }
        ok(!CheckUp.shared.running, "the check-up ended"); await rest(2); await shot("checked")
        say("CHECK-UP\n" + CheckUp.shared.last); if let i = UIImage(contentsOfFile: CheckUp.sheet.path) { save(i, "check-up") }
        let t = Date(), r = await Diary.shared.report(player, s.web); say(String(format: "report in %.1f s, %d characters\n", Date().timeIntervalSince(t), r.count) + r)
    }
    #endif

    // An artist page whose opener is on the phone, made from tests/opener.mp4 by the app's own code (no artist is looked up), and a real pull past the top of a few screens.
    private static func tops() async {
        let id = "UCtestOpener01", dir = ArtistLoop.shared.dir, t = Date()
        guard let d = try? Data(contentsOf: docs.appendingPathComponent("opener.mp4")) else { say("FAIL no opener"); return }
        let kept = await ArtistLoop.keep(d, 2, dir.appendingPathComponent(id + ".open"), dir.appendingPathComponent(id + ".open.jpg"))
        say(String(format: "%@ opener kept in %.2f s", kept ? "ok  " : "FAIL", Date().timeIntervalSince(t)))
        if !kept, let own = ArtistPhotos.unclock(d, seconds: 2) { let f = out.appendingPathComponent("raw.mp4"); try? own.write(to: f); let v = AVURLAsset(url: f); do { say("  raw: \(try await v.load(.duration).seconds) s, \(try await v.load(.tracks).count) tracks"); _ = try await AVAssetImageGenerator(asset: v).image(at: .zero); say("  raw: a picture") } catch { say("  raw: \(error)") } }
        if let v = try? await AVURLAsset(url: dir.appendingPathComponent(id + ".open")).load(.duration).seconds { say("  lasts \(v) s") }
        try? JSONEncoder().encode(ArtistPhotos.Scene(still: "none", list: "", open: "")).write(to: dir.appendingPathComponent(id + ".ready"))
        for (n, go) in [("home", "switchTab('home')"), ("search", "switchTab('search')"), ("settings", "push(SettingsScreen)")] { _ = await js(go); await rest(2); await pull(n) }
        say("artist " + (await js("""
            const c = window.realCall = orbitLocal.call, song = (t, n) => ({ id: 'test' + n, title: t, artist: 'Ola Finch', artists: [{ id: '\(id)', name: 'Ola Finch' }], album: 'Harbour', duration: 200, thumbnail: '' });
            orbitLocal.call = async (a, ...x) => a === 'artist' ? { id: '\(id)', name: 'Ola Finch', songs: [song('Louder', 1), song('Harbour', 2), song('Slow', 3), song('Tram', 4), song('Lanterns', 5)], albums: [], singles: [], related: [] } : c(a, ...x);
            await ArtistTop.warm('\(id)', 'Ola Finch'); await new Promise(r => setTimeout(r, 1200));
            const t = performance.now(); go('artist', '\(id)', 'Ola Finch'); let seen = 0, runs = 0;
            while (performance.now() - t < 5000 && !runs) { const e = document.querySelector('.screen:not([hidden]) .at'), s = e && e._live && e._live.state(), v = e && e.querySelector('video'); if (!seen && s && s.mode === 3) seen = Math.round(performance.now() - t); if (v && v.currentTime > .05) runs = Math.round(performance.now() - t); await new Promise(r => setTimeout(r, 10)); }
            const e = document.querySelector('.screen:not([hidden]) .at'), v = e && e.querySelector('video');
            return JSON.stringify({ ready: ArtistTop.ready('\(id)'), seen, runs, state: e && e._live && e._live.state(), video: v && { at: v.currentTime, lasts: v.duration, wide: v.videoWidth, err: v.error && v.error.message } })
            """)))
        await shot("artist"); await rest(3)
        say("artist later " + (await js("const v = document.querySelector('.screen:not([hidden]) .at video'); return v ? JSON.stringify({ at: v.currentTime, paused: v.paused, loop: v.loop }) : 'no video'")))
        await pull("artist"); _ = await js("orbitLocal.call = window.realCall; back()"); await rest(1)
    }
    private static func pull(_ name: String) async {
        func deep(_ v: UIView) -> [UIScrollView] { v.subviews.flatMap { (($0 as? UIScrollView).map { [$0] } ?? []) + deep($0) } }
        guard let w = web(), let s = deep(w.scrollView).filter({ $0.window != nil && !$0.isHidden && $0.bounds.height > w.bounds.height * 0.8 }).max(by: { $0.contentSize.height < $1.contentSize.height }) else { say("FAIL \(name): nothing that scrolls"); return }
        s.setContentOffset(CGPoint(x: 0, y: -150), animated: false); await rest(0.1); let soon = s.contentOffset.y; await rest(0.5); if s.contentOffset.y > -100 { s.setContentOffset(CGPoint(x: 0, y: -150), animated: false); await rest(0.15) }
        say("pull \(name): bounces \(s.bounces) \(s.alwaysBounceVertical), at \(soon) then \(s.contentOffset.y), " + (await js("const e = document.querySelector('.screen:not([hidden])'); return 'the page says ' + e.scrollTop + ', stretched ' + [...e.querySelectorAll('.atop-film > *, .atop-cv, .pt-sky > canvas')].map(x => x.style.scale).join()")))
        await shot("pull-" + name); s.setContentOffset(.zero, animated: false); await rest(0.4)
    }
    // the pieces on their own
    private static func parts() async {
        // what the artist pictures need from the system, one by one, with the reason when something doesn't work here
        let told = Task { var n = 0; while !Task.isCancelled { let l = ArtistLoop.shared.log; if l.count > n { say(l[n...].joined(separator: "\n")); n = l.count }; await rest(5) } }
        await senses()
        // the pictures themselves: workflow job "artists", a simulator can't cut people out
        await rest(6); told.cancel()
        // the native song reader against numbers made by tests/lib/ear-measure.js (tests/ear-native.js writes both files)
        let wav = docs.appendingPathComponent("ear-test.wav")
        if FileManager.default.fileExists(atPath: wav.path) {
            let t = Date(); if let d = await SongEar.answer(file: wav) { try? d.write(to: out.appendingPathComponent("ear.bin")); say(String(format: "read a song in %.2f s, %d bytes", Date().timeIntervalSince(t), d.count)) } else { say("FAIL song not read") }
        } else { say("no test song") }
        if FileManager.default.fileExists(atPath: wav.path) {
            let t = Date(), d = await SongEar.band(file: wav); say(String(format: "who plays: %.1f s, ", Date().timeIntervalSince(t)) + (d.flatMap { String(data: $0.prefix(500), encoding: .utf8) } ?? "FAIL nothing"))
        }
    }
    private static func senses() async {
        func get(_ u: String) async -> Data? { try? await URLSession.shared.data(from: URL(string: u)!).0 }
        var seen = [[FaceMatch.Print]](); say("face comparison loaded: \(FaceMatch.works)")
        for n in ["Taylor Swift", "Zara Larsson", "Travis Scott"] {
            guard let d = await get(ArtistPhotos.search(n)) else { say("\(n): no answer"); continue }
            guard let p = ArtistPhotos.deezer(d, { $0 == n }), let i = await get(p.url), let cg = UIImage(data: i)?.cgImage else { say("\(n): no photo"); continue }
            let a = VNDetectFaceRectanglesRequest(), b = VNDetectFaceLandmarksRequest(), c = VNGeneratePersonSegmentationRequest()
            for (w, r) in [("faces", a), ("eyes", b), ("outline", c)] as [(String, VNRequest)] {
                r.usesCPUOnly = true; let t = Date()
                do { try VNImageRequestHandler(cgImage: cg).perform([r]); say(String(format: "%@ %dx%d %@: %d in %.1f s", n, cg.width, cg.height, w, r.results?.count ?? -1, Date().timeIntervalSince(t))) } catch { say("\(n) \(w): \(error)") }
            }
            let l = FaceMatch.prints(cg); say("\(n): \(l.count) faces described"); seen.append(l)
        }
        if seen.count > 1, let a = seen[0].first, let b = seen[1].first { say("two different people are alike by \(FaceMatch.alike(a, b))") }
    }
    private static func sheet(_ d: Data, _ name: String) {
        func int(_ at: Int) -> Int { d.subdata(in: at..<(at + 4)).withUnsafeBytes { Int($0.loadUnaligned(as: Int32.self)) } }
        let n = int(4); var at = 32 + n * 4, all = [Data](); for k in 0..<n { let l = int(32 + k * 4); all.append(d.subdata(in: at..<(at + l))); at += l }
        let f = UIGraphicsImageRendererFormat(); f.scale = 1
        save(UIGraphicsImageRenderer(size: CGSize(width: 720, height: 270), format: f).image { _ in
            for (i, k) in [0, n / 2, n - 1].enumerated() { UIImage(data: all[k])?.draw(in: CGRect(x: i * 240, y: 0, width: 240, height: 270)) }
        }, "clip-" + name.filter { $0.isLetter || $0.isNumber }); say("  \(n) pictures")
    }
}
#endif
