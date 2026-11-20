import SwiftUI

// The bar above the tab bar; tap it for the full player.
struct MiniPlayer: View {
    @EnvironmentObject var player: Player
    @State private var open = false

    var body: some View {
        if let track = player.current {
            VStack(spacing: 0) {
                ProgressView(value: min(player.position, max(player.duration, 1)), total: max(player.duration, 1))
                    .tint(Color.orbitAccent)
                HStack(spacing: 12) {
                    Cover(url: track.artURL, size: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(track.title).font(.subheadline.weight(.bold)).foregroundColor(Color.orbitText).lineLimit(1)
                        Text(player.error ?? track.artistLine).font(.caption)
                            .foregroundColor(player.error == nil ? Color.orbitSub : Color.orbitAccent).lineLimit(1)
                    }
                    Spacer()
                    if player.isLoading { ProgressView().tint(Color.orbitAccent) }
                    Button { player.toggle() } label: {
                        Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                            .frame(width: 46, height: 40)
                            .background(Color.orbitAccent)
                            .foregroundColor(.black)
                    }
                    Button { player.next() } label: { Image(systemName: "forward.fill").foregroundColor(Color.orbitText) }
                }
                .padding(.horizontal, 14)
                .padding(.vertical, 8)
            }
            .background(Color.orbitPanel)
            .contentShape(Rectangle())
            .onTapGesture { open = true }
            .fullScreenCover(isPresented: $open) { NowPlayingView() }
        }
    }
}

struct NowPlayingView: View {
    @EnvironmentObject var player: Player
    @EnvironmentObject var library: Library
    @Environment(\.dismiss) var dismiss
    @State private var dragging: Double?
    @State private var showQueue = false

    var body: some View {
        VStack(spacing: 20) {
            HStack {
                Button { dismiss() } label: { Image(systemName: "chevron.down").font(.title3) }
                Spacer()
                Text(showQueue ? "UP NEXT" : "NOW PLAYING")
                    .font(.system(size: 12, weight: .semibold, design: .monospaced)).tracking(3)
                    .foregroundColor(Color.orbitSub)
                Spacer()
                Button { showQueue.toggle() } label: {
                    Image(systemName: "list.bullet").font(.title3)
                        .foregroundColor(showQueue ? Color.orbitAccent : Color.orbitText)
                }
            }
            .foregroundColor(Color.orbitText)

            if let track = player.current {
                if showQueue {
                    QueueList()
                } else {
                    Spacer(minLength: 0)
                    Cover(url: track.artURL, size: 310)
                        .background(Color.orbitAccent.offset(x: 10, y: 10))
                    Spacer(minLength: 0)
                }

                HStack(alignment: .center) {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(track.title).font(.title2.weight(.heavy)).foregroundColor(Color.orbitText).lineLimit(2)
                        Text(track.artistLine).font(.body).foregroundColor(Color.orbitSub).lineLimit(1)
                    }
                    Spacer()
                    Button { Task { await library.toggleLike(track) } } label: {
                        Image(systemName: library.isLiked(track) ? "heart.fill" : "heart").font(.title2)
                            .foregroundColor(library.isLiked(track) ? Color.orbitAccent : Color.orbitText)
                    }
                }

                VStack(spacing: 4) {
                    Slider(value: Binding(get: { dragging ?? player.position }, set: { dragging = $0 }),
                           in: 0...max(player.duration, 1),
                           onEditingChanged: { editing in
                               if !editing, let d = dragging { player.seek(d); dragging = nil }
                           })
                        .tint(Color.orbitAccent)
                    HStack {
                        Text(timeText(dragging ?? player.position))
                        Spacer()
                        if let error = player.error { Text(error).foregroundColor(Color.orbitAccent).lineLimit(1) }
                        else if player.isLoading { Text("Loading…") }
                        Spacer()
                        Text(timeText(player.duration))
                    }
                    .font(.system(size: 12, design: .monospaced))
                    .foregroundColor(Color.orbitSub)
                }

                HStack {
                    Button { player.toggleShuffle() } label: {
                        Image(systemName: "shuffle").foregroundColor(player.shuffle ? Color.orbitAccent : Color.orbitSub)
                    }
                    Spacer()
                    Button { player.previous() } label: { Image(systemName: "backward.fill").font(.title) }
                    Spacer()
                    Button { player.toggle() } label: {
                        Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                            .font(.title)
                            .frame(width: 84, height: 64)
                            .background(Color.orbitAccent)
                            .foregroundColor(.black)
                    }
                    Spacer()
                    Button { player.next() } label: { Image(systemName: "forward.fill").font(.title) }
                    Spacer()
                    Button { player.cycleRepeat() } label: {
                        Image(systemName: player.repeatMode == .one ? "repeat.1" : "repeat")
                            .foregroundColor(player.repeatMode == .off ? Color.orbitSub : Color.orbitAccent)
                    }
                }
                .foregroundColor(Color.orbitText)
                .padding(.bottom, 12)
            } else {
                Spacer()
                Text("Nothing playing").foregroundColor(Color.orbitSub)
                Spacer()
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 12)
        .background(Color.orbitBg.ignoresSafeArea())
    }
}

struct QueueList: View {
    @EnvironmentObject var player: Player

    var body: some View {
        List {
            if let current = player.current {
                Section {
                    TrackRow(track: current) {}.listRowBackground(Color.orbitBg)
                } header: { SectionHeader(title: "Now playing") }
            }
            Section {
                ForEach(Array(player.upNext.enumerated()), id: \.offset) { i, track in
                    TrackRow(track: track) { player.jump(to: (player.index ?? 0) + 1 + i) }
                        .listRowBackground(Color.orbitBg)
                }
                .onDelete { player.removeUpcoming(at: $0) }
            } header: { SectionHeader(title: "Up next") }
        }
        .orbitList()
    }
}
