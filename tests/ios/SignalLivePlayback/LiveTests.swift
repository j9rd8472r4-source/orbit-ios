import XCTest

final class LiveTests: XCTestCase {
    private struct Video {
        let id: String
        let query: String
        let category: String
    }

    private let videos = [
        Video(id: "jNQXAC9IVRw", query: "Me at the zoo jawed", category: "short standard video"),
        Video(id: "aqz-KE-bpKQ", query: "Big Buck Bunny 60fps 4K Official Blender Foundation", category: "animation"),
        Video(id: "4czjS9h4Fpg", query: "Perseverance Rover's Descent and Touchdown on Mars Official NASA Video", category: "science"),
        Video(id: "uD4izuDMUQA", query: "TIMELAPSE OF THE FUTURE A Journey to the End of Time melodysheep", category: "documentary"),
        Video(id: "dQw4w9WgXcQ", query: "Rick Astley Never Gonna Give You Up official music video", category: "music"),
        Video(id: "QH2-TGUlwu4", query: "Nyan Cat original video saraj00n", category: "legacy music"),
        Video(id: "aircAruvnKk", query: "But what is a neural network 3Blue1Brown", category: "education"),
        Video(id: "oHg5SJYRHA0", query: "RickRoll'D original cotter548", category: "legacy upload")
    ]

    private struct RunResult {
        let outcome: String
        let restricted: Bool
    }

    private func row(_ app: XCUIApplication) -> [String: Any] {
        let status = app.staticTexts["live-state"].firstMatch
        guard let raw = status.value as? String,
              let data = raw.data(using: .utf8),
              let decoded = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return [:] }
        return decoded
    }

    private func snapshot(_ report: [String: Any]) -> [String: Any] {
        (report["snapshot"] as? [String: Any]) ?? [:]
    }

    private func press(_ point: [String: Double], in web: XCUIElement) -> Bool {
        guard let x = point["x"], let y = point["y"], let width = point["width"], let height = point["height"],
              width > 0, height > 0, x >= 0, x < width, y >= 0, y < height,
              web.exists, web.isHittable else { return false }
        web.coordinate(withNormalizedOffset: CGVector(dx: x / width, dy: y / height)).tap()
        return true
    }

    private func attempt(_ arm: String, video: Video, route: String, repetition: Int) -> RunResult {
        let app = XCUIApplication()
        app.launchEnvironment = ["LIVE_ARM": arm, "LIVE_ID": video.id]
        if route == "search" { app.launchEnvironment["LIVE_QUERY"] = video.query }
        app.launch()
        defer { app.terminate() }
        let web = app.webViews.firstMatch
        let clock = ProcessInfo.processInfo
        var deadline = clock.systemUptime + 20
        var selectionIssued = false
        var playIssued = false
        var scrolls = 0
        var nextScroll = clock.systemUptime + 4
        var report: [String: Any] = [:]
        var outcome = "timeout"
        var restricted = false
        while clock.systemUptime < deadline {
            report = row(app)
            let state = snapshot(report)
            if let reason = report["blocked"] as? String {
                outcome = reason
                restricted = true
                break
            }
            if let reason = state["restriction"] as? String {
                outcome = reason
                break
            }
            if report["frame"] != nil {
                outcome = report["firstClick"] == nil ? "autoplay-frame" : "frame"
                break
            }
            if report["mediaError"] != nil {
                outcome = "media-error"
                break
            }
            if route == "search", !selectionIssued {
                if let hit = state["result"] as? [String: Double], press(hit, in: web) {
                    selectionIssued = true
                    deadline = clock.systemUptime + 25
                } else if state["path"] as? String == "/results", scrolls < 2, clock.systemUptime >= nextScroll, web.exists, web.isHittable {
                    web.swipeUp()
                    scrolls += 1
                    nextScroll = clock.systemUptime + 2
                }
            } else if !playIssued, state["watchSelected"] as? Bool == true,
                      let hit = state["play"] as? [String: Double], press(hit, in: web) {
                playIssued = true
                deadline = clock.systemUptime + 30
            }
            Thread.sleep(forTimeInterval: 0.3)
        }
        if outcome == "timeout" {
            if route == "search", !selectionIssued { outcome = "result-not-tappable" }
            else if report["firstClick"] == nil { outcome = playIssued ? "no-trusted-click" : "no-visible-play-control" }
        }
        report["outcome"] = outcome
        report["arm"] = arm
        report["route"] = route
        report["video"] = video.id
        report["category"] = video.category
        report["repetition"] = repetition
        report["selectionIssued"] = selectionIssued
        report["playIssued"] = playIssued
        if let data = try? JSONSerialization.data(withJSONObject: report, options: .sortedKeys),
           let text = String(data: data, encoding: .utf8) {
            print("SIGNAL_LIVE_ROW \(text)")
            let file = XCTAttachment(data: data, uniformTypeIdentifier: "public.json")
            file.name = "live-\(arm)-\(route)-\(video.id)-\(repetition).json"
            file.lifetime = .keepAlways
            add(file)
        }
        return RunResult(outcome: outcome, restricted: restricted)
    }

    func testPublicPlayback() throws {
        let first = attempt("plain", video: videos[0], route: "watch", repetition: 1)
        if first.restricted { throw XCTSkip("Public playback requires consent or verification. Stop the run.") }
        let success = ["frame", "autoplay-frame"]
        if !success.contains(first.outcome) {
            let alternate = attempt("plain", video: videos[1], route: "watch", repetition: 1)
            if alternate.restricted { throw XCTSkip("Public playback requires consent or verification. Stop the run.") }
            if !success.contains(alternate.outcome) { throw XCTSkip("Plain WKWebView did not present a content frame for either control video.") }
        }
        let arms = ["plain", "pristine", "signal51", "signalCurrent"]
        for (index, video) in videos.enumerated() {
            for shift in arms.indices {
                let arm = arms[(index + shift) % arms.count]
                let run = attempt(arm, video: video, route: "search", repetition: 1)
                if run.restricted { throw XCTSkip("Public playback requires consent or verification. Stop the run.") }
            }
        }
    }
}
