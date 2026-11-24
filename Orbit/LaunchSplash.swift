#if !SIGNAL && !VIDEOS
import SwiftUI

// The launch screen: Orbit's mark while the page draws its first screen, so going in isn't a run of half-drawn pieces.
// It leaves when the page says its first screen is up ("shown", app.js), never before 0.8 s (no flash) and never after
// 3 s (a slow or offline start still opens). All on the main thread (the page's messages arrive there).
final class LaunchSplash: ObservableObject {
    static let shared = LaunchSplash()
    @Published private(set) var visible = true
    private let started = Date()
    private init() { DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [weak self] in self?.hide() } }

    func pageShown() {
        let wait = max(0, 0.8 - Date().timeIntervalSince(started))
        DispatchQueue.main.asyncAfter(deadline: .now() + wait) { [weak self] in self?.hide() }
    }
    private func hide() {
        guard visible else { return }
        withAnimation(.easeOut(duration: 0.42)) { visible = false }
    }
}

// Over the page until it is ready; it widens a little as it fades, as if the page comes forward through it.
struct LaunchGate: View {
    @ObservedObject private var splash = LaunchSplash.shared
    var body: some View {
        if splash.visible {
            LaunchSplashView()
                .transition(.opacity.combined(with: .scale(scale: 1.12)))
                .zIndex(1)
        }
    }
}

// A thin ring draws itself while Orbit's red dot circles it; the wordmark rises into place with the red slash under it.
struct LaunchSplashView: View {
    @State private var drawn = false
    @State private var turning = false
    private let bone = Color(hex: 0xece6d6)

    var body: some View {
        ZStack {
            Color.orbitBg.ignoresSafeArea()
            ZStack {
                Circle()
                    .trim(from: 0, to: drawn ? 1 : 0)
                    .stroke(bone.opacity(0.16), lineWidth: 1.5)
                    .frame(width: 176, height: 176)
                    .rotationEffect(.degrees(-90))
                Circle()
                    .fill(Color.orbitAccent)
                    .frame(width: 10, height: 10)
                    .shadow(color: Color.orbitAccent.opacity(0.9), radius: 9)
                    .offset(y: -88)
                    .rotationEffect(.degrees(turning ? 360 : 0))
                VStack(spacing: 9) {
                    Text("ORBIT")
                        .font(.system(size: 46, weight: .black))
                        .fontWidth(.condensed)
                        .italic()
                        .tracking(3)
                        .foregroundColor(bone)
                    Rectangle()
                        .fill(Color.orbitAccent)
                        .frame(width: drawn ? 52 : 0, height: 4)
                        .rotationEffect(.degrees(-8))
                }
                .opacity(drawn ? 1 : 0)
                .offset(y: drawn ? 0 : 12)
            }
        }
        .accessibilityElement()
        .accessibilityLabel("Orbit is opening")
        .onAppear {
            withAnimation(.easeOut(duration: 0.6)) { drawn = true }
            withAnimation(.linear(duration: 1.5).repeatForever(autoreverses: false)) { turning = true }
        }
    }
}
#endif
