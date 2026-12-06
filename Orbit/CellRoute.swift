import Foundation
import Network

// Signal 3.10 (Nozza, 2026-12-06): "mobile data for the first frame".
//
// What we learned: when YouTube's bot check refuses Signal on home Wi-Fi, turning Wi-Fi off, starting the video on mobile
// data, then turning Wi-Fi back on plays the rest fine. Only the stream lookup (and the first media requests) are judged
// by the connection; the rest of the video streams happily over Wi-Fi.
//
// So, always and with no setting (Nozza's call, an exception to AI_HANDOFF rule 9 he made himself):
//   - Wi-Fi and mobile data both up: the stream lookup, the stream lists and the opening seconds go over mobile data
//     (Network.framework connections bound to the cellular interface), and AVPlayer fetches everything after that over
//     Wi-Fi as normal. If mobile data is too weak to answer in time, it quietly falls back to Wi-Fi.
//   - Wi-Fi only, or mobile data only: everything uses what there is, exactly as before.
//
// Pieces: CellRoute (is mobile data usable right now?), CellHTTP (a small HTTPS/1.1 client bound to mobile data),
// CellProxy (a 127.0.0.1 server AVPlayer fetches the opening segments from; it fetches them over mobile data) and
// WatchReports (point 3: YouTube's own watch-time reports, with the real position). HDFirstLoader (VideoPlayer.swift)
// rewrites the HLS lists so the opening segments point at CellProxy.
final class CellRoute {
    static let shared = CellRoute()
    private let cellMonitor = NWPathMonitor(requiredInterfaceType: .cellular)
    private let wifiMonitor = NWPathMonitor(requiredInterfaceType: .wifi)
    private let queue = DispatchQueue(label: "signal.cellroute")
    private let lock = NSLock()
    private var cell = false, wifi = false, started = false
    private var cellFailures: [Date] = []
    var onChange: (() -> Void)?

    func start() {
        lock.lock(); defer { lock.unlock() }
        guard !started else { return }
        started = true
        cellMonitor.pathUpdateHandler = { [weak self] p in self?.set(cell: p.status == .satisfied) }
        wifiMonitor.pathUpdateHandler = { [weak self] p in self?.set(wifi: p.status == .satisfied) }
        cellMonitor.start(queue: queue)
        wifiMonitor.start(queue: queue)
        CellProxy.shared.start()
    }
    private func set(cell c: Bool? = nil, wifi w: Bool? = nil) {
        lock.lock()
        let before = (cell, wifi)
        if let c { cell = c }
        if let w { wifi = w }
        let changed = before != (cell, wifi)
        lock.unlock()
        if changed { DispatchQueue.main.async { self.onChange?() } }
    }
    var cellUp: Bool { lock.lock(); defer { lock.unlock() }; return cell }
    var wifiUp: Bool { lock.lock(); defer { lock.unlock() }; return wifi }
    // Both connections up: lookups and opening seconds go over mobile data.
    var split: Bool { lock.lock(); defer { lock.unlock() }; return cell && wifi }
    // "Strong enough": mobile data that failed twice in the last 2 minutes (timeouts, no route) sits out for those 2 minutes,
    // so a weak signal costs one short wait, not one on every video.
    var useCell: Bool {
        lock.lock(); defer { lock.unlock() }
        cellFailures.removeAll { Date().timeIntervalSince($0) > 120 }
        return cell && wifi && cellFailures.count < 2 && CellProxy.shared.port > 0
    }
    func noteCellFailure() { lock.lock(); cellFailures.append(Date()); lock.unlock() }
    func noteCellSuccess() { lock.lock(); cellFailures.removeAll(); lock.unlock() }
}

// A minimal HTTPS/1.1 client over a connection that may only use mobile data. One request per connection
// ("Connection: close"), no compression, redirects followed. Enough for YouTube's player answers, HLS lists and segments.
enum CellHTTP {
    struct Response { let status: Int; let headers: [String: String]; let body: Data
        func header(_ name: String) -> String? { headers[name.lowercased()] }
    }
    private static let queue = DispatchQueue(label: "signal.cellhttp", attributes: .concurrent)
    private static let limit = 48 << 20

