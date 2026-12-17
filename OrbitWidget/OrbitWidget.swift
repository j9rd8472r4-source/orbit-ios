import WidgetKit
import SwiftUI

// Home-screen widgets in Orbit's signal style: cut corners, slanted red slabs, huge compressed type, signal bars, scanlines
// and a giant watermark. They show what the app last shared (Shared/NowPlaying.swift); nothing playing yet (or no app
// group) gives the Orbit poster. Tapping opens the app.

let ink = Color(red: 7 / 255, green: 7 / 255, blue: 7 / 255)
let panel = Color(red: 21 / 255, green: 21 / 255, blue: 20 / 255)
let bone = Color(red: 236 / 255, green: 230 / 255, blue: 214 / 255)
let sub = Color(red: 162 / 255, green: 156 / 255, blue: 140 / 255)
let signal = Color(red: 1, green: 51 / 255, blue: 34 / 255)

struct Entry: TimelineEntry {
    let date: Date
    let now: NowPlaying?
    let art: UIImage?
}

struct Provider: TimelineProvider {
    func placeholder(in context: Context) -> Entry { Entry(date: Date(), now: .sample, art: nil) }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(entry(preview: context.isPreview)) }
    // The app reloads the widgets whenever the song or play state changes, so one entry is enough.
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        completion(Timeline(entries: [entry(preview: false)], policy: .never))
    }
    private func entry(preview: Bool) -> Entry {
        let art = NowPlaying.artFile.flatMap { try? Data(contentsOf: $0) }.flatMap { UIImage(data: $0) }
        return Entry(date: Date(), now: NowPlaying.load() ?? (preview ? .sample : nil), art: art)
    }
}

extension NowPlaying {
    static let sample = NowPlaying(title: "Runaway", artist: "Kanye West", album: "My Beautiful Dark Twisted Fantasy", playing: true,
                                   upNext: [.init(title: "Bad Guy", artist: "Billie Eilish"), .init(title: "Pink + White", artist: "Frank Ocean"), .init(title: "Nights", artist: "Frank Ocean")],
                                   at: Date())
}

@main
struct OrbitWidgets: WidgetBundle {
    var body: some Widget {
        NowPlayingWidget()
        DriveWidget()                                                // Orbit 5.0: controls, for CarPlay (iOS 26) and the Home Screen
        OrbitLiveActivityWidget()   // Lock Screen, Dynamic Island, CarPlay Dashboard, watch Smart Stack (OrbitLiveActivity.swift)
    }
}

struct NowPlayingWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrbitNowPlaying", provider: Provider()) { WidgetView(entry: $0) }
            .configurationDisplayName("Orbit")
            .description("What's playing. Loudly.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

// MARK: - pieces

struct Cut: Shape {   // a square with the bottom-right corner sliced off (the app's --cut)
    var amount: CGFloat = 0.17
    func path(in r: CGRect) -> Path {
        let k = min(r.width, r.height) * amount
        var p = Path()
        p.move(to: r.origin)
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.maxY - k))
        p.addLine(to: CGPoint(x: r.maxX - k, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

struct Slant: Shape {   // a parallelogram (the app's --slant)
    func path(in r: CGRect) -> Path {
        let k = r.height * 0.45
        var p = Path()
        p.move(to: CGPoint(x: r.minX + k, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX, y: r.minY))
        p.addLine(to: CGPoint(x: r.maxX - k, y: r.maxY))
        p.addLine(to: CGPoint(x: r.minX, y: r.maxY))
        p.closeSubpath()
        return p
    }
}

private struct Slab: View {
    let text: String
    var body: some View {
        Text(text)
            .font(.system(size: 9, weight: .heavy, design: .monospaced)).tracking(1.6)
            .foregroundColor(ink)
            .padding(.horizontal, 10).padding(.vertical, 3)
            .background(Slant().fill(signal))
    }
}

private struct Shout: View {   // huge compressed uppercase type
    let text: String
    let size: CGFloat
    var lines = 2
    var body: some View {
        Text(text.uppercased())
            .font(.system(size: size, weight: .black)).fontWidth(.compressed)
            .foregroundColor(bone)
            .lineLimit(lines).minimumScaleFactor(0.45)
            .lineSpacing(-size * 0.12)
            .shadow(color: signal.opacity(0.55), radius: 0, x: 2, y: 2)
    }
}

private struct Bars: View {   // signal bars, steady per song; flat when paused
    let seed: String
    let on: Bool
    var count = 22
    var height: CGFloat = 24
    var body: some View {
        let s = Double(seed.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) % 9973 })
        HStack(alignment: .bottom, spacing: 2) {
            ForEach(0..<count, id: \.self) { i in
                let v = on ? 0.18 + 0.82 * abs(sin(Double(i) * 1.73 + s) * cos(Double(i) * 0.61 + s / 7)) : 0.07
                Rectangle().fill(i % 6 == 0 ? bone : signal).frame(width: 3, height: max(2, height * v))
            }
        }
        .frame(height: height, alignment: .bottom)
    }
}

private struct Cover: View {   // tilted, cut, with a red block knocked out behind it
    let image: UIImage?
    let side: CGFloat
    var body: some View {
        ZStack(alignment: .topLeading) {
            Cut().fill(signal).frame(width: side, height: side).offset(x: 7, y: 7)
            Group {
                if let image { Image(uiImage: image).resizable().scaledToFill() }
                else { ZStack { panel; Text("◉").font(.system(size: side * 0.42, weight: .black)).foregroundColor(signal) } }
            }
            .frame(width: side, height: side)
            .clipShape(Cut())
        }
        .rotationEffect(.degrees(-4))
    }
}

private struct Scanlines: View {
    var body: some View {
        VStack(spacing: 3) { ForEach(0..<120, id: \.self) { _ in Rectangle().fill(Color.white.opacity(0.03)).frame(height: 1) } }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top).clipped()
    }
}

