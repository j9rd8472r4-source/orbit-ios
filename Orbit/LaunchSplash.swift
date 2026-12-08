#if !SIGNAL && !VIDEOS
import SwiftUI

// The launch screen (Orbit 3.0 "Riot", launch B: torn poster). It stays while the page draws its first screen
// ("shown", app.js), never less than 0.8 s (no flash) and never more than 3 s (a slow or offline start still opens).
// It leaves by tearing: the poster splits along a jagged line, the top slides up and the bottom down (450 ms, ease-in,
// no bounce). Reduce Motion: a 200 ms fade. All on the main thread (the page's messages arrive there).
final class LaunchSplash: ObservableObject {
    static let shared = LaunchSplash()
    @Published private(set) var visible = true
    @Published private(set) var torn = false
    private let started = Date()
    private init() { DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.hide() } }

    func pageShown() {
        let wait = max(0, 0.8 - Date().timeIntervalSince(started))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.hide() }
    }
    private func hide() {
        guard visible, !torn else { return }
        if UIAccessibility.isReduceMotionEnabled {
            withAnimation(.easeOut(duration: 0.2)) { visible = false }
            return
        }
        withAnimation(.easeIn(duration: 0.45)) { torn = true }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.47) { [weak self] in self?.visible = false }
    }
}

// The torn line the poster splits along, as a fraction of the height (the page's .torn polygon, stretched across).
private let tearXs: [CGFloat] = [0, 0.08, 0.19, 0.33, 0.47, 0.61, 0.77, 0.9, 1]
private let tearYs: [CGFloat] = [0.010, -0.012, 0.006, -0.014, 0.010, -0.006, 0.012, -0.010, 0.004]
private struct TearHalf: Shape {
    let top: Bool
    let at: CGFloat   // where the tear runs, as a fraction of the height
    func path(in r: CGRect) -> Path {
        var p = Path()
        let y = { (i: Int) in r.height * (at + tearYs[i]) }
        if top {
            p.move(to: .zero); p.addLine(to: CGPoint(x: r.width, y: 0))
            for i in stride(from: tearXs.count - 1, through: 0, by: -1) { p.addLine(to: CGPoint(x: r.width * tearXs[i], y: y(i))) }
        } else {
            p.move(to: CGPoint(x: 0, y: y(0)))
            for i in 1..<tearXs.count { p.addLine(to: CGPoint(x: r.width * tearXs[i], y: y(i))) }
            p.addLine(to: CGPoint(x: r.width, y: r.height)); p.addLine(to: CGPoint(x: 0, y: r.height))
        }
        p.closeSubpath(); return p
    }
}
struct LaunchGate: View {
    @ObservedObject private var splash = LaunchSplash.shared
    var body: some View {
        if splash.visible {
            GeometryReader { geo in
                let h = geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom
                ZStack {
                    LaunchSplashView().clipShape(TearHalf(top: true, at: 0.56))
                        .offset(y: splash.torn ? -h * 0.6 : 0)
                    LaunchSplashView().clipShape(TearHalf(top: false, at: 0.56))
                        .offset(y: splash.torn ? h * 0.5 : 0)
                }
            }
            .ignoresSafeArea()
            .transition(.opacity)
            .zIndex(1)
            .accessibilityElement()
            .accessibilityLabel("Orbit Nova is opening")
        }
    }
}

struct LaunchSplashView: View {
    private let ink = Color(hex: 0x0b0c14)
    private let violet = Color(hex: 0x9a76fa)

    var body: some View {
        GeometryReader { geo in
            let radius = min(geo.size.width * 0.77, 340)
            ZStack {
                ink
                RadialGradient(colors: [violet.opacity(0.38), ink],
                               center: UnitPoint(x: 0.64, y: 0.38), startRadius: 8, endRadius: radius)
                Circle()
                    .strokeBorder(Color.white.opacity(0.25), lineWidth: 1)
                    .frame(width: radius, height: radius)
                    .scaleEffect(x: 1, y: 0.52)
                    .rotationEffect(.degrees(-24))
                    .offset(x: radius * 0.23, y: -geo.size.height * 0.13)
                VStack(alignment: .leading, spacing: -8) {
                    Text("Orbit").foregroundColor(.white)
                    Text("Nova").foregroundColor(Color(hex: 0xd1baff))
                }
                .font(.system(size: min(geo.size.width * 0.18, 77), weight: .black))
                .tracking(-4)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 32)
            }
            .ignoresSafeArea()
        }
        .ignoresSafeArea()
    }
}
#endif
