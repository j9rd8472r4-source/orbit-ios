import Foundation
import Network

// Network availability for video startup. A satisfied path can still fail a real media request.
final class CellRoute {
    static let shared = CellRoute()
    private static let settings: [String: Any] = {
        guard let file = Bundle.main.url(forResource: "phone-config", withExtension: "json", subdirectory: "SignalWeb"),
              let data = try? Data(contentsOf: file),
              let config = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let signal = config["signal"] as? [String: Any] else { return [:] }
        return signal
    }()
    static let requestTimeout = settings["routeTimeoutSeconds"] as? Double ?? 5
    static let qualityFloor = settings["routeQualityFloorKbps"] as? Double ?? 320
    static let qualityMaxAge = settings["routeQualityMaxAgeSeconds"] as? Double ?? 90
    private let cellMonitor = NWPathMonitor(requiredInterfaceType: .cellular)
    private let wifiMonitor = NWPathMonitor(requiredInterfaceType: .wifi)
    private let queue = DispatchQueue(label: "signal.cellroute")
    private let lock = NSLock()
    private var cell = false, wifi = false, started = false
    private var cellFailures: [Date] = []
    private var samples: [NWInterface.InterfaceType: [(kbps: Double, at: Date)]] = [:]
    private var pathGeneration: [NWInterface.InterfaceType: Int] = [:]
    private var lastMedia: (url: URL, at: Date)?
    private var lastProbe = Date.distantPast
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
        if c != nil { samples[.cellular] = nil; pathGeneration[.cellular, default: 0] += 1; cellFailures.removeAll() }
        if w != nil { samples[.wifi] = nil; pathGeneration[.wifi, default: 0] += 1 }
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
        // The first-frame route needs the local segment server. If it has not bound yet,
        // use the normal path rather than claiming a cellular start that becomes Wi-Fi.
        guard cell && wifi && cellFailures.count < 2 && CellProxy.shared.port > 0 else { return false }
        if let cellRate = recentRate(.cellular), cellRate < Self.qualityFloor {
            return cellRate > (recentRate(.wifi) ?? Self.qualityFloor)
        }
        return true
    }
    private func recentRate(_ path: NWInterface.InterfaceType) -> Double? {
        let now = Date()
        let rates = (samples[path] ?? []).filter { now.timeIntervalSince($0.at) < Self.qualityMaxAge }.map(\.kbps).sorted()
        guard !rates.isEmpty else { return nil }
        return rates[rates.count / 2]
    }
    var keepCellular: Bool {
        lock.lock(); defer { lock.unlock() }
        guard let wifiRate = recentRate(.wifi), wifiRate < Self.qualityFloor else { return false }
        return (recentRate(.cellular) ?? Self.qualityFloor) >= wifiRate
    }
    func openingHeight(cellular: Bool) -> Int {
        lock.lock(); defer { lock.unlock() }
        let path: NWInterface.InterfaceType = cellular || (cell && !wifi) ? .cellular : .wifi
        let slow = Self.settings["slowOpeningKbps"] as? Double ?? 1400
        let height = Self.settings["slowOpeningHeight"] as? Int ?? 360
        return (recentRate(path) ?? slow) < slow ? height : 720
    }

    func generation(_ path: NWInterface.InterfaceType) -> Int {
        lock.lock(); defer { lock.unlock() }
        return pathGeneration[path, default: 0]
    }

    func recordTransfer(_ path: NWInterface.InterfaceType, bytes: Int, seconds: TimeInterval, generation: Int) {
        guard bytes >= 32_768, seconds > 0 else { return }
        lock.lock(); defer { lock.unlock() }
        guard pathGeneration[path, default: 0] == generation else { return }
        let previous = samples[path] ?? []
        samples[path] = Array(previous.suffix(4)) + [(Double(bytes) * 0.008 / seconds, Date())]
    }
    func rememberMedia(_ url: URL) {
        lock.lock(); defer { lock.unlock() }
        lastMedia = (url, Date())
    }
    func probeWhileIdle() {
        lock.lock()
        guard cell, wifi, let media = lastMedia, Date().timeIntervalSince(media.at) < Self.qualityMaxAge,
              Date().timeIntervalSince(lastProbe) >= Self.qualityMaxAge else { lock.unlock(); return }
        let paths = [NWInterface.InterfaceType.wifi, .cellular].filter { recentRate($0) == nil }.map { ($0, pathGeneration[$0, default: 0]) }
        if !paths.isEmpty { lastProbe = Date() }
        lock.unlock()
        for (path, generation) in paths {
            Task {
                let start = ProcessInfo.processInfo.systemUptime
                var request = URLRequest(url: media.url)
                request.setValue("bytes=0-65535", forHTTPHeaderField: "Range")
                let response = try? await CellHTTP.fetch(request, timeout: 2, redirects: 0, interface: path,
                                                         mediaOnly: true, byteLimit: 128 * 1024)
                if let response, response.status == 206 {
                    recordTransfer(path, bytes: response.body.count, seconds: response.transferSeconds ?? (ProcessInfo.processInfo.systemUptime - start), generation: generation)
                }
            }
        }
    }
    func noteCellFailure() { lock.lock(); cellFailures.append(Date()); lock.unlock() }
    func noteCellSuccess() { lock.lock(); cellFailures.removeAll(); lock.unlock() }
}

