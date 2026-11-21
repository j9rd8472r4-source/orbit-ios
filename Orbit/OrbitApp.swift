import SwiftUI

// Orbit for iPhone: works on its own (no PC needed). The screens are bundled web pages (WebShell), audio is native (Player).
@main
struct OrbitApp: App {
    private let backend: Backend
    @StateObject private var player: Player

    init() {
        let backend = Backend()
        self.backend = backend
        _player = StateObject(wrappedValue: Player(backend: backend))
    }

    var body: some Scene {
        WindowGroup {
            WebShell(player: player, backend: backend)
                .ignoresSafeArea()
                .background(Color.orbitBg.ignoresSafeArea())
                .preferredColorScheme(.dark)
                .tint(Color.orbitAccent)
        }
    }
}
