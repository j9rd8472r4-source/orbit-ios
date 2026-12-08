import SwiftUI
import UserNotifications

// Dispatch for iPhone. The screens and the shared mail engine are the bundled web app (Web/, built from Dispatch/app);
// this native shell provides what a page can't: provider HTTP (URLSession), the Keychain for sign-in tokens, the system
// sign-in sheet (ASWebAuthenticationSession), file-protected storage for the mail cache, notifications and sharing.
@main
struct DispatchApp: App {
    var body: some Scene {
        WindowGroup {
            HostView()
                .ignoresSafeArea()
                .background(Color.black.ignoresSafeArea())
        }
    }
}

struct HostView: UIViewControllerRepresentable {
    func makeUIViewController(context: Context) -> HostController { HostController() }
    func updateUIViewController(_ vc: HostController, context: Context) {}
}

enum Notifier {
    static func post(title: String, body: String) {
        let c = UNUserNotificationCenter.current()
        c.requestAuthorization(options: [.alert, .badge, .sound]) { ok, _ in
            guard ok else { return }
            let content = UNMutableNotificationContent()
            content.title = title
            content.body = body
            c.add(UNNotificationRequest(identifier: UUID().uuidString, content: content, trigger: nil))
        }
    }
}
