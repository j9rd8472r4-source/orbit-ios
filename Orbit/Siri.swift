import AppIntents

// Orbit 5.0: hands-free in the car. App Shortcuts are Siri phrases any app can offer with no permission from Apple (unlike
// a full CarPlay app or SiriKit, which a sideloaded Apple ID can't get), so "Hey Siri, pause Orbit" works through CarPlay,
// AirPods and the watch. They run inside Orbit without opening it (iOS starts it in the background if needed) and land in
// Player through OrbitRemote, the same way the Live Activity and widget buttons do. Orbit only (not Signal or Videos).
#if !SIGNAL && !VIDEOS

private func say(_ ok: Bool?, _ done: String) -> IntentDialog {
    switch ok {
    case true?: return IntentDialog(stringLiteral: done)
    case false?: return IntentDialog(stringLiteral: "Nothing's loaded in Orbit yet. Pick something on your iPhone first.")
    case nil: return IntentDialog(stringLiteral: "Orbit isn't ready. Open it once on your iPhone.")
    }
}

struct SiriPlayIntent: AppIntent {
    static let title: LocalizedStringResource = "Play Orbit"
    static let description = IntentDescription("Carries on with what Orbit was playing.")
    static let openAppWhenRun = false
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let ok = await OrbitRemote.run(.play)
        return .result(dialog: say(ok, "Playing."))
    }
}

struct SiriPauseIntent: AppIntent {
    static let title: LocalizedStringResource = "Pause Orbit"
    static let openAppWhenRun = false
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let ok = await OrbitRemote.run(.pause)
        return .result(dialog: say(ok, "Paused."))
    }
}

struct SiriNextIntent: AppIntent {
    static let title: LocalizedStringResource = "Next song in Orbit"
    static let openAppWhenRun = false
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let ok = await OrbitRemote.run(.next)
        return .result(dialog: say(ok, "Next one."))
    }
}

struct SiriPreviousIntent: AppIntent {
    static let title: LocalizedStringResource = "Previous song in Orbit"
    static let openAppWhenRun = false
    func perform() async throws -> some IntentResult & ProvidesDialog {
        let ok = await OrbitRemote.run(.previous)
        return .result(dialog: say(ok, "Going back."))
    }
}

struct OrbitShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(intent: SiriPlayIntent(), phrases: ["Play \(.applicationName)", "Resume \(.applicationName)", "Play music in \(.applicationName)"])
        AppShortcut(intent: SiriPauseIntent(), phrases: ["Pause \(.applicationName)", "Stop \(.applicationName)"])
        AppShortcut(intent: SiriNextIntent(), phrases: ["Next song in \(.applicationName)", "Skip in \(.applicationName)", "\(.applicationName) next"])
        AppShortcut(intent: SiriPreviousIntent(), phrases: ["Previous song in \(.applicationName)", "\(.applicationName) go back"])
    }
}

#endif
