import SwiftUI

@main
struct OrbitApp: App {
    @StateObject private var server: Server
    @StateObject private var player: Player

    init() {
        let server = Server()
        _server = StateObject(wrappedValue: server)
        _player = StateObject(wrappedValue: Player(server: server))
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(server)
                .environmentObject(player)
                .preferredColorScheme(.dark)
                .tint(Color.orbitAccent)
        }
    }
}

// Not paired yet: the native pairing screen. Paired: the PC's phone screens (WebShell) with native audio.
struct RootView: View {
    @EnvironmentObject var server: Server
    @EnvironmentObject var player: Player

    var body: some View {
        if server.isPaired {
            WebShell(server: server, player: player)
                .ignoresSafeArea()
                .background(Color.orbitBg.ignoresSafeArea())
        } else {
            PairView()
        }
    }
}
