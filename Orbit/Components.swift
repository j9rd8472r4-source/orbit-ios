import SwiftUI

struct Cover: View {
    let url: URL?
    let size: CGFloat
    var round = false

    var body: some View {
        AsyncImage(url: url) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            Color.orbitPanel2
        }
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: round ? size / 2 : 0))
    }
}

struct SectionHeader: View {
    let title: String

    var body: some View {
        Text(title.uppercased())
            .font(.system(size: 15, weight: .heavy))
            .tracking(2)
            .foregroundColor(Color.orbitText)
    }
}

struct CardView: View {
    let title: String
    let subtitle: String?
    let url: URL?
    var round = false
    var size: CGFloat = 140

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Cover(url: url, size: size, round: round)
            Text(title).font(.subheadline.weight(.semibold)).foregroundColor(Color.orbitText).lineLimit(1)
            if let subtitle, !subtitle.isEmpty {
                Text(subtitle).font(.caption).foregroundColor(Color.orbitSub).lineLimit(1)
            }
        }
        .frame(width: size, alignment: .leading)
    }
}

// The skewed red slab from the desktop's play button, kept simple.
struct OrbitButton: ButtonStyle {
    var primary = false

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 14, weight: .heavy))
            .textCase(.uppercase)
            .padding(.horizontal, 18)
            .padding(.vertical, 11)
            .foregroundColor(primary ? .black : Color.orbitText)
            .background(primary ? Color.orbitAccent : Color.orbitPanel2)
            .overlay(Rectangle().stroke(primary ? Color.clear : Color.orbitLine, lineWidth: 1))
            .opacity(configuration.isPressed ? 0.7 : 1)
    }
}

struct ErrorBox: View {
    let message: String
    let retry: () -> Void

    var body: some View {
        VStack(spacing: 12) {
            Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundColor(Color.orbitAccent)
            Text(message).multilineTextAlignment(.center).foregroundColor(Color.orbitSub)
            Button("Try again", action: retry).buttonStyle(OrbitButton())
        }
        .frame(maxWidth: .infinity)
        .padding(.vertical, 32)
    }
}

struct PlayButtons: View {
    let tracks: [Track]
    @EnvironmentObject var player: Player

    var body: some View {
        HStack(spacing: 12) {
            Button { player.play(tracks) } label: { Label("Play", systemImage: "play.fill") }
                .buttonStyle(OrbitButton(primary: true))
            Button { player.play(tracks.shuffled()) } label: { Label("Shuffle", systemImage: "shuffle") }
                .buttonStyle(OrbitButton())
        }
    }
}

struct TrackRow: View {
    let track: Track
    var showArt = true
    let onPlay: () -> Void
    @EnvironmentObject var player: Player

    var body: some View {
        HStack(spacing: 12) {
            Button(action: onPlay) {
                HStack(spacing: 12) {
                    if showArt { Cover(url: track.artURL, size: 48) }
                    VStack(alignment: .leading, spacing: 2) {
                        HStack(spacing: 6) {
                            Text(track.title)
                                .font(.body.weight(.semibold))
                                .foregroundColor(player.current?.id == track.id ? Color.orbitAccent : Color.orbitText)
                                .lineLimit(1)
                            if track.explicit == true {
                                Text("E").font(.caption2.weight(.bold)).foregroundColor(Color.orbitSub)
                                    .padding(.horizontal, 4)
                                    .overlay(RoundedRectangle(cornerRadius: 2).stroke(Color.orbitSub, lineWidth: 1))
                            }
                        }
                        Text(track.artistLine).font(.subheadline).foregroundColor(Color.orbitSub).lineLimit(1)
                    }
                    Spacer(minLength: 0)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            TrackMenu(track: track) {
                Image(systemName: "ellipsis").foregroundColor(Color.orbitSub).frame(width: 32, height: 44)
            }
        }
    }
}

// The song "⋯" menu: the same actions as the desktop's right-click menu.
struct TrackMenu<L: View>: View {
    let track: Track
    @ViewBuilder let label: () -> L
    @EnvironmentObject var player: Player
    @EnvironmentObject var library: Library
    @Environment(\.navigate) var navigate

    var body: some View {
        Menu {
            Button { player.playNext(track) } label: { Label("Play next", systemImage: "text.insert") }
            Button { player.addToQueue(track) } label: { Label("Add to queue", systemImage: "text.append") }
            Button { Task { await library.toggleLike(track) } } label: {
                Label(library.isLiked(track) ? "Remove from Liked" : "Like", systemImage: library.isLiked(track) ? "heart.slash" : "heart")
            }
            if !library.playlists.isEmpty {
                Menu {
                    ForEach(library.playlists) { p in
                        Button(p.name) { Task { await library.add(track, to: p) } }
                    }
                } label: { Label("Add to playlist", systemImage: "music.note.list") }
            }
            Button { player.startRadio(track) } label: { Label("Song radio", systemImage: "dot.radiowaves.left.and.right") }
            if let artist = track.firstArtistId {
                Button { navigate(.artist(artist)) } label: { Label("Go to artist", systemImage: "person") }
            }
            if let album = track.albumId {
                Button { navigate(.album(album)) } label: { Label("Go to album", systemImage: "square.stack") }
            }
        } label: {
            label()
        }
    }
}

extension View {
    func orbitList() -> some View {
        self.listStyle(.plain)
            .scrollContentBackground(.hidden)
            .background(Color.orbitBg)
    }
}

func timeText(_ seconds: Double) -> String {
    guard seconds.isFinite, seconds >= 0 else { return "0:00" }
    let s = Int(seconds)
    return String(format: "%d:%02d", s / 60, s % 60)
}
