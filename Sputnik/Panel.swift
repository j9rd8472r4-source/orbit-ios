#if SPUTNIK
import SwiftUI

// Sputnik's own panel (tap the lime tag). It is made of the phone's own parts, so it opens even when a design is completely broken.
struct Panel: View {
    @ObservedObject private var s = Sputnik.shared
    @ObservedObject private var check = CheckUp.shared
    @State private var place = Sputnik.shared.extraPlace
    @State private var copied = ""
    @State private var asking: String?
    private let bone = Color(hex: 0xf3efe6), quiet = Color(hex: 0xa19d93), line = Color(hex: 0x34342f), field = Color(hex: 0x1b1b19)
    private func f(_ n: CGFloat) -> Font { .custom("VT323-Regular", size: n, relativeTo: .body) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 30) {
                HStack(alignment: .center, spacing: 14) {
                    Image("Mark").interpolation(.none).resizable().frame(width: 64, height: 64).background(Color.sputnik)
                    VStack(alignment: .leading, spacing: 0) {
                        Text("Sputnik").font(f(42)).foregroundColor(.sputnik)
                        Text("The test copy of Orbit. Nothing you do here changes Orbit.").font(f(18)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true)
                    }
                }.accessibilityElement(children: .combine)
                if !s.said.isEmpty { Text(s.said).font(f(20)).foregroundColor(.sputnikInk).padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Color.sputnik) }
                designs; trouble; checkUp; library; engine
            }.padding(18).padding(.top, 14).padding(.bottom, 30)
        }
        .background(Color.sputnikInk.ignoresSafeArea()).tint(.sputnik)
        .onAppear { if Date().timeIntervalSince(s.checkedAt ?? .distantPast) > 60 { s.check() } }
    }

    // MARK: designs
    private var designs: some View {
        part("Designs", trailing: AnyView(button("Look for new") { s.check(byHand: true) })) {
            row(DesignStore.builtIn, "Built in", "The design this app was installed with", nil)
            ForEach(list, id: \.key) { i in row(i.key, i.name, i.note, i) }
            if s.store.state.previous != s.store.state.current { button("Swap with \(s.store.name(of: s.store.state.previous))") { pick(s.store.state.previous) }.padding(.top, 8) }
        }
    }
    // the newest version of each, and older ones only while they are open
    private var list: [DesignInfo] {
        let gone = Set(s.store.feed?.pulled ?? []), st = s.store.state
        var known = st.installed; for d in s.store.feed?.designs ?? [] { known[d.key] = d }
        let all: [DesignInfo] = known.values.filter { !gone.contains($0.key) }
        let shown: [DesignInfo] = all.filter { i in
            if i.key == st.current || i.key == st.previous { return true }
            return !all.contains { $0.id == i.id && $0.rev > i.rev }
        }
        return shown.sorted { a, b in a.made == b.made ? a.key > b.key : a.made > b.made }
    }
    private func row(_ key: String, _ name: String, _ note: String, _ i: DesignInfo?) -> some View {
        let st = s.store.state, open = st.current == key, waits = st.waiting == key, here = s.store.ready(key), old = (i?.needs ?? 0) > Sputnik.engine, bad = st.failed[key]
        let word = open ? "Open" : s.busy == key ? "\(Int(s.part * 100))%" : waits ? "Waiting" : old ? "Needs an install" : bad != nil ? "Try again" : here ? "Use" : "Get"
        return VStack(alignment: .leading, spacing: 0) {
            Button { if waits { s.cancelWaiting() } else if !open, !old { pick(key) } } label: {
                HStack(alignment: .firstTextBaseline, spacing: 10) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(name).font(f(24)).foregroundColor(open ? .sputnik : bone)
                        if !note.isEmpty { Text(note).font(f(18)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true) }
                        if let bad { Text("Closed last time: \(bad)").font(f(18)).foregroundColor(Color(hex: 0xff7a5c)).fixedSize(horizontal: false, vertical: true) }
                    }
                    Spacer(minLength: 8); Text(word).font(f(20)).foregroundColor(open ? .sputnik : bone)
                }.padding(.vertical, 11).frame(minHeight: 48).contentShape(Rectangle())
            }.buttonStyle(.plain).disabled(s.busy != nil && s.busy != key).accessibilityAddTraits(open ? .isSelected : [])
            if asking == key || waits { HStack(spacing: 10) { button("Switch now") { asking = nil; use(key, now: true) }; if !waits { button("When the music stops") { asking = nil; use(key, now: false) } } }.padding(.bottom, 12) }
            line.frame(height: 1)
        }
    }
    private func pick(_ key: String) { if s.player?.isPlaying == true { asking = key } else { use(key, now: true) } }
    private func use(_ key: String, now: Bool) {
        Task { @MainActor in
            if !s.store.ready(key) { guard let i = (s.store.feed?.designs ?? []).first(where: { $0.key == key }), await s.bring(i) else { return } }
            if now { Skin.shared.closePanel { s.open(key, now: true) } } else { s.open(key) }
        }
    }

    // MARK: something's wrong
    private var trouble: some View {
        part("Something's wrong") {
            Text("Hold the lime tag the moment it happens. That saves the screen and the last minute.").font(f(19)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true).padding(.vertical, 8)
            button(copied.isEmpty ? "Copy everything for Claude" : copied, wide: true) {
                Task { @MainActor in
                    guard let p = s.player else { return }; copied = "Collecting"
                    let t = await Diary.shared.report(p, s.web)
                    if t.utf8.count <= 45_000 { UIPasteboard.general.string = t; copied = "Copied. Paste it to Claude" }
                    else { let u = FileManager.default.temporaryDirectory.appendingPathComponent("sputnik-log.txt"); try? t.write(to: u, atomically: true, encoding: .utf8); copied = ""; Skin.shared.present(UIActivityViewController(activityItems: [u], applicationActivities: nil)) }
                }
            }
            if !s.marks.isEmpty {
                ScrollView(.horizontal, showsIndicators: false) { HStack(spacing: 10) { ForEach(s.marks, id: \.self) { m in
                    Button { Skin.shared.present(UIActivityViewController(activityItems: [m, m.deletingPathExtension().appendingPathExtension("txt")], applicationActivities: nil)) } label: {
                        VStack(alignment: .leading, spacing: 4) {
                            Thumb(url: m).frame(width: 84, height: 170).clipped()
                            Text(String(m.deletingPathExtension().lastPathComponent.suffix(8)).replacingOccurrences(of: ".", with: ":")).font(f(17)).foregroundColor(quiet)
                        }
                    }.buttonStyle(.plain).contextMenu { Button("Delete", role: .destructive) { s.forget(m) } }.accessibilityLabel("Moment \(m.deletingPathExtension().lastPathComponent), share")
                } }.padding(.top, 14) }
            }
        }
    }

    // MARK: check-up
    private var checkUp: some View {
        part("Check-up") {
            Text("About two minutes. Sputnik opens its own pages, times them and plays a bit of the song in the bar. Leave the phone alone while it runs; tap the tag to stop.").font(f(19)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true).padding(.vertical, 8)
            HStack(spacing: 10) { button("Start the check-up") { check.start() }; if !check.last.isEmpty { button("Send the result") { check.share() } } }
            if !check.lines.isEmpty {
                let bad = check.lines.filter { $0.ok == false }.count
                Text(bad == 0 ? "Everything worked." : "\(bad) problem\(bad == 1 ? "" : "s") found.").font(f(24)).foregroundColor(bad == 0 ? .sputnik : Color(hex: 0xff7a5c)).padding(.top, 14)
                ForEach(check.lines) { l in
                    HStack(alignment: .top, spacing: 10) {
                        Text(l.ok == nil ? "-" : l.ok! ? "+" : "!").font(f(20)).foregroundColor(l.ok == false ? Color(hex: 0xff7a5c) : .sputnik).frame(width: 12)
                        VStack(alignment: .leading, spacing: 0) { Text(l.name).font(f(20)).foregroundColor(bone); Text(l.text).font(f(17)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true) }
                    }.padding(.vertical, 5).accessibilityElement(children: .combine)
                }
            }
        }
    }

    // MARK: library
    private var library: some View {
        part("Your library") {
            Text("In Orbit, tap Settings, App, Back up, and choose Sputnik in the list. Or save the file and pick it here. Songs you download here take their own space.").font(f(19)).foregroundColor(quiet).fixedSize(horizontal: false, vertical: true).padding(.vertical, 8)
            button("Choose a backup") { Skin.shared.closePanel { Backup.shared.pick() } }
            if let e = Install.expires { Text("Sputnik opens until \(e.formatted(date: .abbreviated, time: .shortened)).").font(f(19)).foregroundColor(quiet).padding(.top, 12) }
        }
    }

    // MARK: engine
    // all of these are normally on
    private static let parts: [(key: Engine.Key, name: String)] = [(.lockMotion, "Moving Lock Screen pictures"), (.lockPictures, "Lock Screen pictures"), (.songReading, "Song reading"), (.artistPictures, "Artist pictures"), (.nextSong, "Next songs ahead"), (.haptics, "Vibration")]
    private var engine: some View {
        part("Engine") {
            Text("Turn a part off to see if it causes a problem.").font(f(19)).foregroundColor(quiet).padding(.vertical, 8)
            ForEach(Self.parts, id: \.name) { p in
                Toggle(isOn: Binding(get: { Engine.on(p.key) }, set: { on in s.set(p.key, on ? nil : 0); if on, !Engine.on(p.key) { s.set(p.key, 1) } })) { Text(p.name).font(f(22)).foregroundColor(bone) }.frame(minHeight: 48)
            }
            if !s.mine.isEmpty { button("All as normal") { for k in Engine.Key.allCases { s.set(k, nil) } } }
            Text("Another place to look for designs").font(f(19)).foregroundColor(quiet).padding(.top, 18)
            TextField("", text: $place, prompt: Text("Only if Claude gives you an address").foregroundColor(quiet)).font(f(20)).foregroundColor(bone).textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL).padding(12).background(field).onSubmit { s.extraPlace = place }.accessibilityLabel("Another place to look for designs")
        }
    }

    // MARK: pieces
    private func part<C: View>(_ title: String, trailing: AnyView? = nil, @ViewBuilder _ inner: () -> C) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack { Text(title).font(f(28)).foregroundColor(.sputnik).accessibilityAddTraits(.isHeader); Spacer(); trailing }.padding(.bottom, 6)
            Color.sputnik.frame(height: 2); inner()
        }
    }
    private func button(_ t: String, wide: Bool = false, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Text(t).font(f(21)).foregroundColor(bone).padding(.horizontal, 14).frame(maxWidth: wide ? .infinity : nil, minHeight: 44).background(field).contentShape(Rectangle()) }.buttonStyle(.plain)
    }
    private struct Thumb: View {
        let url: URL; @State private var i: UIImage?
        var body: some View { ZStack { Color(hex: 0x1b1b19); if let i { Image(uiImage: i).resizable().aspectRatio(contentMode: .fill) } }.task { i = await UIImage(contentsOfFile: url.path)?.byPreparingThumbnail(ofSize: CGSize(width: 252, height: 546)) } }
    }
}
#endif