// A minimal HTTPS/1.1 client over a connection that may only use mobile data. One request per connection
// ("Connection: close"), no compression, redirects followed. Enough for YouTube's player answers, HLS lists and segments.
enum CellHTTP {
    struct Response { let status: Int; let headers: [String: String]; let body: Data
        var transferSeconds: TimeInterval?
        var url: URL = URL(fileURLWithPath: "/")
        func header(_ name: String) -> String? { headers[name.lowercased()] }
    }
    private static let queue = DispatchQueue(label: "signal.cellhttp", attributes: .concurrent)
    private static let limit = 48 << 20

    static func fetch(_ req: URLRequest, timeout: TimeInterval, redirects: Int = 4, interface: NWInterface.InterfaceType = .cellular, mediaOnly: Bool = false, byteLimit: Int? = nil, onProgress: (() -> Void)? = nil) async throws -> Response {
        guard timeout > 0 else { throw URLError(.timedOut) }
        let deadline = ProcessInfo.processInfo.systemUptime + timeout
        guard let url = req.url, url.scheme == "https", let host = url.host, !mediaOnly || isMedia(url) else { throw URLError(.badURL) }
        guard let components = URLComponents(url: url, resolvingAgainstBaseURL: false) else { throw URLError(.badURL) }
        var path = components.percentEncodedPath.isEmpty ? "/" : components.percentEncodedPath
        if let q = components.percentEncodedQuery { path += "?" + q }
        let method = req.httpMethod ?? "GET"
        var head = "\(method) \(path) HTTP/1.1\r\nHost: \(host)\r\nConnection: close\r\nAccept-Encoding: identity\r\n"
        for (k, v) in req.allHTTPHeaderFields ?? [:] where !["host", "connection", "accept-encoding", "content-length"].contains(k.lowercased()) {
            head += "\(k): \(v)\r\n"
        }
        let body = req.httpBody ?? Data()
        if method != "GET" || !body.isEmpty { head += "Content-Length: \(body.count)\r\n" }
        head += "\r\n"
        var wire = Data(head.utf8); wire.append(body)
        let (raw, transferSeconds) = try await exchange(host: host, port: UInt16(url.port ?? 443), request: wire, timeout: timeout, interface: interface, resetOnData: mediaOnly && byteLimit == nil, byteLimit: byteLimit ?? limit, headOnly: method == "HEAD", onProgress: onProgress)
        guard var r = parse(raw, final: true, headOnly: method == "HEAD") else { throw URLError(.cannotParseResponse) }
        if [301, 302, 303, 307, 308].contains(r.status), redirects > 0, let loc = r.header("location"), let next = URL(string: loc, relativeTo: url)?.absoluteURL {
            var again = req
            again.url = next
            if (r.status == 303 && method != "HEAD") || (r.status != 307 && r.status != 308 && method == "POST") { again.httpMethod = "GET"; again.httpBody = nil }
            return try await fetch(again, timeout: mediaOnly ? timeout : deadline - ProcessInfo.processInfo.systemUptime,
                                   redirects: redirects - 1, interface: interface, mediaOnly: mediaOnly, byteLimit: byteLimit, onProgress: onProgress)
        }
        r.url = url
        r.transferSeconds = transferSeconds
        return r
    }

