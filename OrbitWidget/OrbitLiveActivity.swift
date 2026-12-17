import ActivityKit
import SwiftUI
import WidgetKit

// Orbit's Live Activity: the Lock Screen banner and the Dynamic Island while music plays (data: Shared/OrbitActivity.swift,
// sent by the app's Player). The look is the app's signal identity: ink, the song's own cover colour as the light, cut
// corners, a hard offset shadow behind the real cover, heavy condensed type, a segmented "signal meter" for progress and a
// ring that orbits once per song. Progress and the clock are drawn by iOS from the song's start time (no updates while
// it plays). Buttons (iOS 17+) run Play/Pause, Next and Previous in the app; on iOS 16.2-16.x the banner shows the state
// and a tap opens Orbit. The native Now Playing controls are untouched; this sits beside them.

// Colours from the cover: the light is lifted until it reads on near-black; the background is ink with a breath of it.
struct LivePalette {
    let light: Color
    let background: Color
    init(_ hex: UInt32) {
        var r = Double((hex >> 16) & 0xff) / 255, g = Double((hex >> 8) & 0xff) / 255, b = Double(hex & 0xff) / 255
        let lum = 0.2126 * r + 0.7152 * g + 0.0722 * b
        if lum < 0.45 { let t = (0.45 - lum) / (1 - lum); r += (1 - r) * t; g += (1 - g) * t; b += (1 - b) * t }
        light = Color(red: r, green: g, blue: b)
        background = Color(red: 0.03 + r * 0.12, green: 0.03 + g * 0.12, blue: 0.027 + b * 0.12)
    }
}

private func clock(_ s: Double) -> String { let n = max(0, Int(s.rounded())); return String(format: "%d:%02d", n / 60, n % 60) }

// A stale activity (the app went away without a last word): frozen where the song should be by now, never "playing".
private func settled(_ s: OrbitPlaybackState, stale: Bool) -> OrbitPlaybackState {
    guard stale, s.playing else { return s }
    var f = s
    f.playing = false
    f.position = min(s.duration, Date().timeIntervalSince(s.start))
    return f
}

@available(iOS 16.1, *)
struct OrbitLiveActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: OrbitPlaybackAttributes.self) { context in
            let stale: Bool = { if #available(iOS 16.2, *) { return context.isStale }; return false }()
            let s = settled(context.state, stale: stale), pal = LivePalette(s.tint)
            ActivityByFamily(s: s, pal: pal, stale: stale)
                .activityBackgroundTint(pal.background)
                .activitySystemActionForegroundColor(bone)
        } dynamicIsland: { context in
            let s = context.state, pal = LivePalette(s.tint)
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    LiveCover(s: s, size: 60, shadow: pal.light).padding(.leading, 6).padding(.top, 6)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    OrbitRing(s: s, pal: pal, size: 30).padding(.trailing, 8).padding(.top, 8)
                }
                DynamicIslandExpandedRegion(.center) {
                    LiveTitles(s: s, pal: pal, size: 18).padding(.top, 8)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(spacing: 10) {
                        SignalMeter(s: s, pal: pal)
                        LiveControls(s: s, pal: pal)
                    }
                    .padding(.horizontal, 6).padding(.bottom, 4)
                }
            } compactLeading: {
                LiveCover(s: s, size: 24, shadow: nil)
            } compactTrailing: {
                OrbitRing(s: s, pal: pal, size: 22)
            } minimal: {
                OrbitRing(s: s, pal: pal, size: 22)
            }
            .keylineTint(pal.light)
        }
        // Orbit 5.0: the small size is what the Apple Watch Smart Stack (watchOS 11+) and the CarPlay Dashboard (iOS 26)
        // show. Its own layout (SmallActivity); the watch's buttons work, CarPlay's are display-only (iOS rule).
        .supplementalActivityFamilies([.small])
    }
}

// MARK: - Lock Screen, or the watch and the car

private struct ActivityByFamily: View {
    @Environment(\.activityFamily) private var family
    let s: OrbitPlaybackState
    let pal: LivePalette
    let stale: Bool
    var body: some View {
        switch family {
        case .small: SmallActivity(s: s, pal: pal, stale: stale)
        default: LockScreenBanner(s: s, pal: pal, stale: stale)
        }
    }
}

