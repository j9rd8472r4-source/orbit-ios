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
        BackgroundSync.backend = backend   // the PC link's background chances (BackgroundSync.swift)
        _player = StateObject(wrappedValue: Player(backend: backend))
    }

    var body: some Scene {
        WindowGroup {
            ZStack {
                WebShell(player: player, backend: backend)
                    .ignoresSafeArea()
                    .background(Color.appBg.ignoresSafeArea())
                    #if !VIDEOS
                    .preferredColorScheme(.dark)   // Orbit and Signal (2.34 Dark Aerospace, its only theme) are always dark; Videos follows the device
                    #endif
                    .tint(Color.orbitAccent)
                #if !SIGNAL && !VIDEOS
                LaunchGate()   // Orbit's launch screen until the page's first screen is drawn (LaunchSplash.swift)
                #endif
            }
        }
    }
}

// Orbit stays portrait; only a full-screen video may turn sideways. The Videos app turns any way.
final class OrbitAppDelegate: NSObject, UIApplicationDelegate {
    private static var landscape = false

    // iOS's background refresh must be registered before launching finishes (only apps that list it: Orbit).
    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil) -> Bool {
        BackgroundSync.register()
        #if SIGNAL
        // 3.22 (Nozza): no "Undo Typing" alert when the phone is shaken (iOS's shake-to-undo; it popped up at random
        // while walking or turning the phone during videos)
        application.applicationSupportsShakeToEdit = false
        #endif
        return true
    }

    #if SIGNAL
    // 3.22: iOS woke Signal because playlist downloads finished in the background (VideoDownloads.swift)
    func application(_ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void) {
        VideoDownloads.shared.backgroundDone = completionHandler
    }
    #endif

    static func allowLandscape(_ on: Bool) {
        landscape = on
        // Back to portrait at once when a video closes in landscape.
        for case let scene as UIWindowScene in UIApplication.shared.connectedScenes {
            scene.keyWindow?.rootViewController?.setNeedsUpdateOfSupportedInterfaceOrientations()
            #if !VIDEOS
            if !on, UIDevice.current.userInterfaceIdiom != .pad { scene.requestGeometryUpdate(.iOS(interfaceOrientations: .portrait)) }
            #endif
        }
    }

    func application(_ application: UIApplication, supportedInterfaceOrientationsFor window: UIWindow?) -> UIInterfaceOrientationMask {
        #if VIDEOS
        return .all   // the Videos app turns freely (an iPad lies any way round)
        #else
        if UIDevice.current.userInterfaceIdiom == .pad { return .all }   // an iPad lies any way round
        return Self.landscape ? .allButUpsideDown : .portrait
        #endif
    }
}
