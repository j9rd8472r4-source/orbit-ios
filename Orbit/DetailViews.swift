import SwiftUI

struct ArtistView: View {
    let id: String
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @State private var page: ArtistPage?
    @State private var error: String?

    var body: some View {
        List {
            if let p = page {
                VStack(spacing: 14) {
                    Cover(url: p.art.flatMap { URL(string: $0) }, size: 190, round: true)
                    Text((p.name ?? "").uppercased())
                        .font(.system(size: 30, weight: .heavy))
                        .foregroundColor(Color.orbitText)
                        .multilineTextAlignment(.center)
                    HStack(spacing: 12) {
                        Button { player.play(p.songs) } label: { Label("Play", systemImage: "play.fill") }
                            .buttonStyle(OrbitButton(primary: true))
                        Button { if let first = p.songs.first { player.startRadio(first) } } label: {
                            Label("Radio", systemImage: "dot.radiowaves.left.and.right")
                        }
                        .buttonStyle(OrbitButton())
                    }
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .listRowBackground(Color.orbitBg)
                .listRowSeparator(.hidden)

                Section {
                    ForEach(Array(p.songs.enumerated()), id: \.offset) { i, track in
                        TrackRow(track: track) { player.play(p.songs, at: i) }
                            .listRowBackground(Color.orbitBg)
                    }
                } header: { SectionHeader(title: "Popular") }

                if !p.albums.isEmpty {
                    Section {
                        ScrollView(.horizontal, showsIndicators: false) {
                            HStack(alignment: .top, spacing: 14) {
                                ForEach(Array(p.albums.enumerated()), id: \.offset) { _, a in
                                    NavigationLink(value: Route.album(a.id ?? "")) {
                                        CardView(title: a.display, subtitle: a.year?.value, url: a.artURL)
                                    }
                                    .buttonStyle(.plain)
                                }
                            }
                            .padding(.horizontal)
                        }
                        .listRowInsets(EdgeInsets())
                        .listRowBackground(Color.orbitBg)
                    } header: { SectionHeader(title: "Discography") }
                }
            } else if let error {
                ErrorBox(message: error) { Task { await load() } }.listRowBackground(Color.orbitBg)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.orbitBg)
            }
        }
        .orbitList()
        .navigationBarTitleDisplayMode(.inline)
        .task { if page == nil { await load() } }
    }

