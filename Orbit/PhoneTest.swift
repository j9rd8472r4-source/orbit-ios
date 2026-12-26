#if targetEnvironment(simulator) && !SIGNAL && !VIDEOS
import UIKit
import WebKit
import MediaPlayer
import AVFoundation
#if SIDES
import SideKit
import Splashdown
#endif

// Never in the app you install: only in the iPhone simulator, and only when started with ORBIT_TEST=1 (.github/workflows/build-ipa.yml,
// "simulator"). Opens the real pages, makes the real pictures, plays a real song, leaves the app, and writes down what happened
// in Documents/test. A file in Documents/want asks the script outside for a screenshot of that name.
@MainActor enum PhoneTest {
    private static let docs = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
    private static let out = docs.appendingPathComponent("test"), want = docs.appendingPathComponent("want")
    private static var started = false

    static func start(_ player: Player) {
        let what = ProcessInfo.processInfo.environment["ORBIT_TEST"]
        guard !started, what == "1" || what == "sides" else { return }
        started = true
        for d in [out, want] { try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true) }
        #if SPUTNIK
        Task { await rest(10); await sputnik(player); say("DONE") }
        #else
        #if SIDES
        if what == "sides" { Task { await rest(12); await sides(player); say("DONE") }; return }
        #endif
        Task { await rest(12); await pages(player); await parts(); say("DONE") }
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
    private static func web(_ page: String = "orbit://app/") -> WKWebView? {
        func look(_ v: UIView) -> WKWebView? { if let w = v as? WKWebView, w.url?.absoluteString.hasPrefix(page) == true { return w }; for s in v.subviews { if let w = look(s) { return w } }; return nil }
        for case let s as UIWindowScene in UIApplication.shared.connectedScenes { for w in s.windows { if let f = look(w) { return f } } }
        return nil
    }
    private static func js(_ code: String, _ page: String = "orbit://app/") async -> String {
        guard let w = web(page) else { return "no page" }
        do { return String(describing: try await w.callAsyncJavaScript(code, arguments: [:], in: nil, contentWorld: .page) ?? "nil") } catch { return "JS ERROR \(error.localizedDescription) \((error as NSError).userInfo["WKJavaScriptExceptionMessage"] ?? "")" }
    }
    private static func save(_ i: UIImage, _ name: String) { try? i.jpegData(compressionQuality: 0.7)?.write(to: out.appendingPathComponent(name + ".jpg")) }

