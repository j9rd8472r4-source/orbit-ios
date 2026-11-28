import Foundation

// Everything Umbra remembers, in one JSON file in Application Support (never sent anywhere).

struct Shortcut: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    var title: String
    var url: String
}

struct Bookmark: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    var title: String
    var url: String
}

struct HistoryItem: Codable, Equatable, Identifiable {
    var id: UUID = UUID()
    var title: String
    var url: String
    var date: Date
}

struct HomeTheme: Codable, Equatable {
    var background: String = Palette.defaultBackground
    var accent: String = Palette.defaultAccent
    var showShortcuts: Bool = true

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        background = (try? c.decode(String.self, forKey: .background)) ?? Palette.defaultBackground
        accent = (try? c.decode(String.self, forKey: .accent)) ?? Palette.defaultAccent
        showShortcuts = (try? c.decode(Bool.self, forKey: .showShortcuts)) ?? true
    }
}

enum SearchEngine: String, Codable, CaseIterable, Identifiable {
    case duckduckgo, google, bing, brave, startpage
    var id: String { rawValue }

    var name: String {
        switch self {
        case .duckduckgo: return "DuckDuckGo"
        case .google: return "Google"
        case .bing: return "Bing"
        case .brave: return "Brave Search"
        case .startpage: return "Startpage"
        }
    }

    private var base: String {
        switch self {
        case .duckduckgo: return "https://duckduckgo.com/"
        case .google: return "https://www.google.com/search"
        case .bing: return "https://www.bing.com/search"
        case .brave: return "https://search.brave.com/search"
        case .startpage: return "https://www.startpage.com/do/search"
        }
    }

    func url(_ query: String) -> URL {
        var c = URLComponents(string: base)!
        c.queryItems = [URLQueryItem(name: "q", value: query)]
        return c.url!
    }
}

struct SiteRule: Codable, Equatable {
    var protectionOff = false
    var allowPopups = false
    var allowRedirects = false

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        protectionOff = (try? c.decode(Bool.self, forKey: .protectionOff)) ?? false
        allowPopups = (try? c.decode(Bool.self, forKey: .allowPopups)) ?? false
        allowRedirects = (try? c.decode(Bool.self, forKey: .allowRedirects)) ?? false
    }
    var isDefault: Bool { !protectionOff && !allowPopups && !allowRedirects }
}

struct SavedState: Codable {
    static let defaultShortcuts = [
        Shortcut(title: "YouTube", url: "https://www.youtube.com/"),
        Shortcut(title: "Reddit", url: "https://www.reddit.com/"),
    ]

    var shortcuts: [Shortcut] = SavedState.defaultShortcuts
    var bookmarks: [Bookmark] = []
    var history: [HistoryItem] = []
    var theme = HomeTheme()
    var search: SearchEngine = .duckduckgo
    var sites: [String: SiteRule] = [:]
    var openTabs: [String] = []
    var selectedTab: Int = 0

    init() {}
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: CodingKeys.self)
        shortcuts = (try? c.decode([Shortcut].self, forKey: .shortcuts)) ?? SavedState.defaultShortcuts
        bookmarks = (try? c.decode([Bookmark].self, forKey: .bookmarks)) ?? []
        history = (try? c.decode([HistoryItem].self, forKey: .history)) ?? []
        theme = (try? c.decode(HomeTheme.self, forKey: .theme)) ?? HomeTheme()
        search = (try? c.decode(SearchEngine.self, forKey: .search)) ?? .duckduckgo
        sites = (try? c.decode([String: SiteRule].self, forKey: .sites)) ?? [:]
        openTabs = (try? c.decode([String].self, forKey: .openTabs)) ?? []
        selectedTab = (try? c.decode(Int.self, forKey: .selectedTab)) ?? 0
    }
}

extension Notification.Name {
    static let umbraStoreChanged = Notification.Name("UmbraStoreChanged")
}

final class Store {
    static let shared = Store()

    private let fileURL: URL
    private var saveWork: DispatchWorkItem?

    var state: SavedState {
        didSet {
            scheduleSave()
            NotificationCenter.default.post(name: .umbraStoreChanged, object: nil)
        }
    }

