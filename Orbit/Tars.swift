import AVFoundation
import Foundation
import UIKit

// MARS, Orbit's AI DJ (4.9; the class keeps its 4.8 name). The page (Web/mars.js) plans an hour-long broadcast from your
// own listening (Web/local.js tarsPlan) and writes his lines; this file carries them out, so a broadcast keeps going with
// the phone locked, when the page is asleep:
//  - a line is attached to a song id; it plays once, over the opening of that song, with the music ducked
//  - the sign-off plays when the first song after the plan starts (autoplay carries on; music never stops)
//  - playing anything else (a list, a radio) ends the broadcast quietly
// He doesn't speak. A line is robot blips: a chirp up, a blip every other letter at 30 letters a second (the page types
// the text in code style at the same pace), a boop down at the end. The notes come from the letters, so the same line
// always sounds the same. Made here as one short sound buffer per line (no files, no service, works offline).
final class Tars: NSObject {
    weak var player: Player?
    var onState: (([String: Any]) -> Void)?

    private var lines: [String: String] = [:]     // song id -> what he says as it starts
    private var planIds = Set<String>()
    private var lastPlanId: String?
    private var signoff: String?
    private var spoken = Set<String>()
    private var lastHeard: String?
    private(set) var onAir = false
    private var speakingText = ""
    private var seq = 0
    private var ducked = false
    /// Orbit 4.9.1: he only beeps while his page is open (the page says so with tarsBeeps). Everywhere else his lines
    /// show silently, the music isn't ducked, and nothing breaks the flow.
    /// 4.9.2: and only while his page is actually on screen: the app in the background, or the phone locked, is silent
    /// even if his page was the last thing open.
    var beepsOn = false { didSet { quietIfHidden() } }
    private var appActive = UIApplication.shared.applicationState == .active
    private var canBeep: Bool { beepsOn && appActive }
    private func quietIfHidden() { if !canBeep { stopSound(); setDuck(false) } }

