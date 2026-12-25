import UIKit
import AVFoundation
#if canImport(ActivityKit)
import ActivityKit
#endif

// Orbit's Live Activity (Lock Screen, Dynamic Island, CarPlay Dashboard, Apple Watch Smart Stack) for the song that's playing. Player feeds it; it keeps no playback
// state of its own. It is updated only when something it shows changes (song, play/pause, a seek, the cover arriving):
// the progress bar and clock draw themselves from `start`, so nothing is sent while a song simply plays.
// - one activity per listening session: iOS only lets an app start one while it's in front, so it starts there and then
//   follows songs in the background (AirPods, Control Center, autoplay all go through Player, so they update it too)
// - swiped away by the user: it stays away until they start something new in Orbit
// - ends when playback stops; leftovers from a killed app are ended at the next launch, and a stale date makes iOS dim it
//   if the app is gone when the song should have ended
// It sits beside the native Now Playing controls (which stay exactly as they were); iOS Settings › Orbit › Live
// Activities turns it off.
// Only the Orbit target declares NSSupportsLiveActivities; in Signal and Videos (same code) everything here is a no-op.
final class PlaybackActivity {
    static let supported = Bundle.main.object(forInfoDictionaryKey: "NSSupportsLiveActivities") as? Bool == true

    // Orbit 5.0: iOS Settings › Orbit › Live Activity. "car" (default): only while the sound goes to a car (CarPlay or a
    // car stereo), so it shows on the CarPlay Dashboard (iOS 26) and the Lock Screen stays clean otherwise. "always": also
    // the Apple Watch Smart Stack (watchOS 11) and the Lock Screen. "off": never (4.2-4.9 behaviour).
    static let modeKey = "orbit.live"
    static var mode: String { UserDefaults.standard.string(forKey: modeKey) ?? "car" }
    static var inCar: Bool {
        AVAudioSession.sharedInstance().currentRoute.outputs.contains { $0.portType == .carAudio }
    }
    static var wanted: Bool {
        switch mode { case "always": return true; case "off": return false; default: return inCar }
    }
    private var activity: AnyObject?            // Activity<OrbitPlaybackAttributes> (iOS 16.2+)
    private var sent: OrbitPlaybackState?       // what the activity shows now
    private var wanted: OrbitPlaybackState?     // what it should show (kept for when the app comes to the front)
    private var dismissed = false

    init() {
        guard Self.supported, #available(iOS 16.2, *) else { return }
        for old in Activity<OrbitPlaybackAttributes>.activities { Task { await old.end(nil, dismissalPolicy: .immediate) } }
        NotificationCenter.default.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: .main) { [weak self] _ in
            guard let self, let w = self.wanted, self.activity == nil else { return }
            self.show(w)
        }
    }

    // The user started something (a list, a radio): a swiped-away activity may come back.
    func newSession() { dismissed = false }

    func show(_ state: OrbitPlaybackState?) {
        guard Self.supported, #available(iOS 16.2, *) else { return }
        guard let state else { return end() }
        wanted = state
        guard state != sent else { return }
        // stale (shown dimmed if no update comes): when this song should have ended, or 15 minutes into a pause
        let stale = state.playing && state.duration > 0 ? state.end.addingTimeInterval(30) : Date().addingTimeInterval(15 * 60)
        let content = ActivityContent(state: state, staleDate: stale)
        if let live = activity as? Activity<OrbitPlaybackAttributes> {
            if live.activityState == .active || live.activityState == .stale {
                sent = state
                Task { await live.update(content) }
                return
            }
            activity = nil; sent = nil
            if live.activityState == .dismissed { dismissed = true }   // the user swiped it away
        }
        // iOS normally lets an app start one only while it's in front; in the car Orbit is usually behind CarPlay, so it
        // tries anyway (a refusal costs nothing) and tries again the next time Orbit is opened.
        guard !dismissed, ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        do {
            activity = try Activity.request(attributes: OrbitPlaybackAttributes(), content: content, pushType: nil)
            sent = state
        } catch { activity = nil }
    }

    func end() {
        wanted = nil; sent = nil
        guard #available(iOS 16.2, *), let live = activity as? Activity<OrbitPlaybackAttributes> else { activity = nil; return }
        activity = nil
        Task { await live.end(nil, dismissalPolicy: .immediate) }
    }

    // The cover's most vivid colour (not near black or white), the same pick as the page's tintOf() in app.js, so the
    // Live Activity glows in the colour the in-app player uses. Orbit red if nothing stands out.
    static func tint(of image: UIImage) -> UInt32 {
        let n = 16
        var px = [UInt8](repeating: 0, count: n * n * 4)
        guard let cg = image.cgImage else { return 0xff3322 }
        let drawn = px.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(data: buf.baseAddress, width: n, height: n, bitsPerComponent: 8, bytesPerRow: n * 4,
                                      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: n, height: n))
            return true
        }
        guard drawn else { return 0xff3322 }
        var best: UInt32 = 0xff3322, bestScore = 0.12
        for i in stride(from: 0, to: px.count, by: 4) {
            let r = Double(px[i]), g = Double(px[i + 1]), b = Double(px[i + 2])
            let mx = max(r, g, b), mn = min(r, g, b), l = (mx + mn) / 510
            let s = mx == mn ? 0 : (mx - mn) / (1 - abs(2 * l - 1)) / 255
            let score = s * (1 - abs(l - 0.5) * 1.4)
            if score > bestScore { bestScore = score; best = UInt32(px[i]) << 16 | UInt32(px[i + 1]) << 8 | UInt32(px[i + 2]) }
        }
        return best
    }
}
