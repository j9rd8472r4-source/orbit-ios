import SwiftUI
import UIKit

@main
struct OrbitApp: App {
    @StateObject private var server: Server
    @StateObject private var player: Player
    @StateObject private var library: Library

    init() {
        let server = Server()
        _server = StateObject(wrappedValue: server)
        _player = StateObject(wrappedValue: Player(server: server))
        _library = StateObject(wrappedValue: Library(server: server))

        // Bars in the Orbit palette (ink background, bone text, heavy titles).
        let nav = UINavigationBarAppearance()
        nav.configureWithOpaqueBackground()
        nav.backgroundColor = UIColor(Color.orbitBg)
        nav.shadowColor = .clear
        nav.titleTextAttributes = [.foregroundColor: UIColor(Color.orbitText)]
        nav.largeTitleTextAttributes = [.foregroundColor: UIColor(Color.orbitText), .font: UIFont.systemFont(ofSize: 32, weight: .heavy)]
        UINavigationBar.appearance().standardAppearance = nav
        UINavigationBar.appearance().scrollEdgeAppearance = nav
        let tab = UITabBarAppearance()
        tab.configureWithOpaqueBackground()
        tab.backgroundColor = UIColor(Color.orbitPanel)
        UITabBar.appearance().standardAppearance = tab
        UITabBar.appearance().scrollEdgeAppearance = tab
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(server)
                .environmentObject(player)
                .environmentObject(library)
                .preferredColorScheme(.dark)
                .tint(Color.orbitAccent)
        }
    }
}

struct RootView: View {
    @EnvironmentObject var server: Server
    @EnvironmentObject var library: Library

    var body: some View {
        if server.isPaired {
            TabView {
                OrbitTab { HomeView() }
                    .tabItem { Label("Home", systemImage: "house.fill") }
                OrbitTab { SearchView() }
                    .tabItem { Label("Search", systemImage: "magnifyingglass") }
                OrbitTab { LibraryView() }
                    .tabItem { Label("Library", systemImage: "square.stack.fill") }
            }
            .task { await library.refresh() }
        } else {
            PairView()
        }
    }
}

// One tab: its own navigation stack, the mini player above the tab bar, and `navigate` for song menus.
struct OrbitTab<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @State private var path = NavigationPath()

    var body: some View {
        NavigationStack(path: $path) {
            content()
                .navigationDestination(for: Route.self) { RouteView(route: $0) }
        }
        .environment(\.navigate, { path.append($0) })
        .safeAreaInset(edge: .bottom, spacing: 0) { MiniPlayer() }
    }
}