    static func isMedia(_ url: URL) -> Bool {
        url.scheme == "https" && url.host?.hasSuffix(".googlevideo.com") == true
            && (url.port == nil || url.port == 443) && url.user == nil && url.password == nil
    }

    private final class Once {
        private let lock = NSLock()
        private var cont: CheckedContinuation<(Data, TimeInterval?), Error>?
        init(_ c: CheckedContinuation<(Data, TimeInterval?), Error>) { cont = c }
        func finish(_ result: Result<(Data, TimeInterval?), Error>) {
            lock.lock(); let c = cont; cont = nil; lock.unlock()
            c?.resume(with: result)
        }
    }

    private static func exchange(host: String, port: UInt16, request: Data, timeout: TimeInterval, interface: NWInterface.InterfaceType, resetOnData: Bool, byteLimit: Int, headOnly: Bool, onProgress: (() -> Void)?) async throws -> (Data, TimeInterval?) {
        let params = NWParameters(tls: NWProtocolTLS.Options(), tcp: NWProtocolTCP.Options())
        params.requiredInterfaceType = interface
        params.prohibitExpensivePaths = false
        let connectionQueue = DispatchQueue(label: "signal.http-request", target: queue)
        let conn = NWConnection(host: NWEndpoint.Host(host), port: NWEndpoint.Port(rawValue: port) ?? .https, using: params)
        return try await withCheckedThrowingContinuation { (c: CheckedContinuation<(Data, TimeInterval?), Error>) in
            let once = Once(c)
            var buffer = Data()
            var firstByte: TimeInterval?
            var lastProgress: TimeInterval = 0
            func result() -> (Data, TimeInterval?) {
                (buffer, firstByte.map { ProcessInfo.processInfo.systemUptime - $0 }.flatMap { $0 >= 0.04 ? $0 : nil })
            }
            let timer = DispatchSource.makeTimerSource(queue: connectionQueue)
            func done(_ result: Result<(Data, TimeInterval?), Error>) {
                timer.cancel()
                once.finish(result)
                conn.cancel()
            }
            timer.setEventHandler { done(.failure(URLError(.timedOut))) }
            timer.schedule(deadline: .now() + timeout)
            timer.resume()
            func receive() {
                conn.receive(minimumIncompleteLength: 1, maximumLength: 512 * 1024) { data, _, complete, error in
                    if let data, !data.isEmpty {
                        let now = ProcessInfo.processInfo.systemUptime
                        if firstByte == nil { firstByte = now }
                        buffer.append(data)
                        if now - lastProgress >= 0.5 { onProgress?(); lastProgress = now }
                        if resetOnData { timer.schedule(deadline: .now() + timeout) }
                    }
                    if buffer.count > byteLimit { return done(.failure(URLError(.dataLengthExceedsMaximum))) }
                    if parse(buffer, final: false, headOnly: headOnly) != nil { return done(.success(result())) }
                    if complete { return done(buffer.isEmpty ? .failure(URLError(.networkConnectionLost)) : .success(result())) }
                    if let error { return done(buffer.isEmpty ? .failure(error) : .success(result())) }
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
            conn.start(queue: connectionQueue)
        }
    }

    // A whole response (headers + full body) or nil while more is needed. final: the connection ended, take what's there.
    static func parse(_ data: Data, final: Bool, headOnly: Bool = false) -> Response? {
        guard let split = data.range(of: Data("\r\n\r\n".utf8)), let headText = String(data: data[..<split.lowerBound], encoding: .utf8) else { return nil }
        var lines = headText.components(separatedBy: "\r\n")
        let statusLine = lines.removeFirst().split(separator: " ")
        guard statusLine.count >= 2, let status = Int(statusLine[1]) else { return nil }
        var headers = [String: String]()
        for l in lines { if let i = l.firstIndex(of: ":") { headers[l[..<i].lowercased()] = l[l.index(after: i)...].trimmingCharacters(in: .whitespaces) } }
        if headOnly { return Response(status: status, headers: headers, body: Data()) }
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

// A single AVPlayer item uses one session. Every media request checks that session
// when it starts. A transport failure pins the item to the surviving path.
final class MediaRoute {
    let id = UUID().uuidString
    private let lock = NSLock()
    private var preferred: NWInterface.InterfaceType = .cellular
    private var pinned = false
    private var cancelled = false
    private var logged = Set<String>()
    private let onEvent: (String, String, Int) -> Void
    let openingHeight: Int
    private var lastProgress: TimeInterval = 0

    func byteProgress(_ interface: NWInterface.InterfaceType) {
        let now = ProcessInfo.processInfo.systemUptime
        lock.lock()
        let shouldLog = !cancelled && now - lastProgress >= 0.5
        if shouldLog { lastProgress = now }
        lock.unlock()
        if shouldLog { onEvent("bytes", interface == .wifi ? "wifi" : "cell", 0) }
    }

    init(openingHeight: Int, onEvent: @escaping (String, String, Int) -> Void) {
        self.openingHeight = openingHeight
        self.onEvent = onEvent
    }

    func record(_ stage: String, _ interface: NWInterface.InterfaceType, _ status: Int) {
        let name = interface == .wifi ? "wifi" : "cell"
        lock.lock()
        let shouldLog = !cancelled && logged.insert("\(stage):\(name):\(status)").inserted
        lock.unlock()
        if shouldLog { onEvent(stage, name, status) }
    }

    func didDisplayFrame() {
        lock.lock(); defer { lock.unlock() }
        if !pinned && CellRoute.shared.keepCellular { return }
        if !pinned { preferred = .wifi }
    }

    func cancel() {
        lock.lock(); defer { lock.unlock() }
        cancelled = true
    }

    func interface() -> NWInterface.InterfaceType? {
        lock.lock(); defer { lock.unlock() }
        return cancelled ? nil : preferred
    }

    func fallback(from failed: NWInterface.InterfaceType) -> NWInterface.InterfaceType? {
        lock.lock(); defer { lock.unlock() }
        guard !cancelled else { return nil }
        let other: NWInterface.InterfaceType = failed == .wifi ? .cellular : .wifi
        guard other == .wifi ? CellRoute.shared.wifiUp : CellRoute.shared.cellUp else { return nil }
        if pinned { return preferred == failed ? nil : preferred }
        // A cellular request begun before the handoff can fail after it.
        if preferred == failed { preferred = other }
        pinned = true
        return other
    }
}

final class CellProxy {
    static let shared = CellProxy()
    private var listener: NWListener?
    private let queue = DispatchQueue(label: "signal.cellproxy")
    private let lock = NSLock()
    private var boundPort: UInt16 = 0
    var port: UInt16 { lock.lock(); defer { lock.unlock() }; return boundPort }

    // 3.20: back from another app with nothing playing, the local listener is opened afresh. While Signal was suspended
    // iOS can take its listening socket away without telling it: the next video then started through a dead address,
    // hung, and played only after a second tap. Same port when it can (a paused video's addresses keep working).
    func refresh() {
        queue.async {
            let old = self.port
            self.listener?.stateUpdateHandler = nil
            self.listener?.cancel(); self.listener = nil
            self.lock.lock(); self.boundPort = 0; self.lock.unlock()
            self.start(preferring: old)
        }
    }

    func start(preferring wanted: UInt16 = 0) {
        guard listener == nil else { return }
        let params = NWParameters.tcp
        params.allowLocalEndpointReuse = true
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: wanted > 0 ? (NWEndpoint.Port(rawValue: wanted) ?? .any) : .any)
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
                // e.g. after the app was suspended; a wanted port that's taken falls back to any port at once
                self.queue.asyncAfter(deadline: .now() + (wanted > 0 ? 0 : 1)) { self.start() }
            default: break
            }
        }
        l.newConnectionHandler = { [weak self] c in self?.serve(c) }
        l.start(queue: queue)
    }

    private var active: MediaRoute?

    func begin(_ url: URL, openingHeight: Int, onEvent: @escaping (String, String, Int) -> Void) -> (URL, MediaRoute)? {
        guard CellHTTP.isMedia(url), port != 0 else { return nil }
        let route = MediaRoute(openingHeight: openingHeight, onEvent: onEvent)
        guard let address = local(url, route: route, playlist: true) else { return nil }
        lock.lock()
        active = route
        lock.unlock()
        return (address, route)
    }

    private func local(_ url: URL, route: MediaRoute, playlist: Bool) -> URL? {
        let p = port
        guard p > 0, CellHTTP.isMedia(url),
              let encoded = url.absoluteString.addingPercentEncoding(withAllowedCharacters: .alphanumerics) else { return nil }
        let path = playlist ? "playlist.m3u8" : "media"
        return URL(string: "http://127.0.0.1:\(p)/\(path)?id=\(route.id)&u=\(encoded)")
    }

    private func lookup(_ id: String?) -> MediaRoute? {
        lock.lock(); defer { lock.unlock() }
        return active?.id == id ? active : nil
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
        guard parts.count >= 2, parts[0] == "GET" || parts[0] == "HEAD",
              let comps = URLComponents(string: "http://127.0.0.1" + parts[1]),
              ["/playlist.m3u8", "/media"].contains(comps.path),
              let route = lookup(comps.queryItems?.first(where: { $0.name == "id" })?.value),
              let raw = comps.queryItems?.first(where: { $0.name == "u" })?.value,
              let target = URL(string: raw), CellHTTP.isMedia(target) else {
            return send(c, status: 400, headers: [:], body: Data(), head: false)
        }
        let isHead = parts[0] == "HEAD", playlist = comps.path == "/playlist.m3u8"
        var req = URLRequest(url: target)
        req.httpMethod = isHead ? "HEAD" : "GET"
        req.setValue(VideoUA.value, forHTTPHeaderField: "User-Agent")
        if !playlist, let range { req.setValue(range, forHTTPHeaderField: "Range") }
        Task {
            do {
                let response = try await fetch(req, route: route, stage: playlist ? "playlist" : "media")
                var headers = [String: String]()
                for key in ["content-type", "content-range", "accept-ranges"] {
                    headers[key] = response.header(key)
                }
                var body = response.body
                if playlist, !isHead, (200..<300).contains(response.status) {
                    guard let original = String(data: body, encoding: .utf8),
                          let rewritten = rewrite(original, base: response.url, route: route) else {
                        throw URLError(.cannotParseResponse)
                    }
                    body = Data(rewritten.utf8)
                    headers = ["content-type": "application/vnd.apple.mpegurl", "cache-control": "no-store"]
                }
                if isHead, !playlist { headers["content-length"] = response.header("content-length") }
                send(c, status: response.status, headers: headers, body: body, head: isHead)
            } catch {
                send(c, status: 502, headers: [:], body: Data(), head: isHead)
            }
        }
    }

    private func fetch(_ req: URLRequest, route: MediaRoute, stage: String) async throws -> CellHTTP.Response {
        guard let interface = route.interface() else { throw URLError(.cancelled) }
        let timeout = CellRoute.requestTimeout
        func attempt(_ path: NWInterface.InterfaceType) async throws -> CellHTTP.Response {
            do {
                let start = ProcessInfo.processInfo.systemUptime
                let generation = CellRoute.shared.generation(path)
                let response = try await CellHTTP.fetch(req, timeout: timeout, interface: path, mediaOnly: true,
                                                        onProgress: { route.byteProgress(path) })
                if stage == "media", (200..<300).contains(response.status) {
                    CellRoute.shared.recordTransfer(path, bytes: response.body.count, seconds: response.transferSeconds ?? (ProcessInfo.processInfo.systemUptime - start), generation: generation)
                    CellRoute.shared.rememberMedia(response.url)
                }
                route.record(stage, path, response.status)
                return response
            } catch {
                route.record(stage, path, 0)
                throw error
            }
        }
        do {
            return try await attempt(interface)
        } catch {
            if interface == .cellular { CellRoute.shared.noteCellFailure() }
            guard let other = route.fallback(from: interface) else { throw error }
            return try await attempt(other)
        }
    }

    private func rewrite(_ text: String, base: URL, route: MediaRoute) -> String? {
        guard text.hasPrefix("#EXTM3U") else { return nil }
        let master = text.contains("#EXT-X-STREAM-INF:")
        let input = master ? HDFirstLoader.hdFirst(text, maxHeight: route.openingHeight) : text
        func mapped(_ raw: String, playlist: Bool) -> String? {
            guard let url = URL(string: raw, relativeTo: base)?.absoluteURL else { return nil }
            return local(url, route: route, playlist: playlist)?.absoluteString
        }
        var output: [String] = []
        for raw in input.components(separatedBy: "\n") {
            var line = raw.trimmingCharacters(in: .whitespacesAndNewlines)
            if !line.isEmpty && !line.hasPrefix("#") {
                guard let url = mapped(line, playlist: master) else { return nil }
                line = url
            } else if line.hasPrefix("#EXT-X-"),
                      let range = line.range(of: #"\bURI="[^"]+""#, options: .regularExpression) {
                let reference = String(line[range].dropFirst(5).dropLast())
                let child = ["#EXT-X-MEDIA:", "#EXT-X-I-FRAME-STREAM-INF:", "#EXT-X-RENDITION-REPORT:"]
                    .contains(where: { line.hasPrefix($0) })
                guard let url = mapped(reference, playlist: child) else { return nil }
                line.replaceSubrange(range, with: "URI=\"\(url)\"")
            }
            output.append(line)
        }
        return output.joined(separator: "\n")
    }

    private func send(_ c: NWConnection, status: Int, headers: [String: String], body: Data, head: Bool) {
        var h = "HTTP/1.1 \(status) \(HTTPURLResponse.localizedString(forStatusCode: status).capitalized)\r\n"
        for (k, v) in headers { h += "\(k): \(v)\r\n" }
        if !head { h += "Content-Length: \(body.count)\r\n" }
        h += "Connection: close\r\n\r\n"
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
        guard var c = URLComponents(url: url, resolvingAgainstBaseURL: false), let frag = c.percentEncodedFragment, !frag.isEmpty else { return (url, nil) }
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
    var onResult: ((String) -> Void)?
    private var needsAnchor = false

    func begin(_ hints: StreamHints?, start: Double) {
        finish(position: lastPos, duration: 0)
        guard let hints, hints.playback != nil || hints.watchtime != nil else { active = false; return }
        playbackURL = hints.playback; watchtimeURL = hints.watchtime; cell = hints.cell
        let alphabet = Array("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_")
        cpn = String((0..<16).map { _ in alphabet[Int.random(in: 0..<64)] })
        startedAt = Date(); segStart = start; lastPos = start; lastTick = Date(); lastSent = Date()
        sentPlayback = false; active = true; wasPlaying = false; needsAnchor = false
    }

    // First picture on screen.
    func started(position: Double, duration: Double) {
        guard active, !sentPlayback else { return }
        sentPlayback = true
        segStart = position; lastPos = position
        if let u = playbackURL { send(u, ["cmt": f(position), "len": f(duration)]) }
    }

    func discontinuity(position: Double, duration: Double) {
        guard active, sentPlayback, !needsAnchor else { return }
        watchtime(st: segStart, et: position, duration: duration, state: "paused")
        needsAnchor = true
        wasPlaying = false
    }

    // Twice a second from the player clock.
    func tick(position: Double, duration: Double, playing: Bool) {
        guard active, sentPlayback else { return }
        if needsAnchor {
            guard playing else { return }
            segStart = position
            lastPos = position
            lastTick = Date()
            needsAnchor = false
        }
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
        guard sentPlayback, !needsAnchor else { return }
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
        let done = onResult
        done?("reqReports")
        Task.detached {
            let status: Int?
            if viaCell {
                status = (try? await CellHTTP.fetch(req, timeout: 8, redirects: 0))?.status
            } else if let (_, response) = try? await URLSession.shared.data(for: req) {
                status = (response as? HTTPURLResponse)?.statusCode
            } else {
                status = nil
            }
            let accepted = status.map { (200..<300).contains($0) } ?? false
            await MainActor.run { done?(accepted ? "reportsAccepted" : "reportsFailed") }
        }
    }
}