    static func fetch(_ req: URLRequest, timeout: TimeInterval, redirects: Int = 4) async throws -> Response {
        guard let url = req.url, url.scheme == "https", let host = url.host else { throw URLError(.badURL) }
        var path = url.path.isEmpty ? "/" : url.path
        if let q = url.query { path += "?" + q }
        let method = req.httpMethod ?? "GET"
        var head = "\(method) \(path) HTTP/1.1\r\nHost: \(host)\r\nConnection: close\r\nAccept-Encoding: identity\r\n"
        for (k, v) in req.allHTTPHeaderFields ?? [:] where !["host", "connection", "accept-encoding", "content-length"].contains(k.lowercased()) {
            head += "\(k): \(v)\r\n"
        }
        let body = req.httpBody ?? Data()
        if method != "GET" || !body.isEmpty { head += "Content-Length: \(body.count)\r\n" }
        head += "\r\n"
        var wire = Data(head.utf8); wire.append(body)
        let raw = try await exchange(host: host, port: UInt16(url.port ?? 443), request: wire, timeout: timeout)
        guard let r = parse(raw, final: true) else { throw URLError(.cannotParseResponse) }
        if [301, 302, 303, 307, 308].contains(r.status), redirects > 0, let loc = r.header("location"), let next = URL(string: loc, relativeTo: url)?.absoluteURL {
            var again = req
            again.url = next
            if r.status == 303 || (r.status != 307 && r.status != 308 && method == "POST") { again.httpMethod = "GET"; again.httpBody = nil }
            return try await fetch(again, timeout: timeout, redirects: redirects - 1)
        }
        return r
    }

    private final class Once {
        private let lock = NSLock()
        private var cont: CheckedContinuation<Data, Error>?
        init(_ c: CheckedContinuation<Data, Error>) { cont = c }
        func finish(_ result: Result<Data, Error>) {
            lock.lock(); let c = cont; cont = nil; lock.unlock()
            c?.resume(with: result)
        }
    }

    private static func exchange(host: String, port: UInt16, request: Data, timeout: TimeInterval) async throws -> Data {
        let params = NWParameters(tls: NWProtocolTLS.Options(), tcp: NWProtocolTCP.Options())
        params.requiredInterfaceType = .cellular
        params.prohibitExpensivePaths = false
        let conn = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? .https, using: params)
        return try await withCheckedThrowingContinuation { (c: CheckedContinuation<Data, Error>) in
            let once = Once(c)
            var buffer = Data()
            func done(_ result: Result<Data, Error>) { once.finish(result); conn.cancel() }
            func receive() {
                conn.receive(minimumIncompleteLength: 1, maximumLength: 512 * 1024) { data, _, complete, error in
                    if let data { buffer.append(data) }
                    if buffer.count > limit { return done(.failure(URLError(.dataLengthExceedsMaximum))) }
                    if parse(buffer, final: false) != nil { return done(.success(buffer)) }
                    if complete { return done(buffer.isEmpty ? .failure(URLError(.networkConnectionLost)) : .success(buffer)) }
                    if let error { return done(buffer.isEmpty ? .failure(error) : .success(buffer)) }
                    receive()
                }
            }
            conn.stateUpdateHandler = { state in
                switch state {
                case .ready:
                    conn.send(content: request, completion: .contentProcessed { error in if let error { done(.failure(error)) } })
                    receive()
                case .waiting(let error), .failed(let error): done(.failure(error))   // waiting: no mobile data route right now
                case .cancelled: once.finish(.failure(URLError(.cancelled)))
                default: break
                }
            }
            conn.start(queue: queue)
            queue.asyncAfter(deadline: .now() + timeout) { done(.failure(URLError(.timedOut))) }
        }
    }

    // A whole response (headers + full body) or nil while more is needed. final: the connection ended, take what's there.
    static func parse(_ data: Data, final: Bool) -> Response? {
        guard let split = data.range(of: Data("\r\n\r\n".utf8)), let headText = String(data: data[..<split.lowerBound], encoding: .utf8) else { return nil }
        var lines = headText.components(separatedBy: "\r\n")
        let statusLine = lines.removeFirst().split(separator: " ")
        guard statusLine.count >= 2, let status = Int(statusLine[1]) else { return nil }
        var headers = [String: String]()
        for l in lines { if let i = l.firstIndex(of: ":") { headers[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces) } }
        let rest = data[split.upperBound...]
        if headers["transfer-encoding"]?.lowercased().contains("chunked") == true {
            var out = Data(), i = rest.startIndex
            while true {
                guard let lineEnd = rest[i...].range(of: Data("\r\n".utf8)),
                      let sizeText = String(data: rest[i..<lineEnd.lowerBound], encoding: .utf8),
                      let size = Int(sizeText.split(separator: ";").first.map(String.init)?.trimmingCharacters(in: .whitespaces) ?? "", radix: 16) else { return nil }
                let start = lineEnd.upperBound
                if size == 0 { return Response(status: status, headers: headers, body: out) }
                guard rest.distance(from: start, to: rest.endIndex) >= size + 2 else { return nil }
                let end = rest.index(start, offsetBy: size)
                out.append(rest[start..<end])
                i = rest.index(end, offsetBy: 2)
            }
        }
        if let n = headers["content-length"].flatMap({ Int($0) }) {
            guard rest.count >= n else { return nil }
            return Response(status: status, headers: headers, body: Data(rest.prefix(n)))
        }
        if status == 204 || status == 304 || (100..<200).contains(status) { return Response(status: status, headers: headers, body: Data()) }
        return final ? Response(status: status, headers: headers, body: Data(rest)) : nil
    }
}

