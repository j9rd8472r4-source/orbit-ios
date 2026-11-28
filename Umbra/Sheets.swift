import SwiftUI
import UIKit

// The sheets: tabs, bookmarks/history, Customize (the pencil), site protection.

private extension Color {
    static let umbraBone = Color(uiColor: Palette.bone)
    static let umbraSub = Color(uiColor: Palette.sub)
}

// MARK: Tabs

struct TabInfo: Identifiable {
    let id: UUID
    let title: String
    let subtitle: String
    let isPrivate: Bool
    let isCurrent: Bool
}

struct TabsView: View {
    @State var tabs: [TabInfo]
    var accent: Color
    var onSelect: (UUID) -> Void
    var onClose: (UUID) -> Void
    var onNew: (Bool) -> Void
    var onCloseAll: (Bool) -> Void
    @Environment(\.dismiss) var dismiss

    var body: some View {
        NavigationView {
            List {
                section(title: "Tabs", privateOnly: false)
                if tabs.contains(where: { $0.isPrivate }) {
                    section(title: "Private tabs", privateOnly: true)
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle("\(tabs.count) \(tabs.count == 1 ? "tab" : "tabs")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Menu {
                        Button(role: .destructive) { onCloseAll(false); dismiss() } label: { Label("Close All Tabs", systemImage: "xmark") }
                        Button(role: .destructive) { onCloseAll(true); dismiss() } label: { Label("Close Private Tabs", systemImage: "eyeglasses") }
                    } label: { Text("Close…") }
                }
                ToolbarItemGroup(placement: .bottomBar) {
                    Button { onNew(true); dismiss() } label: { Label("Private", systemImage: "eyeglasses") }
                    Spacer()
                    Button { onNew(false); dismiss() } label: { Label("New Tab", systemImage: "plus") }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        .tint(accent)
    }

    @ViewBuilder private func section(title: String, privateOnly: Bool) -> some View {
        Section(title) {
            ForEach(tabs.filter { $0.isPrivate == privateOnly }) { t in
                Button {
                    onSelect(t.id)
                    dismiss()
                } label: {
                    HStack(spacing: 12) {
                        Image(systemName: t.isPrivate ? "eyeglasses" : "globe")
                            .foregroundColor(t.isPrivate ? Color(uiColor: Palette.privatePurple) : .umbraSub)
                            .frame(width: 22)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(t.title).lineLimit(1).foregroundColor(.umbraBone)
                            if !t.subtitle.isEmpty {
                                Text(t.subtitle).font(.caption).lineLimit(1).foregroundColor(.umbraSub)
                            }
                        }
                        Spacer()
                        if t.isCurrent { Image(systemName: "checkmark").foregroundColor(accent) }
                    }
                }
                .swipeActions {
                    Button(role: .destructive) {
                        onClose(t.id)
                        tabs.removeAll { $0.id == t.id }
                    } label: { Label("Close", systemImage: "xmark") }
                }
            }
        }
    }
}

// MARK: Bookmarks and history

struct LinkRow: Identifiable {
    let id: UUID
    let title: String
    let url: String
    let detail: String
}

struct LinkListView: View {
    let title: String
    @State var rows: [LinkRow]
    var accent: Color
    var emptyText: String
    var clearTitle: String?
    var onOpen: (String, Bool) -> Void
    var onDelete: (UUID) -> Void
    var onClear: (() -> Void)?
    @State var query = ""
    @Environment(\.dismiss) var dismiss

    private var filtered: [LinkRow] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        if q.isEmpty { return rows }
        return rows.filter { $0.title.lowercased().contains(q) || $0.url.lowercased().contains(q) }
    }

    var body: some View {
        NavigationView {
            Group {
                if rows.isEmpty {
                    VStack(spacing: 10) {
                        Image(systemName: "tray").font(.largeTitle).foregroundColor(.umbraSub)
                        Text(emptyText).foregroundColor(.umbraSub).multilineTextAlignment(.center)
                    }
                    .padding()
                } else {
                    List {
                        ForEach(filtered.prefix(500)) { r in
                            Button {
                                onOpen(r.url, false)
                                dismiss()
                            } label: {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(r.title).lineLimit(1).foregroundColor(.umbraBone)
                                    Text(r.detail.isEmpty ? r.url : r.detail).font(.caption).lineLimit(1).foregroundColor(.umbraSub)
                                }
                            }
                            .contextMenu {
                                Button { onOpen(r.url, false); dismiss() } label: { Label("Open", systemImage: "arrow.up.right.square") }
                                Button { onOpen(r.url, true); dismiss() } label: { Label("Open in Private Tab", systemImage: "eyeglasses") }
                                Button { UIPasteboard.general.string = r.url } label: { Label("Copy Link", systemImage: "doc.on.doc") }
                            }
                            .swipeActions {
                                Button(role: .destructive) {
                                    onDelete(r.id)
                                    rows.removeAll { $0.id == r.id }
                                } label: { Label("Delete", systemImage: "trash") }
                            }
                        }
                    }
                    .listStyle(.plain)
                    .searchable(text: $query)
                }
            }
            .navigationTitle(title)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                ToolbarItem(placement: .cancellationAction) {
                    if let clearTitle = clearTitle, let onClear = onClear, !rows.isEmpty {
                        Button(clearTitle, role: .destructive) {
                            onClear()
                            rows.removeAll()
                        }
                    }
                }
            }
        }
        .tint(accent)
    }
}

// MARK: Customize (the pencil)

