import Foundation
import WebKit

// The player's line to Orbit's backend, which runs in the page (Web/local.js: YouTube Music, library, history) on the
// phone itself, so nothing here needs a PC. Calls the same names as the PC's API: prepare, radio, addHistory, setListened, prefetch.
final class Backend {
    weak var web: WKWebView?

    // The answer comes back as JSON text ({"v": ...}): a script that returns nothing can crash WebKit's own conversion.
    @MainActor
    func call(_ name: String, _ args: [Any] = []) async throws -> Any? {
        guard let web else { throw BackendError.message("Still starting. Try again in a moment.") }
        let text: Any = try await withCheckedThrowingContinuation { done in
            web.callAsyncJavaScript("return JSON.stringify({ v: await window.orbitLocal.call(name, args) })",
                                    arguments: ["name": name, "args": args], in: nil, in: .page) { result in
                switch result {
                case .success(let value): done.resume(returning: value)
                case .failure(let error):
                    // The page's own error text ("No connection..."), not WebKit's wrapper around it.
                    let message = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String
                    done.resume(throwing: BackendError.message(message?.replacingOccurrences(of: "Error: ", with: "") ?? error.localizedDescription))
                }
            }
        }
        guard let json = text as? String, let obj = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any] else { return nil }
        let v = obj["v"]
        return v is NSNull ? nil : v
    }

    // A call that gives up after `seconds`. The two are raced by hand: a task group waits for every child before it returns, and
    // a call to the page can't be cancelled, so a limit made with a group never let go (a start waited out a 20 s lookup).
    @MainActor
    func call(_ name: String, _ args: [Any], within seconds: Double) async -> Result<Any?, Error> {
        await withCheckedContinuation { (done: CheckedContinuation<Result<Any?, Error>, Never>) in
            let once = Once()
            Task { @MainActor in
                let answer: Result<Any?, Error>
                do { answer = .success(try await self.call(name, args)) } catch { answer = .failure(error) }
                if once.first() { done.resume(returning: answer) }
            }
            Task { @MainActor in
                try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
                if once.first() { done.resume(returning: .failure(BackendError.message("no answer within \(Int(seconds.rounded(.up))) s"))) }
            }
        }
    }
    // Only ever touched on the main thread.
    private final class Once { private var used = false; func first() -> Bool { if used { return false }; used = true; return true } }

    // For calls whose answer doesn't matter.
    func fire(_ name: String, _ args: [Any] = []) {
        Task { @MainActor in _ = try? await call(name, args) }
    }

    func decode<T: Decodable>(_ value: Any?, as type: T.Type) -> T? {
        guard let value, JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return try? JSONDecoder().decode(T.self, from: data)
    }

    // A track as a plain object for the page.
    static func json(_ track: Track) -> Any {
        (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(track))) ?? [:]
    }
}

enum BackendError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let m): return m }
    }
}
