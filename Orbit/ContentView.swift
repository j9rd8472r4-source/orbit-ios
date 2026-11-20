import SwiftUI

struct ContentView: View {
    @EnvironmentObject var player: Player
    @State private var query = ""
    @State private var results: [Track] = []
    @State private var status = "Search for a song or artist."
    @State private var loading = false

    var body: some View {
        VStack(spacing: 0) {
            header
            searchField
            if results.isEmpty {
                Spacer()
                if loading { ProgressView().tint(Color.orbitAccent) }
                else { Text(status).foregroundColor(Color.orbitSub).multilineTextAlignment(.center).padding(.horizontal, 32) }
                Spacer()
            } else {
                list
            }
        }
        .background(Color.orbitBg.ignoresSafeArea())
        .safeAreaInset(edge: .bottom, spacing: 0) { MiniPlayer() }
    }

    private var header: some View {
        HStack {
            Text("ORBIT").font(.system(size: 22, weight: .heavy)).tracking(7).foregroundColor(Color.orbitText)
            Spacer()
            Text("TEST BUILD").font(.system(size: 10, weight: .semibold, design: .monospaced)).tracking(2).foregroundColor(Color.orbitAccent)
        }
        .padding(.horizontal, 20).padding(.top, 12).padding(.bottom, 8)
    }

    private var searchField: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass").foregroundColor(Color.orbitAccent)
            TextField("Search Audius", text: $query)
                .submitLabel(.search)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
                .foregroundColor(Color.orbitText)
                .onSubmit { Task { await search() } }
        }
        .padding(12)
        .background(Color.orbitPanel2)
        .overlay(Rectangle().stroke(Color.orbitLine, lineWidth: 1))
        .padding(.horizontal, 20).padding(.bottom, 8)
    }

    private var list: some View {
        List {
            ForEach(Array(results.enumerated()), id: \.element.id) { i, track in
                Button { player.play(results, at: i) } label: {
                    HStack(spacing: 12) {
                        Cover(url: track.artURL, size: 52)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(track.title).font(.body.weight(.semibold)).lineLimit(1)
                                .foregroundColor(player.current?.id == track.id ? Color.orbitAccent : Color.orbitText)
                            Text(track.artist).font(.subheadline).foregroundColor(Color.orbitSub).lineLimit(1)
                        }
                        Spacer()
                    }
                }
                .buttonStyle(.plain)
                .listRowBackground(Color.orbitBg)
                .listRowSeparatorTint(Color.orbitLine)
            }
        }
        .listStyle(.plain)
        .scrollContentBackground(.hidden)
    }

    @MainActor
    private func search() async {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return }
        loading = true
        defer { loading = false }
        do {
            results = try await Audius.search(q)
            status = results.isEmpty ? "No songs found for “\(q)”." : ""
        } catch {
            results = []
            status = "Search failed: \(error.localizedDescription)"
        }
    }
}

struct Cover: View {
    let url: URL?
    let size: CGFloat

    var body: some View {
        AsyncImage(url: url) { image in
            image.resizable().scaledToFill()
        } placeholder: {
            Color.orbitPanel2
        }
        .frame(width: size, height: size)
        .clipped()
    }
}

struct MiniPlayer: View {
    @EnvironmentObject var player: Player

    var body: some View {
        if let track = player.current {
            VStack(spacing: 0) {
                ProgressView(value: min(player.position, max(player.duration, 1)), total: max(player.duration, 1))
                    .tint(Color.orbitAccent)
                HStack(spacing: 12) {
                    Cover(url: track.artURL, size: 44)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(track.title).font(.subheadline.weight(.bold)).lineLimit(1).foregroundColor(Color.orbitText)
                        Text(track.artist).font(.caption).foregroundColor(Color.orbitSub).lineLimit(1)
                    }
                    Spacer()
                    Button { player.previous() } label: { Image(systemName: "backward.fill") }
                    Button { player.toggle() } label: {
                        Image(systemName: player.isPlaying ? "pause.fill" : "play.fill")
                            .frame(width: 46, height: 40)
                            .background(Color.orbitAccent)
                            .foregroundColor(.black)
                    }
                    Button { player.next() } label: { Image(systemName: "forward.fill") }
                }
                .foregroundColor(Color.orbitText)
                .padding(.horizontal, 16).padding(.vertical, 10)
            }
            .background(Color.orbitPanel)
        }
    }
}