// Apple Watch Smart Stack and CarPlay Dashboard: cover, the song, the signal meter, and play/pause + next. Big targets
// and few words: it's read at a glance on a wrist or while driving.
private struct SmallActivity: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    let stale: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 8) {
                LiveCover(s: s, size: 38, shadow: nil)
                VStack(alignment: .leading, spacing: 0) {
                    Text(s.title.uppercased())
                        .font(.system(size: 15, weight: .black)).fontWidth(.compressed)
                        .foregroundColor(bone).lineLimit(1).minimumScaleFactor(0.75)
                    Text(stale ? "Open Orbit" : s.artist)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundColor(sub).lineLimit(1)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                HStack(spacing: 2) {
                    Button(intent: OrbitToggleIntent()) {
                        Image(systemName: s.playing ? "pause.fill" : "play.fill")
                            .font(.system(size: 14, weight: .black)).foregroundColor(ink)
                            .frame(width: 34, height: 28).background(Slant().fill(pal.light))
                    }.buttonStyle(.plain)
                    Button(intent: OrbitNextIntent()) {
                        Image(systemName: "forward.fill")
                            .font(.system(size: 13, weight: .bold)).foregroundColor(bone)
                            .frame(width: 26, height: 28).contentShape(Rectangle())
                    }.buttonStyle(.plain)
                }
            }
            SmallMeter(s: s, pal: pal)
        }
        .padding(.horizontal, 10).padding(.vertical, 8)
    }
}

private struct SmallMeter: View {   // the signal meter, without the clocks
    let s: OrbitPlaybackState
    let pal: LivePalette
    var body: some View {
        ZStack {
            if s.playing && s.duration > 0 {
                ProgressView(timerInterval: s.start...s.end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
            } else {
                ProgressView(value: s.fraction)
            }
        }
        .progressViewStyle(.linear)
        .tint(pal.light)
        .scaleEffect(x: 1, y: 2, anchor: .center)
        .frame(height: 5)
        .mask(HStack(spacing: 1.5) { ForEach(0..<24, id: \.self) { _ in Slant().frame(maxWidth: .infinity) } })
    }
}

// MARK: - Lock Screen

@available(iOS 16.1, *)
private struct LockScreenBanner: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    let stale: Bool
    var body: some View {
        VStack(spacing: 12) {
            HStack(alignment: .center, spacing: 14) {
                LiveCover(s: s, size: 66, shadow: pal.light)
                VStack(alignment: .leading, spacing: 5) {
                    Kicker(text: stale ? "OPEN ORBIT" : s.playing ? "NOW PLAYING" : "PAUSED", pal: pal)
                    LiveTitles(s: s, pal: pal, size: 21)
                }
                Spacer(minLength: 4)
                LiveControls(s: s, pal: pal, compact: true)
            }
            SignalMeter(s: s, pal: pal)
        }
        .padding(.horizontal, 16).padding(.vertical, 14)
        // light falling from the cover's corner, and the faint ORBIT watermark the home-screen widgets carry
        .background(LinearGradient(colors: [pal.light.opacity(0.22), .clear], startPoint: .topLeading, endPoint: .center))
        .background(alignment: .trailing) {
            Text("ORBIT").font(.system(size: 96, weight: .black)).fontWidth(.compressed)
                .foregroundColor(bone.opacity(0.045)).fixedSize().offset(x: 18, y: 6)
        }
    }
}

private struct Kicker: View {   // the app's slanted slab label, in the cover's colour
    let text: String
    let pal: LivePalette
    var body: some View {
        Text(text)
            .font(.system(size: 9, weight: .heavy, design: .monospaced)).tracking(1.6)
            .foregroundColor(ink)
            .padding(.horizontal, 9).padding(.vertical, 2)
            .background(Slant().fill(pal.light))
    }
}

// MARK: - pieces

// The song's real cover (a small copy the app saved for this song), cut like the app's covers, with a hard shadow in its
// own colour. No cover yet: the Orbit ring on ink.
private struct LiveCover: View {
    let s: OrbitPlaybackState
    let size: CGFloat
    let shadow: Color?
    var body: some View {
        let image = s.cover ? NowPlaying.cover(for: s.trackId).flatMap { UIImage(contentsOfFile: $0.path) } : nil
        ZStack(alignment: .topLeading) {
            if let shadow { Cut(amount: 0.2).fill(shadow).frame(width: size, height: size).offset(x: size * 0.09, y: size * 0.09) }
            Group {
                if let image { Image(uiImage: image).resizable().scaledToFill() }
                else { ZStack { panel; OrbitGlyph().padding(size * 0.22) } }
            }
            .frame(width: size, height: size)
            .clipShape(Cut(amount: shadow == nil ? 0.14 : 0.2))
        }
        .frame(width: size + (shadow == nil ? 0 : size * 0.09), height: size + (shadow == nil ? 0 : size * 0.09), alignment: .topLeading)
    }
}

