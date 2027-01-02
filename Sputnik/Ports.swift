#if SPUTNIK
import AVFoundation
import CoreHaptics
import UIKit
import WebKit

// Spare connections between a design and the phone, so an idea that needs its own sound, vibration or files doesn't need a new
// install. In the page: await sputnik.call('sound.play', { file: 'beep.m4a' }). An error comes back as a rejected promise.
// Events go to sputnik.on[name](values): sound.end, voice.start, voice.end, deck.end.
//
//   info                                                what this app can do
//   sound.play  id file|data|url volume rate loop at    a sound of its own over the music (a file of the design, base64, or https)
//   sound.set   id volume over rate ; sound.stop id fade
//   music.level to over                                 the music's own volume, 0 to 1
//   deck.load   deck song ; deck.play deck at rate level ; deck.set deck level rate low mid high over ; deck.stop deck ; deck.where
//               two extra players for downloaded songs, with speed (same pitch) and equaliser: real mixing
//   voice.say   text voice rate pitch volume ; voice.stop ; voice.list
//   haptic.play events [{ t, power, sharp, long }] ; haptic.stop
//   file.put    name text|data ; file.get name as ; file.list ; file.remove name      50 MB for all designs together
//   lock.say    text seconds                            a line on the Lock Screen
//   screen.awake on ; share text|file ; copy text
final class Ports: NSObject, WKScriptMessageHandlerWithReply, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    static let names = ["info", "sound.play", "sound.set", "sound.stop", "music.level", "deck.load", "deck.play", "deck.set", "deck.stop", "deck.where", "voice.say", "voice.stop", "voice.list",
                        "haptic.play", "haptic.stop", "file.put", "file.get", "file.list", "file.remove", "lock.say", "screen.awake", "share", "copy"]
    weak var player: Player?
    weak var web: WKWebView?
    private struct Failure: LocalizedError { let errorDescription: String?; init(_ s: String) { errorDescription = s } }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage, replyHandler: @escaping (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, m.frameInfo.securityOrigin.protocol == "orbit", let b = m.body as? [String: Any], let name = b["name"] as? String else { return replyHandler(nil, "Not a call.") }
        let v = b["values"] as? [String: Any] ?? [:]
        Task { @MainActor in
            do { replyHandler(try await self.answer(name, v) ?? NSNull(), nil) }
            catch { Diary.note("port", "\(name): \(error.localizedDescription)"); replyHandler(nil, "\(name): \(error.localizedDescription)") }
        }
    }
    private func tell(_ event: String, _ values: [String: Any]) {
        guard let d = try? JSONSerialization.data(withJSONObject: values), let j = String(data: d, encoding: .utf8) else { return }
        DispatchQueue.main.async { self.web?.evaluateJavaScript("window.sputnik && sputnik.on['\(event)'] && sputnik.on['\(event)'](\(j))", completionHandler: nil) }
    }
    private func num(_ v: [String: Any], _ k: String, _ normal: Double, _ low: Double, _ high: Double) -> Double {
        guard let n = (v[k] as? NSNumber)?.doubleValue, n.isFinite else { return normal }
        return min(high, max(low, n))
    }

    @MainActor private func answer(_ name: String, _ v: [String: Any]) async throws -> Any? {
        let id = String((v["id"] as? String ?? "1").prefix(40))
        switch name {
        case "info": return ["engine": Sputnik.engine, "calls": Self.names, "haptics": CHHapticEngine.capabilitiesForHardware().supportsHaptics, "ios": UIDevice.current.systemVersion, "build": Diary.version] as [String: Any]

        case "sound.play":
            let d = try await bytes(v), p = try AVAudioPlayer(data: d)
            if sounds.count >= 12, let old = sounds.first(where: { !$0.value.isPlaying }) ?? sounds.first { old.value.stop(); sounds[old.key] = nil }
            sounds[id]?.stop(); sounds[id] = p; p.delegate = self
            p.volume = Float(num(v, "volume", 1, 0, 1)); p.enableRate = true; p.rate = Float(num(v, "rate", 1, 0.5, 2)); p.numberOfLoops = (v["loop"] as? Bool ?? false) ? -1 : 0
            p.currentTime = num(v, "at", 0, 0, 36000); p.prepareToPlay(); try? AVAudioSession.sharedInstance().setActive(true)
            guard p.play() else { throw Failure("the phone refused to play it") }
            return ["seconds": p.duration]
        case "sound.set":
            guard let p = sounds[id] else { return false }
            if v["volume"] != nil { p.setVolume(Float(num(v, "volume", 1, 0, 1)), fadeDuration: num(v, "over", 0, 0, 60)) }
            if v["rate"] != nil { p.rate = Float(num(v, "rate", 1, 0.5, 2)) }
            return true
        case "sound.stop":
            let fade = num(v, "fade", 0, 0, 30), these = v["id"] == nil ? Array(sounds.keys) : [id]
            for k in these { guard let p = sounds[k] else { continue }; p.setVolume(0, fadeDuration: fade); DispatchQueue.main.asyncAfter(deadline: .now() + fade) { p.stop(); if self.sounds[k] === p { self.sounds[k] = nil } } }
            return these.count
        case "music.level": player?.fade(to: Float(num(v, "to", 1, 0, 1)), over: num(v, "over", 0.3, 0, 60)); return nil

        case "deck.load":
            let song = v["song"] as? String ?? ""
            guard let f = Downloads.shared.file(for: song) else { throw Failure("that song isn't on the phone") }
            return ["seconds": try deck(v).load(f)]
        case "deck.play": try deck(v).play(at: num(v, "at", 0, 0, 36000), rate: Float(num(v, "rate", 1, 0.5, 2)), level: Float(num(v, "level", 1, 0, 1))) { [weak self] in self?.tell("deck.end", ["deck": v["deck"] ?? "a"]) }; return nil
        case "deck.set":
            let k = try deck(v); k.set(rate: v["rate"] == nil ? nil : Float(num(v, "rate", 1, 0.5, 2)), level: v["level"] == nil ? nil : Float(num(v, "level", 1, 0, 1)),
                                       eq: ["low", "mid", "high"].map { v[$0] == nil ? nil : Float(num(v, $0, 0, -40, 12)) }, over: num(v, "over", 0, 0, 60)); return nil
        case "deck.stop": try deck(v).stop(); if !decks.values.contains(where: { $0.playing }) { engine.pause() }; return nil
        case "deck.where": return Dictionary(uniqueKeysWithValues: decks.map { ($0.key, ["at": $0.value.at, "playing": $0.value.playing] as [String: Any]) })

        case "voice.say":
            let u = AVSpeechUtterance(string: String((v["text"] as? String ?? "").prefix(1000)))
            if let n = v["voice"] as? String { u.voice = AVSpeechSynthesisVoice(identifier: n) ?? AVSpeechSynthesisVoice(language: n) }
            u.rate = Float(num(v, "rate", Double(AVSpeechUtteranceDefaultSpeechRate), 0, 1)); u.pitchMultiplier = Float(num(v, "pitch", 1, 0.5, 2)); u.volume = Float(num(v, "volume", 1, 0, 1))
            speaker.delegate = self; speaker.usesApplicationAudioSession = true; speaker.speak(u); return nil
        case "voice.stop": speaker.stopSpeaking(at: .immediate); return nil
        case "voice.list": return AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix(v["language"] as? String ?? "en") }.map { ["id": $0.identifier, "name": $0.name, "language": $0.language, "quality": $0.quality.rawValue] as [String: Any] }

        case "haptic.play":
            guard CHHapticEngine.capabilitiesForHardware().supportsHaptics, Engine.on(.haptics) else { return false }
            let e = (v["events"] as? [[String: Any]] ?? []).prefix(200).map { x -> CHHapticEvent in
                let long = num(x, "long", 0, 0, 10), p = [CHHapticEventParameter(parameterID: .hapticIntensity, value: Float(num(x, "power", 1, 0, 1))), CHHapticEventParameter(parameterID: .hapticSharpness, value: Float(num(x, "sharp", 0.5, 0, 1)))]
                return long > 0 ? CHHapticEvent(eventType: .hapticContinuous, parameters: p, relativeTime: num(x, "t", 0, 0, 60), duration: long) : CHHapticEvent(eventType: .hapticTransient, parameters: p, relativeTime: num(x, "t", 0, 0, 60))
            }
            guard !e.isEmpty else { return false }
            if touch == nil { touch = try CHHapticEngine(audioSession: .sharedInstance()); touch?.playsHapticsOnly = true; touch?.isAutoShutdownEnabled = true; touch?.resetHandler = { [weak self] in DispatchQueue.main.async { self?.touch = nil } } }
            try await touch?.start()
            touchPlayer = try touch?.makePlayer(with: CHHapticPattern(events: Array(e), parameters: [])); try touchPlayer?.start(atTime: CHHapticTimeImmediate); return true
        case "haptic.stop": try? touchPlayer?.stop(atTime: CHHapticTimeImmediate); return nil

        case "file.put":
            let f = try file(v), d: Data
            if let t = v["text"] as? String { d = Data(t.utf8) } else if let s = v["data"] as? String, let x = Data(base64Encoded: s) { d = x } else { throw Failure("no text or data") }
            guard Diary.size(of: Self.files) + Int64(d.count) < 50_000_000 else { throw Failure("no room: 50 MB is the limit") }
            try d.write(to: f, options: .atomic); return d.count
        case "file.get": guard let d = try? Data(contentsOf: file(v)) else { return nil }; return v["as"] as? String == "data" ? d.base64EncodedString() : String(decoding: d, as: UTF8.self)
        case "file.list": return ((try? FileManager.default.contentsOfDirectory(atPath: Self.files.path)) ?? []).sorted()
        case "file.remove": try? FileManager.default.removeItem(at: file(v)); return nil

        case "lock.say": player?.sayOnLock((v["text"] as? String).map { String($0.prefix(140)) }, for: num(v, "seconds", 8, 1, 120)); return nil
        case "screen.awake": UIApplication.shared.isIdleTimerDisabled = v["on"] as? Bool ?? false; return nil
        case "copy": UIPasteboard.general.string = String((v["text"] as? String ?? "").prefix(200_000)); return nil
        case "share":
            let what: Any = v["name"] == nil ? String((v["text"] as? String ?? "").prefix(200_000)) : try file(v)
            presentOnTop(UIActivityViewController(activityItems: [what], applicationActivities: nil)); return nil
        default: throw Failure("this Sputnik doesn't have that yet")
        }
    }
    /// Another design opens: nothing of the last one goes on playing.
    func quiet() {
        sounds.values.forEach { $0.stop() }; sounds = [:]; decks.values.forEach { $0.stop() }; if !decks.isEmpty { engine.stop(); decks.values.forEach { $0.leave() }; decks = [:] }
        speaker.stopSpeaking(at: .immediate); try? touchPlayer?.stop(atTime: CHHapticTimeImmediate); UIApplication.shared.isIdleTimerDisabled = false; player?.fade(to: 1, over: 0.3); player?.sayOnLock(nil, for: 0)
    }

    private var sounds = [String: AVAudioPlayer]()
    private var touch: CHHapticEngine?, touchPlayer: CHHapticPatternPlayer?
    private let speaker = AVSpeechSynthesizer()
    func audioPlayerDidFinishPlaying(_ p: AVAudioPlayer, successfully: Bool) { if let k = sounds.first(where: { $0.value === p })?.key { sounds[k] = nil; tell("sound.end", ["id": k]) } }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didStart u: AVSpeechUtterance) { tell("voice.start", [:]) }
    func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { tell("voice.end", [:]) }

    private func bytes(_ v: [String: Any]) async throws -> Data {
        if let n = v["file"] as? String { if let d = Sputnik.shared.serve(n) { return d }; if let d = try? Data(contentsOf: file(["name": n])) { return d }; throw Failure("no file \(n)") }
        if let s = v["data"] as? String { if let d = Data(base64Encoded: s.components(separatedBy: "base64,").last ?? s) { return d }; throw Failure("not base64") }
        guard let s = v["url"] as? String, let u = URL(string: s), u.scheme == "https" else { throw Failure("no file, data or https address") }
        let (d, r) = try await URLSession.shared.data(from: u); guard (r as? HTTPURLResponse)?.statusCode == 200, d.count < 40_000_000 else { throw Failure("the address didn't give a sound") }
        return d
    }
    static let files: URL = { let d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Design files", isDirectory: true); try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true); return d }()
    private func file(_ v: [String: Any]) throws -> URL {
        guard let n = v["name"] as? String, DesignStore.isName(n) else { throw Failure("a name like notes.json") }
        return Self.files.appendingPathComponent(n)
    }

    // MARK: - decks

    private let engine = AVAudioEngine()
    private var decks = [String: Deck]()
    private func deck(_ v: [String: Any]) throws -> Deck {
        let k = v["deck"] as? String ?? "a"; guard ["a", "b"].contains(k) else { throw Failure("deck a or b") }
        if let d = decks[k] { return d }
        let d = Deck(engine); decks[k] = d; return d
    }
    private final class Deck {
        private let engine: AVAudioEngine, node = AVAudioPlayerNode(), speed = AVAudioUnitTimePitch(), eq = AVAudioUnitEQ(numberOfBands: 3)
        private var file: AVAudioFile?, from = 0.0, turn = 0, ramp: Timer?
        private var nodes: [AVAudioNode] { [node, speed, eq] }
        init(_ e: AVAudioEngine) {
            engine = e; nodes.forEach { e.attach($0) }
            let kinds: [AVAudioUnitEQFilterType] = [.lowShelf, .parametric, .highShelf], places: [Float] = [200, 1000, 4000]
            for (i, b) in eq.bands.enumerated() { b.filterType = kinds[i]; b.frequency = places[i]; b.bandwidth = 1.5; b.gain = 0; b.bypass = false }
        }
        func leave() { ramp?.invalidate(); nodes.forEach { engine.detach($0) } }
        func load(_ u: URL) throws -> Double {
            stop(); let f = try AVAudioFile(forReading: u); file = f
            let format = f.processingFormat
            engine.connect(node, to: speed, format: format); engine.connect(speed, to: eq, format: format); engine.connect(eq, to: engine.mainMixerNode, format: format)
            return Double(f.length) / format.sampleRate
        }
        func play(at s: Double, rate: Float, level: Float, end: @escaping () -> Void) throws {
            guard let f = file else { throw Failure("load a song first") }
            turn += 1; let mine = turn, r = f.processingFormat.sampleRate, start = AVAudioFramePosition(s * r); guard start < f.length else { throw Failure("past the end of the song") }
            node.stop(); from = s; speed.rate = rate; node.volume = level
            try AVAudioSession.sharedInstance().setActive(true)
            if !engine.isRunning { try engine.start() }
            node.scheduleSegment(f, startingFrame: start, frameCount: AVAudioFrameCount(f.length - start), at: nil, completionCallbackType: .dataPlayedBack) { [weak self] _ in DispatchQueue.main.async { if self?.turn == mine { self?.node.stop(); end() } } }
            node.play()
        }
        func set(rate: Float?, level: Float?, eq g: [Float?], over: Double) {
            ramp?.invalidate(); let r0 = speed.rate, l0 = node.volume, g0 = eq.bands.map(\.gain), steps = max(1, Int(over / 0.03)); var n = 0
            func go() { n += 1; let k = Float(n) / Float(steps); if let rate { speed.rate = r0 + (rate - r0) * k }; if let level { node.volume = l0 + (level - l0) * k }; for i in 0..<3 { if let x = g[i] { eq.bands[i].gain = g0[i] + (x - g0[i]) * k } } }
            if steps == 1 { return go() }
            ramp = Timer.scheduledTimer(withTimeInterval: over / Double(steps), repeats: true) { t in go(); if n >= steps { t.invalidate() } }
        }
        func stop() { turn += 1; ramp?.invalidate(); node.stop() }
        var playing: Bool { node.isPlaying }
        var at: Double {
            guard let f = file, let t = node.lastRenderTime, t.isSampleTimeValid, let p = node.playerTime(forNodeTime: t) else { return from }
            return min(Double(f.length) / f.processingFormat.sampleRate, from + Double(p.sampleTime) / p.sampleRate)
        }
    }
}
#endif