// AVPlayer can't choose a network, so the opening segments are pointed at this local server (127.0.0.1 only), which
// fetches them over mobile data (and over the normal route if mobile data fails), then hands them to AVPlayer.
final class CellProxy {
    static let shared = CellProxy()
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "signal.cellproxy")
    private let lock = NSLock()
    private var boundPort: UInt16 = 0
    var port: UInt16 { lock.lock(); defer { lock.unlock() }; return boundPort }

    func start() {
        guard listener == nil else { return }
        let params = NWParameters.tcp
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: .any)
        params.acceptLocalOnly = true
        guard let l = try? NWListener(using: params) else { return }
        listener = l
        l.stateUpdateHandler = { [weak self, weak l] state in
            guard let self else { return }
            switch state {
            case .ready: self.lock.lock(); self.boundPort = l?.port?.rawValue ?? 0; self.lock.unlock()
            case .failed:
                self.lock.lock(); self.boundPort = 0; self.lock.unlock()
                self.listener?.cancel(); self.listener = nil
                self.queue.asyncAfter(deadline: .now() + 1) { self.start() }   // e.g. after the app was suspended
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] c in self?.serve(c) }
        l.start(queue: queue)
    }

    // The local address AVPlayer should fetch `url` from (nil if the server isn't up: the segment then loads normally).
    func local(_ url: URL) -> String? {
        let p = port
        guard p > 0, let enc = url.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
        return "http://127.0.0.1:\(p)/s?u=\(enc)"
    }

    private func serve(_ c: NWConnection) {
        c.start(queue: queue)
        var head = Data()
        func read() {
            c.receive(minimumIncompleteLength: 1, maximumLength: 64 * 1024) { [weak self] data, _, complete, error in
                if let data { head.append(data) }
                if head.range(of: Data("\r\n\r\n".utf8)) != nil { self?.answer(c, head); return }
                if complete || error != nil || head.count > 32 * 1024 { c.cancel(); return }
                read()
            }
        }
        read()
    }

    private func answer(_ c: NWConnection, _ head: Data) {
        let text = String(decoding: head, as: UTF8.self)
        let lines = text.components(separatedBy: "\r\n")
        let parts = (lines.first ?? "").split(separator: " ")
        var range: String?
        for l in lines.dropFirst() where l.lowercased().hasPrefix("range:") { range = String(l.dropFirst(6)).trimmingCharacters(in: .whitespaces) }
        guard parts.count >= 2, let comps = URLComponents(string: "http://127.0.0.1" + parts[1]), comps.path == "/s",
              let raw = comps.queryItems?.first(where: { $0.name == "u" })?.value, let target = URL(string: raw),
              target.scheme == "https", target.host?.hasSuffix(".googlevideo.com") == true else {
            return send(c, status: 400, headers: [:], body: Data(), head: false)
        }
        let isHead = parts[0] == "HEAD"
        var req = URLRequest(url: target, timeoutInterval: 20)
        req.setValue(VideoUA.value, forHTTPHeaderField: "User-Agent")
        if let range { req.setValue(range, forHTTPHeaderField: "Range") }
        Task {
            var status = 502, headers = [String: String](), body = Data()
            do {
                let r = try await CellHTTP.fetch(req, timeout: 12)
                CellRoute.shared.noteCellSuccess()
                status = r.status; body = r.body
                for k in ["content-type", "content-range", "accept-ranges"] { if let v = r.header(k) { headers[k] = v } }
            } catch {
                CellRoute.shared.noteCellFailure()
                // mobile data failed: the normal route, so the video still starts
                if let (data, resp) = try? await URLSession.shared.data(for: req), let http = resp as? HTTPURLResponse {
                    status = http.statusCode; body = data
                    for k in ["Content-Type", "Content-Range", "Accept-Ranges"] { if let v = http.value(forHTTPHeaderField: k) { headers[k.lowercased()] = v } }
                }
            }
            self.send(c, status: status, headers: headers, body: body, head: isHead)
        }
    }

    private func send(_ c: NWConnection, status: Int, headers: [String: String], body: Data, head: Bool) {
        var h = "HTTP/1.1 \(status) \(HTTPURLResponse.localizedString(forStatusCode: status).capitalized)\r\n"
        for (k, v) in headers { h += "\(k): \(v)\r\n" }
        h += "Content-Length: \(body.count)\r\nConnection: close\r\n\r\n"
        var out = Data(h.utf8)
        if !head { out.append(body) }
        c.send(content: out, isComplete: true, completion: .contentProcessed { _ in c.cancel() })
    }
}