    override init() {
        super.init()
        let nc = NotificationCenter.default
        nc.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.appActive = false; self?.quietIfHidden()
        }
        nc.addObserver(forName: UIApplication.didEnterBackgroundNotification, object: nil, queue: .main) { [weak self] _ in
            self?.appActive = false; self?.quietIfHidden()
        }
        nc.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            self?.appActive = true
        }
    }
    private var doneWork: DispatchWorkItem?

    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!
    private var attached = false

    // MARK: page -> MARS

    func start(ids: [String], lines: [String: String], signoff: String?) {
        stopSpeaking()
        planIds = Set(ids)
        lastPlanId = ids.last
        self.lines = lines
        self.signoff = signoff
        spoken = []
        lastHeard = nil
        onAir = true
        push()
    }

    func update(lines: [String: String], signoff: String?) {
        guard onAir else { return }
        for (id, text) in lines where !spoken.contains(id) { self.lines[id] = text }
        self.signoff = signoff
    }

    func end(say farewell: String? = nil) {
        guard onAir else { return }
        onAir = false
        lines = [:]; planIds = []; signoff = nil
        stopSpeaking()
        if let farewell, !farewell.isEmpty { say(farewell) }
        push()
    }

    // A line: blips now, the page types it. The newer line always wins.
    func say(_ text: String) {
        let text = String(text.prefix(400)).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        stopSound()
        seq += 1
        speakingText = text
        let (buffer, seconds) = Self.render(text, format: format)
        if canBeep {
            setDuck(true)
            playBuffer(buffer)
        }
        let mine = seq
        let work = DispatchWorkItem { [weak self] in
            guard let self, self.seq == mine else { return }
            self.speakingText = ""
            self.setDuck(false)
            self.push()
        }
        doneWork = work
        // the text stays up a moment after the last boop so it can be read
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds + 1.6, execute: work)
        push()
    }

    func stopSpeaking() {
        stopSound()
        doneWork?.cancel(); doneWork = nil
        speakingText = ""
        setDuck(false)
    }

    // MARK: player -> MARS

    func songStarted(_ track: Track) {
        guard onAir else { return }
        defer { lastHeard = track.id }
        if planIds.contains(track.id) {
            guard !spoken.contains(track.id) else { return }
            spoken.insert(track.id)
            if let line = lines[track.id] { say(line) }
            push()
        } else if lastHeard != nil, lastHeard == lastPlanId {
            let bye = signoff
            onAir = false
            lines = [:]; planIds = []; signoff = nil
            if let bye { say(bye) }
            push()
        }
    }

    func queueReplaced() { end() }

    // MARK: sound

    private func playBuffer(_ buffer: AVAudioPCMBuffer) {
        if !attached {
            engine.attach(node)
            engine.connect(node, to: engine.mainMixerNode, format: format)
            attached = true
        }
        do {
            try AVAudioSession.sharedInstance().setActive(true)
            if !engine.isRunning { try engine.start() }
        } catch { return }   // no sound this time; the text still shows
        node.scheduleBuffer(buffer, at: nil, options: .interrupts, completionHandler: nil)
        node.volume = 0.55
        node.play()
    }

    private func stopSound() {
        if attached, node.isPlaying { node.stop() }
    }

    // The same timing and notes as Web/mars.js (typeTimes, previewBlips).
    static func render(_ text: String, format: AVAudioFormat) -> (AVAudioPCMBuffer, Double) {
        let sr = format.sampleRate
        let notes: [Double] = [392, 440, 494, 523, 587, 659, 698, 784]
        var tones: [(at: Double, f0: Double, f1: Double, dur: Double, vol: Float)] = [(0.12, 660, 990, 0.07, 0.30), (0.22, 990, 1320, 0.09, 0.30)]
        var t = 0.55
        for (i, ch) in text.enumerated() {
            if i % 2 == 0, ch.isLetter || ch.isNumber, let v = String(ch).lowercased().unicodeScalars.first?.value {
                var f = notes[Int((v &* 7) % 8)]
                if ch.isUppercase { f *= 1.06 }
                tones.append((t, f, f * 0.9, 0.042, 0.22))
            }
            t += 1.0 / 30
            if ".!?".contains(ch) { t += 0.26 } else if ch == "," { t += 0.12 }
        }
        let end = t + 0.15
        tones.append((end, 523, 392, 0.12, 0.30))
        tones.append((end + 0.13, 392, 262, 0.22, 0.28))
        let total = end + 0.45
        let frames = AVAudioFrameCount(total * sr)
        let buf = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
        buf.frameLength = frames
        let out = buf.floatChannelData![0]
        for i in 0..<Int(frames) { out[i] = 0 }
        for tone in tones {
            let start = Int(tone.at * sr), n = Int(tone.dur * sr)
            var phase = 0.0
            for k in 0..<n where start + k < Int(frames) {
                let x = Double(k) / Double(n)
                let f = tone.f0 + (tone.f1 - tone.f0) * x
                phase += 2 * .pi * f / sr
                let s = sin(phase)
                let wave = 0.55 * (s >= 0 ? 1.0 : -1.0) + 0.45 * s           // square + sine: bright, not harsh
                let tt = Double(k) / sr
                let env = min(1, tt / 0.003) * exp(-tt / (tone.dur * 0.45))
                let crushed = (wave * env * 16).rounded() / 16                  // a little 5-bit grit
                out[start + k] += Float(crushed) * tone.vol
            }
        }
        for i in 0..<Int(frames) { out[i] = max(-1, min(1, out[i])) }
        return (buf, end + 0.35)
    }

    private func setDuck(_ on: Bool) {
        guard ducked != on else { return }
        ducked = on
        player?.duck(on)
    }

    func push() {
        onState?(["onAir": onAir, "speaking": !speakingText.isEmpty, "text": speakingText, "spoken": Array(spoken), "seq": seq])
    }
}
