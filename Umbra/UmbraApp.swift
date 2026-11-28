import UIKit

// Umbra for iPhone: a real browser (WebKit pages) with Umbra's own tabs, address bar, home page, private tabs and
// website protection. Port of the Windows Umbra v0.1.
@main
final class UmbraAppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication,
                     didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let w = UIWindow(frame: UIScreen.main.bounds)
        w.overrideUserInterfaceStyle = .dark
        w.rootViewController = BrowserViewController()
        w.makeKeyAndVisible()
        window = w
        return true
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        (window?.rootViewController as? BrowserViewController)?.persistTabs()
        Store.shared.saveNow()
    }

    func applicationWillTerminate(_ application: UIApplication) {
        (window?.rootViewController as? BrowserViewController)?.persistTabs()
        Store.shared.saveNow()
    }
}