// The User-Agent of Signal's stream lookup (Web/yt.js VISION.userAgent): segment and report requests use the same one.
enum VideoUA { static let value = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15" }

// What the page tells the player about a stream, carried in the stream address's #fragment (never sent to YouTube):
// route=cell (the lookup went over mobile data), pb / wt (YouTube's playback and watch-time report addresses).
struct StreamHints {
    var cell = false
    var playback: URL?
    var watchtime: URL?
    static func split(_ url: URL) -> (URL, StreamHints?) {
        guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false), let frag = c.fragment, !frag.isEmpty else { return (url, nil) }
        c.fragment = nil
        var h = StreamHints()
        for item in URLComponents(string: "s://h/?" + frag)?.queryItems ?? [] {
            switch item.name {
            case "route": h.cell = item.value == "cell"
            case "pb": h.playback = item.value.flatMap { URL(string: $0) }.flatMap(Self.report)
            case "wt": h.watchtime = item.value.flatMap { URL(string: $0) }.flatMap(Self.report)
            default: break
            }
        }
        return (c.url ?? url, h)
    }
    private static func report(_ u: URL) -> URL? {
        guard u.scheme == "https", let host = u.host, ["s.youtube.com", "www.youtube.com", "youtube.com", "m.youtube.com"].contains(host),
              u.path.hasPrefix("/api/stats/") else { return nil }
        return u
    }
}

// Point 3 (Nozza, 2026-12-06): the real YouTube app reports what you watch; Signal went silent after the lookup, which is
// what a downloader looks like. Every player answer carries YouTube's own report addresses (playbackTracking); Signal now
// sends them with the REAL position from the player: one "playback" report when the picture starts, a watch-time report
// every 3 minutes of playing, on pause, after a seek, and a final one when the video ends, closes or is replaced. About
// 3-6 requests per video. Anonymous, like the lookup (no account), over the same connection the lookup used.
final class WatchReports {
    private var playbackURL: URL?, watchtimeURL: URL?
    private var cell = false
    private var cpn = ""
    private var startedAt = Date()
    private var segStart: Double = 0, lastPos: Double = 0, lastTick = Date(), lastSent = Date.distantPast
    private var sentPlayback = false, active = false, wasPlaying = false
    var onSent: (() -> Void)?

