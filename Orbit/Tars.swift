import AVFoundation
import Foundation

// MARS (named TARS in 4.8.0), Orbit's broadcast companion. The page (Web/tars.js) plans an hour-long broadcast from your own listening
// (Web/local.js tarsPlan) and writes his lines; this file only carries them out, so a broadcast keeps talking with the
// phone locked, when the page is asleep:
//  - a line is attached to a song id; it is spoken once, over the opening of that song, with the music ducked
//  - the sign-off is spoken when the first song after the plan starts (autoplay carries on; music never stops)
//  - playing anything else (a list, a radio) ends the broadcast quietly
// Lines that can't be said in time are simply skipped: he never holds a song back.
// 4.8.1: he no longer speaks. Each line is played as robot beeps (Beeper below) while the page types it out as code.
final class Tars: NSObject {
    weak var player: Player?
    var onState: (([String: Any]) -> Void)?

    private let beeper = Beeper()
    private var lineToken = 0
    private var lines: [String: String] = [:]     // song id -> what he says as it starts
    private var planIds = Set<String>()
    private var lastPlanId: String?
    private var signoff: String?
    private var spoken = Set<String>()
    private var lastHeard: String?
    private(set) var onAir = false
    private var speakingText = ""
    private var ducked = false

    // MARK: page -> TARS

    // A new broadcast: its songs (in order), the lines keyed by song id, the sign-off. The page then plays the songs.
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

    // New wording for the songs still to come (humour or honesty changed mid-broadcast).
    func update(lines: [String: String], signoff: String?) {
        guard onAir else { return }
        for (id, text) in lines where !spoken.contains(id) { self.lines[id] = text }
        self.signoff = signoff
    }

    // You ended it, or played something else: music carries on, he goes quiet.
    func end(say farewell: String? = nil) {
        guard onAir else { return }
        onAir = false
        lines = [:]; planIds = []; signoff = nil
        stopSpeaking()
        if let farewell, !farewell.isEmpty { say(farewell) }
        push()
    }

    // A one-off line (a settings change acknowledged). Never queued behind another: the newer one wins.
    func say(_ text: String) {
        let text = String(text.prefix(400)).trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        try? AVAudioSession.sharedInstance().setActive(true)
        lineToken += 1
        let token = lineToken
        speakingText = text
        setDuck(true)
        push()
        beeper.play(text) { [weak self] in
            guard let self, self.lineToken == token else { return }   // a newer line took over
            self.speakingText = ""
            self.setDuck(false)
            self.push()
        }
    }

    func stopSpeaking() {
        lineToken += 1
        beeper.stop()
        speakingText = ""
        setDuck(false)
    }

    // MARK: player -> TARS

    // A song's audio actually started (Player.onSongAudible).
    func songStarted(_ track: Track) {
        guard onAir else { return }
        defer { lastHeard = track.id }
        if planIds.contains(track.id) {
            guard !spoken.contains(track.id) else { return }
            spoken.insert(track.id)
            if let line = lines[track.id] { say(line) }
            push()
        } else if lastHeard != nil, lastHeard == lastPlanId {
            // the last song of the plan finished and autoplay moved on: sign off, the music keeps going
            let bye = signoff
            onAir = false
            lines = [:]; planIds = []; signoff = nil
            if let bye { say(bye) }
            push()
        }
    }

    // The queue was replaced by something you chose: the broadcast is over.
    func queueReplaced() { end() }

    private func setDuck(_ on: Bool) {
        guard ducked != on else { return }
        ducked = on
        player?.duck(on)
    }

    func push() {
        onState?(["onAir": onAir, "speaking": !speakingText.isEmpty, "text": speakingText, "spoken": Array(spoken)])
    }

}

// A line as robot beeps: a chirp up, one short blip per letter or digit (pitch from the character, so a line always
// sounds the same), a chirp down. Rendered into one buffer and played through its own engine, so it works locked.
// The page types the line at the same pace (tars.js BEEP_LEAD / BEEP_CHAR): keep the two in step.
final class Beeper {
    static let lead = 0.15, perChar = 0.04
    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44_100, channels: 1)!

    init() {
        engine.attach(node)
        engine.connect(node, to: engine.mainMixerNode, format: format)
    }

    func play(_ text: String, done: @escaping () -> Void) {
        let buffer = render(text)
        let seconds = Double(buffer.frameLength) / format.sampleRate
        node.stop()
        if !engine.isRunning { try? engine.start() }   // stops on route changes; started again on the next line
        if engine.isRunning {
            node.scheduleBuffer(buffer, at: nil, options: [])
            node.play()
        }
        // timed rather than the buffer's own callback: the line ends on time even if the engine couldn't start
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: done)
    }

    func stop() { node.stop() }

    private func render(_ text: String) -> AVAudioPCMBuffer {
        let rate = format.sampleRate
        let scale = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51]   // C major pentatonic
        var notes: [(at: Double, from: Double, to: Double, length: Double)] = [(0, 660, 1320, 0.11)]
        var t = Self.lead
        for ch in text.unicodeScalars {
            if CharacterSet.alphanumerics.contains(ch) {
                let f = scale[Int(ch.value) % scale.count]
                notes.append((t, f, f, 0.028))
            }
            t += Self.perChar
        }
        notes.append((t + 0.04, 1320, 520, 0.16))
        let frames = AVAudioFrameCount((t + 0.24) * rate)
        let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames)!
        buffer.frameLength = frames
        let out = buffer.floatChannelData![0]
        for i in 0..<Int(frames) { out[i] = 0 }
        for n in notes {
            let start = Int(n.at * rate), length = Int(n.length * rate)
            var phase = 0.0
            for k in 0..<length where start + k < Int(frames) {
                let x = Double(k) / Double(length)
                phase += 2 * .pi * (n.from + (n.to - n.from) * x) / rate
                let wave = sin(phase) * 0.75 + (sin(phase) > 0 ? 0.25 : -0.25)   // a touch of square: robotic, still soft
                out[start + k] += Float(wave * min(1, x * 12) * (1 - x) * 0.22)
            }
        }
        return buffer
    }
}
