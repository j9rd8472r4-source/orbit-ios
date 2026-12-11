import AVFoundation
import Foundation

// TARS, Orbit's broadcast companion (v1). The page (Web/tars.js) plans an hour-long broadcast from your own listening
// (Web/local.js tarsPlan) and writes his lines; this file only carries them out, so a broadcast keeps talking with the
// phone locked, when the page is asleep:
//  - a line is attached to a song id; it is spoken once, over the opening of that song, with the music ducked
//  - the sign-off is spoken when the first song after the plan starts (autoplay carries on; music never stops)
//  - playing anything else (a list, a radio) ends the broadcast quietly
// Lines that can't be spoken in time are simply skipped: speech never holds a song back.
// The voice is the best installed stock English voice (an Enhanced or Premium one if you downloaded it in iOS Settings ›
// Accessibility › Spoken Content › Voices), slightly slow and low: calm and deadpan, no robot effects.
final class Tars: NSObject, AVSpeechSynthesizerDelegate {
    weak var player: Player?
    var onState: (([String: Any]) -> Void)?

    private let synth = AVSpeechSynthesizer()
    private var lines: [String: String] = [:]     // song id -> what he says as it starts
    private var planIds = Set<String>()
    private var lastPlanId: String?
    private var signoff: String?
    private var spoken = Set<String>()
    private var lastHeard: String?
    private(set) var onAir = false
    private var speakingText = ""
    private var ducked = false

    override init() {
        super.init()
        synth.delegate = self
    }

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
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
        try? AVAudioSession.sharedInstance().setActive(true)
        let u = AVSpeechUtterance(string: text)
        u.voice = Self.voice
        u.rate = 0.47                 // a touch slower than normal speech: unhurried
        u.pitchMultiplier = 0.88      // a little lower: mature, steady
        u.preUtteranceDelay = 0.15
        u.volume = 1
        speakingText = text
        setDuck(true)
        synth.speak(u)
        push()
    }

    func stopSpeaking() {
        if synth.isSpeaking { synth.stopSpeaking(at: .immediate) }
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

    // MARK: speech

    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) { finished(utterance) }
    func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) { finished(utterance) }
    private func finished(_ u: AVSpeechUtterance) {
        DispatchQueue.main.async {
            guard u.speechString == self.speakingText else { return }   // a newer line took over
            self.speakingText = ""
            self.setDuck(false)
            self.push()
        }
    }

    private func setDuck(_ on: Bool) {
        guard ducked != on else { return }
        ducked = on
        player?.duck(on)
    }

    func push() {
        onState?(["onAir": onAir, "speaking": !speakingText.isEmpty, "text": speakingText, "spoken": Array(spoken)])
    }

    // The steadiest stock voice installed: Premium, then Enhanced, then default quality; male US/UK voices first.
    static let voice: AVSpeechSynthesisVoice? = {
        let preferred = ["Evan", "Nathan", "Tom", "Aaron", "Alex", "Daniel", "Arthur", "Oliver", "Fred"]
        let english = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") }
        func score(_ v: AVSpeechSynthesisVoice) -> Int {
            var s = 0
            switch v.quality {
            case .premium: s += 300
            case .enhanced: s += 200
            default: s += 100
            }
            if let i = preferred.firstIndex(where: { v.name.hasPrefix($0) }) { s += 50 - i }
            if v.gender == .male { s += 20 }
            if v.language == "en-US" { s += 5 } else if v.language == "en-GB" { s += 3 }
            if #available(iOS 17.0, *), v.voiceTraits.contains(.isNoveltyVoice) { s -= 1000 }
            return s
        }
        return english.max { score($0) < score($1) } ?? AVSpeechSynthesisVoice(language: "en-US")
    }()
}
