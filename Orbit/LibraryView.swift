import SwiftUI

struct LibraryView: View {
    @EnvironmentObject var server: Server
    @EnvironmentObject var library: Library
    @State private var artists: [Card] = []
    @State private var creating = false
    @State private var newName = ""
    @State private var confirmDisconnect = false

    var body: some View {
        List {
            NavigationLink(value: Route.liked) {
                row(icon: "heart.fill", title: "Liked songs", subtitle: "\(library.likedIds.count) songs")
            }
            .listRowBackground(Color.orbitBg)
            NavigationLink(value: Route.recent) {
                row(icon: "clock.fill", title: "Recently played", subtitle: nil)
            }
            .listRowBackground(Color.orbitBg)

            Section {
                ForEach(library.playlists) { p in
                    NavigationLink(value: Route.playlist(p.id)) {
                        row(icon: "music.note.list", title: p.name, subtitle: "\(p.count) songs")
                    }
                    .listRowBackground(Color.orbitBg)
                }
                Button { newName = ""; creating = true } label: {
                    Label("New playlist", systemImage: "plus").foregroundColor(Color.orbitAccent)
                }
                .listRowBackground(Color.orbitBg)
            } header: { SectionHeader(title: "Playlists") }

            if !artists.isEmpty {
                Section {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(alignment: .top, spacing: 14) {
                            ForEach(Array(artists.enumerated()), id: \.offset) { _, a in
                                NavigationLink(value: Route.artist(a.id ?? "")) {
                                    CardView(title: a.display, subtitle: nil, url: a.artURL, round: true, size: 96)
                                }
                                .buttonStyle(.plain)
                            }
                        }
                        .padding(.horizontal)
                    }
                    .listRowInsets(EdgeInsets())
                    .listRowBackground(Color.orbitBg)
                } header: { SectionHeader(title: "Your artists") }
            }

            Section {
                HStack {
                    Text("Connected to").foregroundColor(Color.orbitSub)
                    Spacer()
                    Text(server.host).font(.system(.body, design: .monospaced)).foregroundColor(Color.orbitText)
                }
                .listRowBackground(Color.orbitBg)
                Button("Disconnect", role: .destructive) { confirmDisconnect = true }
                    .listRowBackground(Color.orbitBg)
            } header: { SectionHeader(title: "Your PC") }
        }
        .orbitList()
        .navigationTitle("Library")
        .refreshable { await load() }
        .task { await load() }
        .alert("New playlist", isPresented: $creating) {
            TextField("Name", text: $newName)
            Button("Create") { Task { await library.create(newName) } }
            Button("Cancel", role: .cancel) {}
        }
        .confirmationDialog("Disconnect from this PC?", isPresented: $confirmDisconnect, titleVisibility: .visible) {
            Button("Disconnect", role: .destructive) { server.unpair() }
        } message: {
            Text("Your library stays on the PC. You'll need the code again to reconnect.")
        }
    }

    private func row(icon: String, title: String, subtitle: String?) -> some View {
        HStack(spacing: 14) {
            Image(systemName: icon)
                .foregroundColor(.black)
                .frame(width: 48, height: 48)
                .background(Color.orbitAccent)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).font(.body.weight(.semibold)).foregroundColor(Color.orbitText)
                if let subtitle { Text(subtitle).font(.subheadline).foregroundColor(Color.orbitSub) }
            }
        }
    }

    @MainActor
    private func load() async {
        await library.refresh()
        if let a = try? await server.call("libraryArtists", as: [Card].self) { artists = a }
    }
}
