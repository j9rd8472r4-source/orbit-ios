import Combine
import Foundation
import SideKit

// Signal plays no music: Orbit's player does (Orbit/Player.swift). What is left here is how the video player takes the sound and
// gives it back.
final class Player {
    weak var video: VideoPlayer?
    func pause() { SideHub.shared.claim(.signal) }              // a video starts: the song stops
    func updateNowPlaying() { SideHub.shared.release(.signal) } // the video closed: the Lock Screen is the song's again
}

// Signal's own settings, apart from Orbit's.
let signalDefaults = UserDefaults(suiteName: "signal") ?? .standard
