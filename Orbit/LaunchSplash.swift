#if !SIGNAL && !VIDEOS
import SwiftUI
import CoreText

// The launch screen (Orbit 3.0 "Riot", launch B: torn poster). It stays while the page draws its first screen
// ("shown", app.js), never less than 0.45 s (no flash) and never more than 2.2 s (a slow or offline start still opens).
// A tap tears it at once. It leaves by tearing: the poster splits along a jagged line, the top slides up and the bottom
// down (Orbit 5.1: 340 ms, fast start then easing out, so it answers at once; 3.0 eased in over 450 ms, which read as a
// stall). Reduce Motion: a 200 ms fade. All on the main thread (the page's messages arrive there).
// Orbit 5.1: iOS's own launch screen is the same magenta (project.yml UILaunchScreen), so no black frame comes first,
// and the poster is flattened into one picture (drawingGroup) with a tiled halftone instead of ~9,000 dots drawn twice.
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

// The page's fonts (Web/*.woff2, SIL OFL), registered once for the poster; the system's heaviest face if that fails.
enum PosterFont {
    private static var done = false
    private static var names: [String: String] = [:]
    static func register() {
        guard !done else { return }
        done = true
        for (file, key) in [("ArchivoBlack", "display"), ("PermanentMarker", "hand")] {
            guard let url = Bundle.main.url(forResource: file, withExtension: "woff2", subdirectory: "Web"),
                  let data = try? Data(contentsOf: url) as CFData,
                  let descs = CTFontManagerCreateFontDescriptorsFromData(data) as? [CTFontDescriptor], let d = descs.first else { continue }
            let font = CTFontCreateWithFontDescriptor(d, 20, nil)
            var error: Unmanaged<CFError>?
            CTFontManagerRegisterGraphicsFont(CTFontCopyGraphicsFont(font, nil), &error)
            names[key] = CTFontCopyPostScriptName(font) as String
        }
    }
    static func display(_ size: CGFloat) -> Font { register(); return names["display"].map { .custom($0, fixedSize: size) } ?? .system(size: size, weight: .black) }
    static func hand(_ size: CGFloat) -> Font { register(); return names["hand"].map { .custom($0, fixedSize: size) } ?? .system(size: size, weight: .heavy).italic() }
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
// The torn-edged dark strip along the bottom (its top edge is ragged).
private struct TornStrip: Shape {
    func path(in r: CGRect) -> Path {
        let xs: [CGFloat] = [0, 0.08, 0.19, 0.33, 0.47, 0.61, 0.77, 0.9, 1], ys: [CGFloat] = [0.04, 0, 0.03, 0, 0.04, 0.01, 0.04, 0, 0.03]
        var p = Path(); p.move(to: CGPoint(x: 0, y: r.height))
        for i in xs.indices { p.addLine(to: CGPoint(x: r.width * xs[i], y: r.height * ys[i])) }
        p.addLine(to: CGPoint(x: r.width, y: r.height)); p.closeSubpath(); return p
    }
}

struct LaunchGate: View {
    @ObservedObject private var splash = LaunchSplash.shared
    var body: some View {
        if splash.visible {
            GeometryReader { geo in
                let h = geo.size.height + geo.safeAreaInsets.top + geo.safeAreaInsets.bottom
                ZStack {
                    LaunchSplashView().clipShape(TearHalf(top: true, at: 0.56)).drawingGroup()
                        .offset(y: splash.torn ? -h * 0.6 : 0)
                    LaunchSplashView().clipShape(TearHalf(top: false, at: 0.56)).drawingGroup()
                        .offset(y: splash.torn ? h * 0.5 : 0)
                }
            }
            .ignoresSafeArea()
            .contentShape(Rectangle())
            .onTapGesture { splash.tapped() }
            .transition(.opacity)
            .zIndex(1)
            .accessibilityElement()
            .accessibilityLabel("Orbit is opening")
        }
    }
}

// The poster: magenta with a halftone, "OR / BIT" big and dark near the top third, "play loud" in marker lower right,
// a torn dark strip along the bottom. Web/app.css .launch draws the same.
struct LaunchSplashView: View {
    private let magenta = Color(hex: 0xff2e88), ink = Color(hex: 0x0d0c11)
    static let dot: UIImage = UIGraphicsImageRenderer(size: CGSize(width: 6, height: 6)).image { c in
        UIColor.white.withAlphaComponent(0.13).setFill()
        c.cgContext.fillEllipse(in: CGRect(x: 2, y: 2, width: 2, height: 2))
    }
    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .topLeading) {
                magenta
                Rectangle().fill(ImagePaint(image: Image(uiImage: Self.dot)))   // halftone: a dot every 6 pt, one 6 pt tile repeated
                VStack(alignment: .leading, spacing: -18) {
                    Text("OR").font(PosterFont.display(110)).tracking(-2)
                    Text("BIT").font(PosterFont.display(110)).tracking(-2)
                }
                .foregroundColor(ink)
                .padding(.leading, 26)
                .padding(.top, geo.size.height * 0.2)
                Text("play loud")
                    .font(PosterFont.hand(30))
                    .foregroundColor(ink)
                    .rotationEffect(.degrees(-8))
                    .position(x: geo.size.width - 96, y: geo.size.height * 0.62)
                ink.frame(height: 130 + geo.safeAreaInsets.bottom)
                    .clipShape(TornStrip())
                    .frame(maxHeight: .infinity, alignment: .bottom)
            }
            .ignoresSafeArea()
        }
        .ignoresSafeArea()
    }
}
#endif