    @MainActor
    private func load() async {
        do {
            page = try await server.call("artist", [.string(id)], as: ArtistPage.self)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

struct AlbumView: View {
    let id: String
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @State private var page: AlbumPage?
    @State private var error: String?

    var body: some View {
        List {
            if let p = page {
                VStack(spacing: 12) {
                    Cover(url: p.art.flatMap { URL(string: $0) }, size: 230)
                    Text(p.title ?? "Album").font(.title2.weight(.heavy)).foregroundColor(Color.orbitText).multilineTextAlignment(.center)
                    Text([p.artists?.joined(separator: ", "), p.year?.value].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " · "))
                        .font(.subheadline).foregroundColor(Color.orbitSub)
                    PlayButtons(tracks: p.tracks)
                }
                .frame(maxWidth: .infinity)
                .padding(.vertical, 8)
                .listRowBackground(Color.orbitBg)
                .listRowSeparator(.hidden)

                ForEach(Array(p.tracks.enumerated()), id: \.offset) { i, track in
                    TrackRow(track: track, showArt: false) { player.play(p.tracks, at: i) }
                        .listRowBackground(Color.orbitBg)
                }
            } else if let error {
                ErrorBox(message: error) { Task { await load() } }.listRowBackground(Color.orbitBg)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.orbitBg)
            }
        }
        .orbitList()
        .navigationBarTitleDisplayMode(.inline)
        .task { if page == nil { await load() } }
    }

    @MainActor
    private func load() async {
        do {
            page = try await server.call("album", [.string(id)], as: AlbumPage.self)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// Any list of songs fetched from the PC: Liked, Recently played, a chart.
struct RemoteListView: View {
    let title: String
    let fetch: (Server) async throws -> [Track]
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @State private var tracks: [Track]?
    @State private var error: String?

    var body: some View {
        List {
            if let tracks {
                if tracks.isEmpty {
                    Text("Nothing here yet.").foregroundColor(Color.orbitSub).listRowBackground(Color.orbitBg)
                } else {
                    PlayButtons(tracks: tracks).listRowBackground(Color.orbitBg).listRowSeparator(.hidden)
                }
                ForEach(Array(tracks.enumerated()), id: \.offset) { i, track in
                    TrackRow(track: track) { player.play(tracks, at: i) }
                        .listRowBackground(Color.orbitBg)
                }
            } else if let error {
                ErrorBox(message: error) { Task { await reload() } }.listRowBackground(Color.orbitBg)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.orbitBg)
            }
        }
        .orbitList()
        .navigationTitle(title)
        .refreshable { await reload() }
        .task { if tracks == nil { await reload() } }
    }

    @MainActor
    private func reload() async {
        do {
            tracks = try await fetch(server)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }
}

// One of your playlists (stored on the PC, shared with the desktop).
struct PlaylistView: View {
    let id: Int
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player
    @EnvironmentObject var library: Library
    @Environment(\.dismiss) var dismiss
    @State private var detail: PlaylistDetail?
    @State private var error: String?
    @State private var renaming = false
    @State private var newName = ""
    @State private var confirmDelete = false

    var body: some View {
        List {
            if let d = detail {
                if d.tracks.isEmpty {
                    Text("No songs yet. Use ⋯ › Add to playlist on any song.").foregroundColor(Color.orbitSub).listRowBackground(Color.orbitBg)
                } else {
                    PlayButtons(tracks: d.tracks).listRowBackground(Color.orbitBg).listRowSeparator(.hidden)
                }
                ForEach(Array(d.tracks.enumerated()), id: \.offset) { i, track in
                    TrackRow(track: track) { player.play(d.tracks, at: i) }
                        .listRowBackground(Color.orbitBg)
                }
                .onDelete { offsets in Task { await remove(offsets, from: d.tracks) } }
            } else if let error {
                ErrorBox(message: error) { Task { await load() } }.listRowBackground(Color.orbitBg)
            } else {
                ProgressView().frame(maxWidth: .infinity).listRowBackground(Color.orbitBg)
            }
        }
        .orbitList()
        .navigationTitle(detail?.name ?? "Playlist")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button { newName = detail?.name ?? ""; renaming = true } label: { Label("Rename", systemImage: "pencil") }
                    Button(role: .destructive) { confirmDelete = true } label: { Label("Delete playlist", systemImage: "trash") }
                } label: { Image(systemName: "ellipsis.circle") }
            }
        }
        .alert("Rename playlist", isPresented: $renaming) {
            TextField("Name", text: $newName)
            Button("Save") { Task { await rename() } }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Delete this playlist?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { Task { await delete() } }
        }
        .refreshable { await load() }
        .task { if detail == nil { await load() } }
    }

    @MainActor
    private func load() async {
        do {
            detail = try await server.call("playlist", [.int(id)], as: PlaylistDetail.self)
            error = nil
        } catch {
            self.error = error.localizedDescription
        }
    }

    @MainActor
    private func remove(_ offsets: IndexSet, from tracks: [Track]) async {
        for i in offsets where tracks.indices.contains(i) {
            try? await server.run("removeFromPlaylist", [.int(id), .string(tracks[i].id)])
        }
        await load()
        await library.refresh()
    }

    @MainActor
    private func rename() async {
        let name = newName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { return }
        try? await server.run("renamePlaylist", [.int(id), .string(name)])
        await load()
        await library.refresh()
    }

    @MainActor
    private func delete() async {
        try? await server.run("deletePlaylist", [.int(id)])
        await library.refresh()
        dismiss()
    }
}