struct CustomizeView: View {
    @State var theme = Store.shared.state.theme
    @State var engine = Store.shared.state.search
    @State var shortcuts = Store.shared.state.shortcuts
    @State var confirmReset = false
    @Environment(\.dismiss) var dismiss

    let backgrounds = ["#070707", "#000000", "#131215", "#0d1420", "#14100c", "#1b1b1f", "#f3efe6", "#ffffff"]
    let accents = ["#ff3322", "#9b7bff", "#b9a2ff", "#79bcdf", "#4fd18b", "#f2c14e", "#ff4fa3", "#ece6d6"]

    var body: some View {
        NavigationView {
            Form {
                Section("Background") {
                    swatches(backgrounds, selected: theme.background) { theme.background = $0 }
                    ColorPicker("Custom colour", selection: Binding(
                        get: { Color(uiColor: UIColor(hex: theme.background) ?? Palette.ink) },
                        set: { theme.background = UIColor($0).hexString }), supportsOpacity: false)
                }
                Section("Accent") {
                    swatches(accents, selected: theme.accent) { theme.accent = $0 }
                    ColorPicker("Custom colour", selection: Binding(
                        get: { Color(uiColor: UIColor(hex: theme.accent) ?? Palette.accent) },
                        set: { theme.accent = UIColor($0).hexString }), supportsOpacity: false)
                }
                Section {
                    Toggle("Show shortcuts", isOn: $theme.showShortcuts)
                    ForEach($shortcuts) { $s in
                        VStack(alignment: .leading, spacing: 6) {
                            TextField("Name", text: $s.title)
                                .font(.body.weight(.semibold))
                            TextField("Address", text: $s.url)
                                .font(.caption.monospaced())
                                .keyboardType(.URL)
                                .textInputAutocapitalization(.never)
                                .autocorrectionDisabled()
                        }
                        .padding(.vertical, 2)
                    }
                    .onDelete { shortcuts.remove(atOffsets: $0) }
                    .onMove { shortcuts.move(fromOffsets: $0, toOffset: $1) }
                    Button {
                        shortcuts.append(Shortcut(title: "New", url: "https://"))
                    } label: { Label("Add shortcut", systemImage: "plus") }
                } header: {
                    Text("Shortcuts")
                } footer: {
                    Text("Swipe to remove. Tap Edit to drag them into a new order. On the home page, press and hold a tile for more.")
                }
                Section("Search engine") {
                    Picker("Search with", selection: $engine) {
                        ForEach(SearchEngine.allCases) { Text($0.name).tag($0) }
                    }
                }
                Section {
                    Button("Reset home to defaults", role: .destructive) { confirmReset = true }
                }
            }
            .navigationTitle("Customize home")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { EditButton() }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
            .confirmationDialog("Reset background, accent, shortcuts and search engine?", isPresented: $confirmReset, titleVisibility: .visible) {
                Button("Reset", role: .destructive) {
                    theme = HomeTheme()
                    engine = .duckduckgo
                    shortcuts = SavedState.defaultShortcuts
                }
            }
            .onChange(of: theme) { Store.shared.state.theme = $0 }
            .onChange(of: engine) { Store.shared.state.search = $0 }
            .onChange(of: shortcuts) { list in
                Store.shared.state.shortcuts = list.map { s in
                    var s = s
                    s.url = Self.normalize(s.url)
                    return s
                }
            }
        }
        .tint(Color(uiColor: UIColor(hex: theme.accent) ?? Palette.accent))
    }

    static func normalize(_ raw: String) -> String {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if t.isEmpty || t.contains("://") { return t }
        return "https://" + t
    }

    private func swatches(_ list: [String], selected: String, pick: @escaping (String) -> Void) -> some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 12) {
                ForEach(list, id: \.self) { hex in
                    Circle()
                        .fill(Color(uiColor: UIColor(hex: hex) ?? .black))
                        .frame(width: 32, height: 32)
                        .overlay(Circle().stroke(Color.umbraSub.opacity(0.5), lineWidth: 1))
                        .overlay(Circle().stroke(Color.umbraBone, lineWidth: hex.lowercased() == selected.lowercased() ? 3 : 0).padding(-4))
                        .onTapGesture { pick(hex) }
                }
            }
            .padding(.vertical, 6)
            .padding(.horizontal, 4)
        }
    }
}

// MARK: About

struct AboutView: View {
    @Environment(\.dismiss) var dismiss
    var body: some View {
        NavigationView {
            List {
                Section {
                    VStack(alignment: .leading, spacing: 6) {
                        Text("UMBRA").font(.system(size: 34, weight: .black, design: .default)).kerning(5)
                        Text("Version \(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "?") (\(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "?"))")
                            .font(.caption.monospaced()).foregroundColor(.umbraSub)
                    }.padding(.vertical, 6)
                }
                Section("How it works") {
                    Text("Pages are drawn by iOS's WebKit engine (every iPhone browser must use it). Tabs, the address bar, the home page, private tabs and protection are Umbra's own.")
                    Text("No account. Bookmarks, history, shortcuts and site settings stay on this phone. Private tabs keep nothing once closed; websites still see your IP address.")
                }
                Section("Protection") {
                    Text("Blocks \(Protection.domainCount) known ad, tracker and pop-under networks, hides common ad slots, holds pop-ups you didn't tap for, stops script jumps to other sites and other apps, and lets taps through invisible page-sized layers.")
                    Text("No ad-free guarantee: YouTube serves its video ads from YouTube itself.")
                }
                Section("Downloads") {
                    Text("Saved to Files › On My iPhone › Umbra › Downloads.")
                }
            }
            .navigationTitle("About")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
    }
}
