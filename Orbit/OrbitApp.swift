import SwiftUI

// Orbit for iPhone: works on its own (no PC needed). The screens are bundled web pages (WebShell), audio is native (Player),
// videos are native too (VideoPlayer).
@main
struct OrbitApp: App {
    @UIApplicationDelegateAdaptor(OrbitAppDelegate.self) private var appDelegate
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

// The app stays portrait; only a full-screen video may turn sideways.
final class OrbitAppDelegate: NSObject, UIApplicationDelegate {
    private static var landscape = false

    static func allowLandscape(_ on: Bool) {
        landscape = on
        // Back to portrait at once when a video closes in landscape.
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            scene.keyWindow?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            if !on { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
        }
    }

    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        Self.landscape ? .allButUpsideDown : .portrait
    }
}
