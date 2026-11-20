import SwiftUI

// The desktop's Home feed (main/home.js): mixes, new releases from your artists, trending, charts, news.
struct HomeView: View {
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @Environment(\.navigate) var navigate
    @Environment(\.openURL) var openURL
    @State private var feed: HomeFeed?
    @State private var recent: [Track] = []
    @State private var error: String?
    @State private var loaded = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                if let error, feed == nil, recent.isEmpty {
                    ErrorBox(message: error) { Task { await load(force: true) } }
                }
                if !recent.isEmpty { trackShelf("Jump back in", recent) }
                ForEach(feed?.shelves ?? []) { shelf in
                    shelfView(shelf)
                }
                if !loaded { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
            }
            .padding(.vertical, 12)
        }
        .background(Color.orbitBg)
        .navigationTitle("Home")
        .refreshable { await load(force: true) }
        .task { if !loaded { await load(force: false) } }
    }

    @ViewBuilder
    private func shelfView(_ shelf: Shelf) -> some View {
        switch shelf.kind {
        case "tracks": trackShelf(shelf.title, shelf.tracks)
        case "news": newsShelf(shelf)
        default: cardShelf(shelf)
        }
    }

    private func trackShelf(_ title: String, _ tracks: [Track]) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: title).padding(.horizontal)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(Array(tracks.enumerated()), id: \.offset) { i, track in
                        TrackMenuCard(track: track) { player.play(tracks, at: i) }
                    }
                }
                .padding(.horizontal)
            }
        }
    }

    private func cardShelf(_ shelf: Shelf) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            SectionHeader(title: shelf.title).padding(.horizontal)
            ScrollView(.horizontal, showsIndicators: false) {
                HStack(alignment: .top, spacing: 14) {
                    ForEach(Array(shelf.cards.enumerated()), id: \.offset) { _, card in
                        Button { open(card, kind: shelf.kind) } label: {
                            CardView(title: card.display, subtitle: card.subtitle, url: card.artURL)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal)
            }
        }
    }

    private func newsShelf(_ shelf: Shelf) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeader(title: shelf.title).padding(.horizontal)
            ForEach(Array(shelf.cards.prefix(6).enumerated()), id: \.offset) { _, item in
                Button {
                    if let link = item.link, link.hasPrefix("https://"), let url = URL(string: link) { openURL(url) }
                } label: {
                    HStack(alignment: .top, spacing: 12) {
                        Cover(url: item.artURL, size: 72)
                        VStack(alignment: .leading, spacing: 4) {
                            Text(item.display).font(.subheadline.weight(.semibold)).foregroundColor(Color.orbitText)
                                .lineLimit(3).multilineTextAlignment(.leading)
                            Text(item.source ?? "").font(.caption).foregroundColor(Color.orbitSub)
                        }
                        Spacer(minLength: 0)
                    }
                    .padding(.horizontal)
                }
                .buttonStyle(.plain)
            }
        }
    }

    private func open(_ card: Card, kind: String) {
        switch kind {
        case "mixes": if let tracks = card.tracks, !tracks.isEmpty { player.play(tracks) }
        case "albums": if let id = card.id { navigate(.album(id)) }
        case "playlists": if let id = card.id { navigate(.chart(id, card.display)) }
        default: break
        }
    }

    // Saved feed first (instant), then a fresh one from the PC.
    @MainActor
    private func load(force: Bool) async {
        if !force, feed == nil { feed = try? await server.call("homeFeedCached", as: HomeFeed.self) }
        if let r = try? await server.call("recent", [.int(12)], as: [Track].self) { recent = r }
        do {
            feed = try await server.call("homeFeedRefresh", [.bool(force)], as: HomeFeed.self)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
        loaded = true
    }
}

// A song as a card, with the song menu on long-press.
struct TrackMenuCard: View {
    let track: Track
    let onPlay: () -> Void

    var body: some View {
        Button(action: onPlay) {
            CardView(title: track.title, subtitle: track.artistLine, url: track.artURL)
        }
        .buttonStyle(.plain)
        .contextMenu {
            TrackMenu(track: track) { Text("More…") }
        }
    }
}
