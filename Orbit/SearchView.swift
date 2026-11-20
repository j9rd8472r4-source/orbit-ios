import SwiftUI

// The desktop's search (searchSmart): the artist first when the query names one, then songs, artists, albums.
struct SearchView: View {
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @Environment(\.navigate) var navigate
    @State private var query = ""
    @State private var result: SearchResult?
    @State private var recent: [String] = []
    @State private var loading = false
    @State private var error: String?

    var body: some View {
        List {
            if loading {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.orbitBg)
            }
            if let error {
                Text(error).foregroundColor(Color.orbitSub).listRowBackground(Color.orbitBg)
            }
            if let r = result {
                results(r)
            } else if !loading, !recent.isEmpty {
                Section {
                    ForEach(recent, id: \.self) { q in
                        Button {
                            query = q
                            Task { await search(q) }
                        } label: {
                            Label(q, systemImage: "clock.arrow.circlepath").foregroundColor(Color.orbitText)
                        }
                        .listRowBackground(Color.orbitBg)
                    }
                } header: { SectionHeader(title: "Recent searches") }
            }
        }
        .orbitList()
        .navigationTitle("Search")
        .searchable(text: $query, prompt: "Songs, artists, albums")
        .onSubmit(of: .search) { Task { await search(query) } }
        .onChange(of: query) { q in if q.isEmpty { result = nil; error = nil } }
        .task { if let s = try? await server.call("searches", as: [String].self) { recent = s } }
    }

    @ViewBuilder
    private func results(_ r: SearchResult) -> some View {
        if let artist = r.artist, let id = artist.id {
            Button { navigate(.artist(id)) } label: {
                HStack(spacing: 14) {
                    Cover(url: artist.artURL, size: 72, round: true)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(artist.display.uppercased()).font(.system(size: 22, weight: .heavy)).foregroundColor(Color.orbitText)
                        Text("Artist · open profile").font(.caption).foregroundColor(Color.orbitSub)
                    }
                    Spacer()
                }
            }
            .buttonStyle(.plain)
            .listRowBackground(Color.orbitBg)
        }
        if !r.songs.isEmpty {
            Section {
                ForEach(Array(r.songs.enumerated()), id: \.offset) { i, track in
                    TrackRow(track: track) { player.play(r.songs, at: i) }
                        .listRowBackground(Color.orbitBg)
                }
            } header: { SectionHeader(title: "Songs") }
        }
        let others = r.artists.filter { $0.id != nil && $0.id != r.artist?.id }
        if !others.isEmpty {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 14) {
                        ForEach(Array(others.enumerated()), id: \.offset) { _, a in
                            NavigationLink(value: Route.artist(a.id ?? "")) {
                                CardView(title: a.display, subtitle: "Artist", url: a.artURL, round: true, size: 110)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.orbitBg)
            } header: { SectionHeader(title: "Artists") }
        }
        if !r.albums.isEmpty {
            Section {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: .top, spacing: 14) {
                        ForEach(Array(r.albums.enumerated()), id: \.offset) { _, a in
                            NavigationLink(value: Route.album(a.id ?? "")) {
                                CardView(title: a.display, subtitle: [a.year?.value, a.artists?.joined(separator: ", ")].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "), url: a.artURL)
                            }
                            .buttonStyle(.plain)
                        }
                    }
                    .padding(.horizontal)
                }
                .listRowInsets(EdgeInsets())
                .listRowBackground(Color.orbitBg)
            } header: { SectionHeader(title: "Albums") }
        }
    }

    @MainActor
    private func search(_ q: String) async {
        let text = q.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return }
        loading = true
        error = nil
        defer { loading = false }
        do {
            let r = try await server.call("searchSmart", [.string(text)], as: SearchResult.self)
            result = r
            server.fire("addSearch", [.string(text)])
            // The PC resolves the likeliest clicks while you read, like the desktop's prefetch.
            if let first = r.songs.first { server.fire("prefetch", [.tracks([first])]) }
        } catch {
            self.error = error.localizedDescription
        }
    }
}