private struct Backdrop: View {   // ink, a stripe of signal red across the corner, scanlines; optionally the cover, darkened
    var art: UIImage? = nil
    var body: some View {
        ZStack {
            ink
            if let art { Image(uiImage: art).resizable().scaledToFill().opacity(0.5).blur(radius: 1) }
            LinearGradient(colors: [ink.opacity(art == nil ? 0 : 0.15), ink.opacity(0.95)], startPoint: .top, endPoint: .bottom)
            Rectangle().fill(signal).frame(width: 18, height: 400).rotationEffect(.degrees(35)).offset(x: 150, y: -120).opacity(0.9)
            Scanlines()
        }
    }
}

private struct Watermark: View {
    var body: some View {
        Text("ORBIT")
            .font(.system(size: 120, weight: .black)).fontWidth(.compressed)
            .foregroundColor(bone.opacity(0.05))
            .fixedSize()
            .rotationEffect(.degrees(-90))
    }
}

extension View {
    // iOS 17 wants the background declared as the widget's container background; iOS 16 takes a plain background.
    @ViewBuilder func widgetBackground<B: View>(_ b: B) -> some View {
        if #available(iOSApplicationExtension 17.0, *) { containerBackground(for: .widget) { b } } else { background(b) }
    }
}

// MARK: - layouts

struct WidgetView: View {
    let entry: Entry
    @Environment(\.widgetFamily) private var family

    var body: some View {
        if let now = entry.now { playing(now) } else { poster }
    }

    private func label(_ now: NowPlaying) -> String { now.playing ? "NOW PLAYING" : "PAUSED" }

