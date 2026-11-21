import Foundation
import Security

// The connection to Orbit on the user's PC (desktop: Settings > iPhone; main/phone-server.js).
// Catalogue, streams and the library all live there; the phone keeps only the address and the pairing code.
final class Server: ObservableObject {
    @Published private(set) var host: String       // "192.168.1.20:47800"
    @Published private(set) var isPaired: Bool
    private var code: String

    init() {
        host = UserDefaults.standard.string(forKey: "host") ?? ""
        code = Keychain.read() ?? ""
        isPaired = !(UserDefaults.standard.string(forKey: "host") ?? "").isEmpty && !(Keychain.read() ?? "").isEmpty
    }

    // Checks the address and code against the PC before saving them.
    @MainActor
    func pair(host rawHost: String, code rawCode: String) async throws {
        var h = rawHost.trimmingCharacters(in: .whitespacesAndNewlines).replacingOccurrences(of: "http://", with: "")
        while h.hasSuffix("/") { h.removeLast() }
        if !h.contains(":") { h += ":47800" }
        let c = rawCode.uppercased().filter { $0.isLetter || $0.isNumber }
        guard let url = URL(string: "http://\(h)/api/ping") else { throw ServerError.message("That address doesn't look right.") }
        var req = URLRequest(url: url)
        req.timeoutInterval = 8
        req.setValue("Bearer \(c)", forHTTPHeaderField: "Authorization")
        let (data, response) = try await URLSession.shared.data(for: req)
        try Self.check(data, response)
        host = h
        code = c
        UserDefaults.standard.set(h, forKey: "host")
        Keychain.save(c)
        isPaired = true
    }

    @MainActor
    func unpair() {
        Keychain.delete()
        UserDefaults.standard.removeObject(forKey: "host")
        host = ""
        code = ""
        isPaired = false
    }

    // Calls a desktop API function by name (the allow-list is in main/phone-server.js).
    func call<T: Decodable>(_ name: String, _ args: [Arg] = [], as type: T.Type = T.self) async throws -> T {
        let data = try await request(name, args)
        guard let value = try JSONDecoder().decode(Reply<T>.self, from: data).data else { throw ServerError.message("The PC sent no data.") }
        return value
    }

    // For calls whose answer doesn't matter.
    func run(_ name: String, _ args: [Arg] = []) async throws {
        _ = try await request(name, args)
    }

    func fire(_ name: String, _ args: [Arg] = []) {
        Task { try? await run(name, args) }
    }

    // The phone screens (orbit-app/phone/ on the PC). The code goes in the fragment, which never leaves the phone.
    var appURL: URL? {
        guard isPaired else { return nil }
        return URL(string: "http://\(host)/app/?native=1#code=\(code)")
    }

    // AVPlayer can't send headers, so the code rides in the query string (LAN or Tailscale only).
    func streamURL(_ path: String) -> URL? {
        URL(string: "http://\(host)\(path)?code=\(code)")
    }

    private func request(_ name: String, _ args: [Arg]) async throws -> Data {
        guard isPaired, let url = URL(string: "http://\(host)/api/call") else { throw ServerError.message("Not connected to your PC.") }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.timeoutInterval = 30
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("Bearer \(code)", forHTTPHeaderField: "Authorization")
        req.httpBody = try JSONEncoder().encode(CallBody(name: name, args: args))
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            try Self.check(data, response)
            return data
        } catch let e as URLError {
            throw ServerError.message(e.code == .cancelled ? "Cancelled." : "Can't reach your PC. Is it on, with Orbit open and iPhone access turned on?")
        }
    }

    private static func check(_ data: Data, _ response: URLResponse) throws {
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else {
            let message = (try? JSONDecoder().decode(ErrorReply.self, from: data))?.error
            throw ServerError.message(message ?? "The PC answered \(status).")
        }
    }

    private struct CallBody: Encodable { let name: String; let args: [Arg] }
    private struct Reply<T: Decodable>: Decodable { let data: T? }
    private struct ErrorReply: Decodable { let error: String }
}

enum Arg: Encodable {
    case string(String), int(Int), bool(Bool), track(Track), tracks([Track])

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .string(let v): try c.encode(v)
        case .int(let v): try c.encode(v)
        case .bool(let v): try c.encode(v)
        case .track(let v): try c.encode(v)
        case .tracks(let v): try c.encode(v)
        }
    }
}

enum ServerError: LocalizedError {
    case message(String)
    var errorDescription: String? {
        switch self { case .message(let m): return m }
    }
}

// The pairing code is a password for the PC's library: keep it in the Keychain, not in settings.
enum Keychain {
    private static let base: [String: Any] = [
        kSecClass as String: kSecClassGenericPassword,
        kSecAttrService as String: "orbit.pairing",
        kSecAttrAccount as String: "code",
    ]

    static func save(_ value: String) {
        SecItemDelete(base as CFDictionary)
        var add = base
        add[kSecValueData as String] = Data(value.utf8)
        add[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock   // background playback may need it while locked
        SecItemAdd(add as CFDictionary, nil)
    }

    static func read() -> String? {
        var q = base
        q[kSecReturnData as String] = true
        q[kSecMatchLimit as String] = kSecMatchLimitOne
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    static func delete() {
        SecItemDelete(base as CFDictionary)
    }
}