private struct OrbitGlyph: View {   // a ring with a body on it: Orbit
    var body: some View {
        GeometryReader { g in
            let d = min(g.size.width, g.size.height)
            ZStack {
                Circle().stroke(bone.opacity(0.85), lineWidth: max(1.5, d * 0.09))
                Circle().fill(signal).frame(width: d * 0.32, height: d * 0.32).offset(x: d * 0.36, y: -d * 0.36)
            }
            .frame(width: d, height: d)
        }
    }
}

private struct LiveTitles: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    let size: CGFloat
    var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            Text(s.title.uppercased())
                .font(.system(size: size, weight: .black)).fontWidth(.compressed)
                .foregroundColor(bone).lineLimit(1).minimumScaleFactor(0.7)
            Text(s.artist)
                .font(.system(size: size * 0.68, weight: .semibold))
                .foregroundColor(sub).lineLimit(1)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// Progress as Orbit's signal meter: slanted segments that fill in the cover's colour. While playing, iOS fills it itself
// from the start time (ProgressView(timerInterval:)); paused, it shows where the song stopped.
private struct SignalMeter: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    var body: some View {
        HStack(spacing: 8) {
            Group {
                if s.playing { Text(timerInterval: s.start...s.end, countsDown: false) } else { Text(clock(s.position)) }
            }
            .frame(width: 40, alignment: .leading)
            ZStack {
                if s.playing && s.duration > 0 {
                    ProgressView(timerInterval: s.start...s.end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                } else {
                    ProgressView(value: s.fraction)
                }
            }
            .progressViewStyle(.linear)
            .tint(pal.light)
            .scaleEffect(x: 1, y: 2.4, anchor: .center)
            .frame(height: 7)
            .mask(HStack(spacing: 1.5) { ForEach(0..<40, id: \.self) { _ in Slant().frame(maxWidth: .infinity) } })
            Text(s.duration > 0 ? clock(s.duration) : "--:--").frame(width: 40, alignment: .trailing)
        }
        .font(.system(size: 11, weight: .semibold, design: .monospaced)).monospacedDigit()
        .foregroundColor(sub)
    }
}

// A ring that fills once per song (it "orbits"), with the play state inside: compact and minimal Dynamic Island.
private struct OrbitRing: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    let size: CGFloat
    var body: some View {
        ZStack {
            if s.playing && s.duration > 0 {
                ProgressView(timerInterval: s.start...s.end, countsDown: false, label: { EmptyView() }, currentValueLabel: { EmptyView() })
                    .progressViewStyle(.circular)
                    .tint(pal.light)
            } else {
                Circle().stroke(bone.opacity(0.2), lineWidth: 2.5)
                Circle().trim(from: 0, to: s.fraction).stroke(pal.light, style: StrokeStyle(lineWidth: 2.5, lineCap: .round)).rotationEffect(.degrees(-90))
            }
            Image(systemName: s.playing ? "waveform" : "pause.fill")
                .font(.system(size: size * 0.36, weight: .bold))
                .foregroundColor(pal.light)
        }
        .frame(width: size, height: size)
    }
}

// Previous / play-pause / next. The play button is the app's slanted red-block button, here in the cover's colour.
private struct LiveControls: View {
    let s: OrbitPlaybackState
    let pal: LivePalette
    var compact = false
    var body: some View {
        let play = Image(systemName: s.playing ? "pause.fill" : "play.fill")
            .font(.system(size: compact ? 15 : 18, weight: .black))
            .foregroundColor(ink)
            .frame(width: compact ? 44 : 64, height: compact ? 32 : 38)
            .background(Slant().fill(pal.light))
        let skip = { (name: String) in
            Image(systemName: name).font(.system(size: compact ? 14 : 18, weight: .bold)).foregroundColor(bone)
                .frame(width: compact ? 26 : 44, height: compact ? 32 : 38).contentShape(Rectangle())
        }
        HStack(spacing: compact ? 4 : 22) {
            if #available(iOS 17.0, *) {
                Button(intent: OrbitPreviousIntent()) { skip("backward.fill") }.buttonStyle(.plain)
                Button(intent: OrbitToggleIntent()) { play }.buttonStyle(.plain)
                Button(intent: OrbitNextIntent()) { skip("forward.fill") }.buttonStyle(.plain)
            } else {
                play   // iOS 16: the state only; a tap opens Orbit
            }
        }
    }
}