    private static func pages(_ player: Player) async {
        say("page " + (await js("return document.title + ' ' + innerWidth + 'x' + innerHeight + ' song-reader ' + typeof OrbitEar + ' pictures ' + typeof ArtistTop")))
        await shot("home")
        for (n, id) in [("weeknd", "UClYV6hHlupm_S_ObS1W-DYw"), ("sabrina", "UCz51ZodJbYUNfkdPHOjJKKw"), ("thxsomch", "")] {
            let found = id.isEmpty ? "const r = await call('search', 'ThxSoMch'); const l = JSON.stringify(r); const m = l.match(/UC[A-Za-z0-9_-]{22}/); if (!m) return 'none ' + l.slice(0, 200); const id = m[0];" : "const id = '\(id)';"
            say("\(n) " + (await js(found + " go('artist', id); await new Promise(r => setTimeout(r, 2500)); return id")))
            await shot("\(n)-early"); await rest(9)
            say("\(n) " + (await js("const e = document.querySelector('.screen:not([hidden]) .at'); return e && e._live ? JSON.stringify({ ...e._live.state(), name: e.querySelector('h1').textContent }) : 'no artist page ' + document.querySelector('.screen:not([hidden])').innerText.slice(0, 200)")))
            await shot("\(n)-later")
        }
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

    #if SIDES
    // Magneto: turning to every side and back, one sound at a time, and what the old Signal leaves in the keychain
    private static func sides(_ player: Player) async {
        let hub = SideHub.shared, signal = "orbit://signal", splash = "splash://"
        func ok(_ b: Bool, _ what: String) { say((b ? "ok   " : "FAIL ") + what) }
        func tap(_ side: String, _ page: String) async { _ = await js("document.querySelector('.side-marks [data-side=\(side)]').click(); return 1", page) }
        await shot("sides-orbit")
        say("play " + (await js("const a = await call('artist', 'UClYV6hHlupm_S_ObS1W-DYw'); play(a.songs, 0); return a.songs[0].title"))); await rest(12)
        say("song playing \(player.isPlaying), sound \(hub.sound), strip \(hub.song.map { $0.title } ?? "none")")
        // what the old app leaves behind
        let library = "SIGNAL1:r" + Data(#"{"savedVideos":[{"id":"AAAAAAAAAAA","title":"Moved"}],"vHideShorts":true}"#.utf8).base64EncodedString()
        let session = #"[{"name":"SAPISID","value":"made-up","domain":".youtube.com","path":"/","secure":true,"http":false,"end":4000000000}]"#
        for (name, text) in [("library", library), ("session", session)] {
            let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "app.signal.move", kSecAttrAccount as String: name, kSecValueData as String: Data(text.utf8)]
            SecItemDelete(q as CFDictionary); say("keychain \(name): \(SecItemAdd(q as CFDictionary, nil))")
        }
        await tap("signal", "orbit://app/"); await rest(10)
        ok(web(signal) != nil, "Signal opens"); await shot("sides-signal")
        say("signal " + (await js("return JSON.stringify({ size: innerWidth + 'x' + innerHeight, side: appSides, cards: document.querySelectorAll('.vsignal-card').length, strip: (document.querySelector('#songstrip b') || {}).textContent, toast: document.querySelector('#toast').innerText, hidden: document.hidden, noShorts: document.documentElement.classList.contains('no-shorts') })", signal)))
        say("orbit underneath " + (await js("return JSON.stringify({ hidden: document.hidden, playing: P.playing })")))
        ok(await js("return (await call('vSaved')).some(v => v.id === 'AAAAAAAAAAA')", signal) == "1", "the old library arrived")
        say("video " + (await js("const v = (await call('vSearch', 'lighthouse').catch(() => null)); const all = JSON.stringify(v || '').match(/\"id\":\"([\\w-]{11})\"/); if (!all) return 'no video found'; playVideo({ id: all[1], title: 'Test', channel: 'Test' }); return all[1]", signal))); await rest(15)
        say("video on: sound \(hub.sound), song playing \(player.isPlaying), Lock Screen \(MPNowPlayingInfoCenter.default().nowPlayingInfo?[MPMediaItemPropertyTitle] ?? "-")"); await shot("sides-video")
        hub.open?(.splashdown, CGPoint(x: 120, y: 80)); await rest(0.2); await shot("sides-turning"); await rest(8)
        ok(web(splash) != nil, "Splashdown opens"); await shot("sides-splashdown")
        say("splashdown " + (await js("return innerWidth + 'x' + innerHeight + ' ' + document.body.innerText.slice(0, 200)", splash)))
        SplashdownSide.shared.openSwitch?(CGRect(x: 60, y: 60, width: 44, height: 44)); await rest(1); await shot("sides-tray")
        hub.open?(.orbit, CGPoint(x: 80, y: 120)); await rest(3); await shot("sides-back")
        ok(hub.sound == .orbit, "Orbit has the sound again"); say("orbit " + (await js("return JSON.stringify({ hidden: document.hidden, covered: document.documentElement.classList.contains('covered'), song: current() && current().title })")))
        for _ in 0..<3 { for s in SideID.allCases { hub.open?(s, CGPoint(x: 80, y: 80)); await rest(0.9) } }
        hub.open?(.orbit, CGPoint(x: 80, y: 80)); await rest(2); ok(await js("return document.hidden") == "0", "ten quick turns later Orbit is on top and drawing"); await shot("sides-end")
    }
    #endif

    // the pieces on their own
    private static func parts() async {
        // the native song reader against numbers made by tests/lib/ear-measure.js (tests/ear-native.js writes both files)
        let wav = docs.appendingPathComponent("ear-test.wav")
        if FileManager.default.fileExists(atPath: wav.path) {
            let t = Date(); if let d = await SongEar.answer(file: wav) { try? d.write(to: out.appendingPathComponent("ear.bin")); say(String(format: "read a song in %.2f s, %d bytes", Date().timeIntervalSince(t), d.count)) } else { say("FAIL song not read") }
        } else { say("no test song") }
        if FileManager.default.fileExists(atPath: wav.path) {
            let t = Date(), d = await SongEar.band(file: wav); say(String(format: "who plays: %.1f s, ", Date().timeIntervalSince(t)) + (d.flatMap { String(data: $0.prefix(500), encoding: .utf8) } ?? "FAIL nothing"))
        }
        // the best picture of them without their own photo: which one it picks from the video stills
        for n in ["Ye", "ThxSoMch", "Sabrina Carpenter", "Frank Ocean", "Tyler, The Creator", "Boards of Canada", "Deftones", "Daft Punk"] {
            for k in 0..<2 {
                let t = Date()
                do { let d = try await ArtistLoop.shared.makePhoto(n, "", [], k); sheet(d, "photo-\(k)-" + n); say(String(format: "photo %d %@: %.1f s", k, n, Date().timeIntervalSince(t))) }
                catch { say("photo \(k) \(n): none (\(error))"); break }
            }
        }
        for n in ["Taylor Swift", "Sabrina Carpenter", "Kendrick Lamar"] {
            let t = Date()
            do { let d = try await ArtistLoop.shared.makeClip(n); sheet(d, n); say(String(format: "clip %@: %.1f s, %.1f MB", n, Date().timeIntervalSince(t), Double(d.count) / 1e6)) }
            catch { say(String(format: "clip %@: none (%@), %.1f s", n, String(describing: error), Date().timeIntervalSince(t))) }
        }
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