    @ViewBuilder private func playing(_ now: NowPlaying) -> some View {
        switch family {
        case .systemSmall:
            VStack(alignment: .leading, spacing: 4) {
                Slab(text: label(now))
                Spacer(minLength: 0)
                Shout(text: now.title, size: 26)
                Text(now.artist.uppercased()).font(.system(size: 9, weight: .bold, design: .monospaced)).foregroundColor(sub).lineLimit(1)
                Bars(seed: now.title, on: now.playing, count: 16, height: 16)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .widgetBackground(Backdrop(art: entry.art))

        case .systemLarge:
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .top, spacing: 18) {
                    Cover(image: entry.art, side: 136)
                    VStack(alignment: .leading, spacing: 8) {
                        Slab(text: label(now))
                        Text("ORBIT // \(now.album?.uppercased() ?? "SIGNAL")").font(.system(size: 9, weight: .bold, design: .monospaced)).foregroundColor(sub).lineLimit(2)
                        Spacer(minLength: 0)
                        Bars(seed: now.title, on: now.playing, count: 18, height: 40)
                    }
                    .frame(height: 140)
                }
                Shout(text: now.title, size: 44)
                Text(now.artist.uppercased()).font(.system(size: 11, weight: .heavy, design: .monospaced)).foregroundColor(signal).lineLimit(1)
                Rectangle().fill(signal).frame(height: 2).padding(.vertical, 2)
                if !now.upNext.isEmpty {
                    Text("UP NEXT").font(.system(size: 9, weight: .heavy, design: .monospaced)).tracking(2).foregroundColor(sub)
                    ForEach(Array(now.upNext.prefix(3).enumerated()), id: \.offset) { i, s in
                        HStack(spacing: 10) {
                            Text(String(format: "%02d", i + 1)).font(.system(size: 18, weight: .black)).fontWidth(.compressed).foregroundColor(signal)
                            VStack(alignment: .leading, spacing: 0) {
                                Text(s.title).font(.system(size: 13, weight: .heavy)).foregroundColor(bone).lineLimit(1)
                                Text(s.artist).font(.system(size: 10)).foregroundColor(sub).lineLimit(1)
                            }
                        }
                    }
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
            .overlay(alignment: .bottomTrailing) { Watermark().offset(x: 70, y: -40) }
            .widgetBackground(Backdrop())

        default:   // medium
            HStack(spacing: 18) {
                Cover(image: entry.art, side: 108)
                VStack(alignment: .leading, spacing: 4) {
                    Slab(text: label(now))
                    Shout(text: now.title, size: 30)
                    Text(now.artist.uppercased()).font(.system(size: 10, weight: .heavy, design: .monospaced)).foregroundColor(signal).lineLimit(1)
                    Spacer(minLength: 0)
                    Bars(seed: now.title, on: now.playing, count: 20, height: 20)
                }
                Spacer(minLength: 0)
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .overlay(alignment: .trailing) { Watermark().offset(x: 60) }
            .widgetBackground(Backdrop())
        }
    }

    var poster: some View {
        VStack(alignment: .leading, spacing: 6) {
            Slab(text: "NOTHING PLAYING")
            Spacer(minLength: 0)
            Shout(text: "Orbit", size: family == .systemSmall ? 52 : 70, lines: 1)
            Text("PRESS PLAY. MAKE IT LOUD.").font(.system(size: 9, weight: .heavy, design: .monospaced)).tracking(1.2).foregroundColor(signal)
            Bars(seed: "orbit", on: true, count: family == .systemSmall ? 16 : 34, height: 18)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .widgetBackground(Backdrop())
    }
}

// MARK: - Drive (Orbit 5.0)

// "Orbit Drive": one small widget with real buttons (previous, play/pause, next) that run in Orbit without opening it.
// Made for CarPlay: iOS 26 puts small widgets on the CarPlay Dashboard (CarPlay › Widgets in iOS Settings) for any app,
// no CarPlay permission from Apple needed. Big targets, the cover, two lines of text. Works on the Home Screen too.
struct DriveWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OrbitDrive", provider: Provider()) { DriveView(entry: $0) }
            .configurationDisplayName("Orbit Drive")
            .description("Play, pause and skip. Made for CarPlay.")
            .supportedFamilies([.systemSmall])
    }
}

struct DriveView: View {
    let entry: Entry
    var body: some View {
        if let now = entry.now {
            VStack(alignment: .leading, spacing: 6) {
                HStack(alignment: .top, spacing: 8) {
                    Group {
                        if let art = entry.art { Image(uiImage: art).resizable().scaledToFill() }
                        else { ZStack { panel; Text("◉").font(.system(size: 22, weight: .black)).foregroundColor(signal) } }
                    }
                    .frame(width: 52, height: 52).clipShape(Cut())
                    Spacer(minLength: 0)
                    Slab(text: now.playing ? "LIVE" : "PAUSED")
                }
                Spacer(minLength: 0)
                Text(now.title.uppercased())
                    .font(.system(size: 17, weight: .black)).fontWidth(.compressed)
                    .foregroundColor(bone).lineLimit(1).minimumScaleFactor(0.7)
                Text(now.artist).font(.system(size: 11, weight: .semibold)).foregroundColor(sub).lineLimit(1)
                HStack(spacing: 0) {
                    Button(intent: OrbitPreviousIntent()) { driveKey("backward.fill", main: false) }.buttonStyle(.plain)
                    Button(intent: OrbitToggleIntent()) { driveKey(now.playing ? "pause.fill" : "play.fill", main: true) }.buttonStyle(.plain)
                    Button(intent: OrbitNextIntent()) { driveKey("forward.fill", main: false) }.buttonStyle(.plain)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            .widgetBackground(Backdrop(art: entry.art))
        } else {
            WidgetView(entry: entry).poster
        }
    }

    private func driveKey(_ name: String, main: Bool) -> some View {
        Image(systemName: name)
            .font(.system(size: main ? 17 : 15, weight: .black))
            .foregroundColor(main ? ink : bone)
            .frame(maxWidth: .infinity).frame(height: 30)
            .background(Slant().fill(main ? signal : Color.clear))
            .contentShape(Rectangle())
    }
}