    func begin(_ hints: StreamHints?, start: Double) {
        finish(position: lastPos, duration: 0)
        guard let hints, hints.playback != nil || hints.watchtime != nil else { active = false; return }
        playbackURL = hints.playback; watchtimeURL = hints.watchtime; cell = hints.cell
        let alphabet = Array("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
        cpn = String((0..<16).map { _ in alphabet[Int.random(in: 0..<64)] })
        startedAt = Date(); segStart = start; lastPos = start; lastTick = Date(); lastSent = Date()
        sentPlayback = false; active = true; wasPlaying = false
    }

    // First picture on screen.
    func started(position: Double, duration: Double) {
        guard active, !sentPlayback else { return }
        sentPlayback = true
        segStart = position; lastPos = position
        if let u = playbackURL { send(u, ["cmt": f(position), "len": f(duration)]) }
    }

    // Twice a second from the player clock.
    func tick(position: Double, duration: Double, playing: Bool) {
        guard active, sentPlayback else { return }
        let wall = Date().timeIntervalSince(lastTick)
        lastTick = Date()
        if abs(position - lastPos) > wall + 4 {   // a seek: report what was watched up to it, then start a new stretch
            watchtime(st: segStart, et: lastPos, duration: duration, state: "playing")
            segStart = position
        } else if wasPlaying && !playing && lastPos - segStart > 1 {
            watchtime(st: segStart, et: position, duration: duration, state: "paused")
            segStart = position
        } else if playing && Date().timeIntervalSince(lastSent) >= 180 {
            watchtime(st: segStart, et: position, duration: duration, state: "playing")
            segStart = position
        }
        lastPos = position; wasPlaying = playing
    }

    // Ended, closed or replaced.
    func finish(position: Double, duration: Double) {
        guard active else { return }
        active = false
        guard sentPlayback else { return }
        watchtime(st: segStart, et: position, duration: duration, state: "paused", final: true)
    }

    private func watchtime(st: Double, et: Double, duration: Double, state: String, final: Bool = false) {
        guard let u = watchtimeURL, et - st >= 1, st.isFinite, et.isFinite else { return }
        var p = ["cmt": f(et), "st": f(st), "et": f(et), "state": state]
        if duration > 0 { p["len"] = f(duration) }
        if final { p["final"] = "1" }
        send(u, p)
    }

    private func f(_ x: Double) -> String { String(format: "%.3f", max(0, x)) }

    private func send(_ base: URL, _ extra: [String: String]) {
        guard var c = URLComponents(url: base, resolvingAgainstBaseURL: false) else { return }
        var items = (c.queryItems ?? []).filter { i in !["ver", "cpn", "rt", "el"].contains(i.name) && extra[i.name] == nil }
        items += [URLQueryItem(name: "ver", value: "2"), URLQueryItem(name: "cpn", value: cpn), URLQueryItem(name: "el", value: "detailpage"),
                  URLQueryItem(name: "rt", value: f(Date().timeIntervalSince(startedAt)))]
        items += extra.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        c.queryItems = items
        guard let url = c.url else { return }
        lastSent = Date()
        var req = URLRequest(url: url, timeoutInterval: 10)
        req.setValue(VideoUA.value, forHTTPHeaderField: "User-Agent")
        let viaCell = cell && CellRoute.shared.useCell
        let done = onSent
        Task.detached {
            if viaCell, let r = try? await CellHTTP.fetch(req, timeout: 8), (200..<300).contains(r.status) { await MainActor.run { done?() }; return }
            if let (_, response) = try? await URLSession.shared.data(for: req),
               let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) { await MainActor.run { done?() } }
        }
    }
}
