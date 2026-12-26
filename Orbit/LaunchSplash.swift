#if !SIGNAL && !VIDEOS
import SwiftUI

// The launch screen (Orbit 6.0): the record planet from the app icon on ink. It stays while the page draws its first screen
// ("shown", app.js), never less than 0.45 s (no flash) and never more than 2.2 s (a slow or offline start still opens).
// A tap opens it at once. It leaves by splitting along a line of pixel steps: the top slides up and the bottom down, 340 ms,
// fast start then easing out. Reduce Motion: a 200 ms fade. All on the main thread (the page's messages arrive there).
// iOS's own launch screen is the same ink (project.yml UILaunchScreen), so nothing flashes first, and each half is flattened
// into one picture (drawingGroup).
final class LaunchSplash: ObservableObject {
    static let shared = LaunchSplash()
    @Published private(set) var visible = true
    @Published private(set) var torn = false
    private let started = Date()
    private init() { DispatchQueue.main.asyncAfter(deadline: .now() + 2.2) { [weak self] in self?.hide() } }

    func pageShown() {
        let wait = max(0, 0.45 - Date().timeIntervalSince(started))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.hide() }
    }
    func tapped() { hide() }
    private func hide() {
        guard visible, !torn else { return }
        if UIAccessibility.isReduceMotionEnabled {
            withAnimation(.easeOut(duration: 0.2)) { visible = false }
            return
        }
        withAnimation(.timingCurve(0.3, 0.7, 0.2, 1, duration: 0.34)) { torn = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.36) { [weak self] in self?.visible = false }
    }
}

// The line it splits along: steps of one of the planet's pixels, up and down around the middle.
private let steps: [CGFloat] = [0, 1, 1, 2, 1, 0, -1, -1, 0, 1, 0, -1, -2, -1, 0, 0]
private struct SplitHalf: Shape {
    let top: Bool
    func path(in r: CGRect) -> Path {
        var p = Path(), x: CGFloat = 0
        let edge = top ? 0 : r.height, wide = r.width / CGFloat(steps.count)
        p.move(to: CGPoint(x: 0, y: edge))
        for s in steps {
            let y = r.height * 0.5 + s * LaunchSplashView.pixel
            p.addLine(to: CGPoint(x: x, y: y)); x += wide; p.addLine(to: CGPoint(x: x, y: y))
        }
        p.addLine(to: CGPoint(x: r.width, y: edge)); p.closeSubpath()
        return p
    }
}

struct LaunchGate: View {
    @ObservedObject private var splash = LaunchSplash.shared
    var body: some View {
        if splash.visible {
            GeometryReader { geo in
                let h = geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom
                ZStack {
                    LaunchSplashView().clipShape(SplitHalf(top: true)).drawingGroup()
                        .offset(y: splash.torn ? -h * 0.55 : 0)
                    LaunchSplashView().clipShape(SplitHalf(top: false)).drawingGroup()
                        .offset(y: splash.torn ? h * 0.55 : 0)
                }
            }
            .ignoresSafeArea()
            .contentShape(Rectangle())
            .onTapGesture { splash.tapped() }
            .transition(.opacity)
            .zIndex(1)
            .accessibilityElement()
            .accessibilityLabel("\(Backup.name) is opening")
        }
    }
}

// The app icon's mark, drawn in its own square pixels, on ink.
struct LaunchSplashView: View {
    static let pixel: CGFloat = 5
    #if SIDES
    static let mark = "MagnetoMark"   // the whole app's icon
    #else
    static let mark = "Mark"
    #endif
    var body: some View {
        ZStack {
            #if SPUTNIK
            Color.sputnik   // never to be mistaken for Orbit, from the first moment
            Text("SPUTNIK").font(Font(Skin.font(40))).foregroundColor(Color(hex: 0x0d0d0c)).offset(y: 112)
            #else
            Color(hex: 0x0d0d0c)
            #endif
            Image(Self.mark).interpolation(.none).resizable().frame(width: 32 * Self.pixel, height: 32 * Self.pixel)
        }
        .ignoresSafeArea()
    }
}
#endif