    private init() {
        let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("Umbra", isDirectory: true)
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        fileURL = dir.appendingPathComponent("state.json")
        if let data = try? Data(contentsOf: fileURL),
           let s = try? JSONDecoder().decode(SavedState.self, from: data) {
            state = s
        } else {
            state = SavedState()
        }
    }

    private func scheduleSave() {
        saveWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.saveNow() }
        saveWork = work
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6, execute: work)
    }

    func saveNow() {
        saveWork?.cancel()
        saveWork = nil
        guard let data = try? JSONEncoder().encode(state) else { return }
        try? data.write(to: fileURL, options: .atomic)
    }

    // MARK: site rules (keyed by registrable domain, e.g. "reddit.com")

    func rule(for site: String) -> SiteRule { state.sites[site] ?? SiteRule() }

    func updateRule(for site: String, _ change: (inout SiteRule) -> Void) {
        guard !site.isEmpty else { return }
        var r = rule(for: site)
        change(&r)
        if r.isDefault { state.sites.removeValue(forKey: site) } else { state.sites[site] = r }
    }

    // MARK: bookmarks and history

    func isBookmarked(_ url: URL?) -> Bool {
        guard let s = url?.absoluteString else { return false }
        return state.bookmarks.contains { $0.url == s }
    }

    func toggleBookmark(title: String, url: URL) {
        let s = url.absoluteString
        if let i = state.bookmarks.firstIndex(where: { $0.url == s }) {
            state.bookmarks.remove(at: i)
        } else {
            state.bookmarks.insert(Bookmark(title: title.isEmpty ? (url.host ?? s) : title, url: s), at: 0)
        }
    }

    func addHistory(title: String, url: URL) {
        let s = url.absoluteString
        var h = state.history
        if let first = h.first, first.url == s {
            h[0].title = title.isEmpty ? first.title : title
            h[0].date = Date()
        } else {
            h.insert(HistoryItem(title: title.isEmpty ? (url.host ?? s) : title, url: s, date: Date()), at: 0)
        }
        if h.count > 3000 { h.removeLast(h.count - 3000) }
        state.history = h
    }
}

// MARK: address helpers

enum Domain {
    /// "www.reddit.com" -> "reddit.com"; "news.bbc.co.uk" -> "bbc.co.uk". A simple rule, good enough for site settings.
    static func registrable(_ host: String?) -> String {
        guard let host = host?.lowercased(), !host.isEmpty else { return "" }
        let parts = host.split(separator: ".").map(String.init)
        guard parts.count > 2 else { return host }
        if parts.allSatisfy({ Int($0) != nil }) { return host }   // an IP address
        let tld = parts[parts.count - 1], sld = parts[parts.count - 2]
        let secondLevel = ["co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "go", "id", "asn"]
        if tld.count == 2 && secondLevel.contains(sld) { return parts.suffix(3).joined(separator: ".") }
        return parts.suffix(2).joined(separator: ".")
    }

    static func display(_ url: URL?) -> String {
        guard let url = url else { return "" }
        guard var host = url.host else { return url.absoluteString }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        return host
    }

    /// Turns what was typed into a page address, or a search.
    static func resolve(_ text: String, engine: SearchEngine) -> URL? {
        let t = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !t.isEmpty else { return nil }
        if !t.contains(" ") {
            if let u = URL(string: t), let scheme = u.scheme?.lowercased(),
               ["http", "https"].contains(scheme), u.host != nil {
                return u
            }
            if t.lowercased().hasPrefix("about:"), let u = URL(string: t) { return u }
            if let u = URL(string: "https://" + t), let host = u.host, looksLikeHost(host) {
                return u
            }
        }
        return engine.url(t)
    }

    private static func looksLikeHost(_ host: String) -> Bool {
        if host == "localhost" { return true }
        let parts = host.split(separator: ".")
        guard parts.count >= 2, let last = parts.last else { return false }
        if parts.count == 4 && parts.allSatisfy({ Int($0) != nil }) { return true }
        return last.count >= 2 && last.allSatisfy({ $0.isLetter })
    }
}
