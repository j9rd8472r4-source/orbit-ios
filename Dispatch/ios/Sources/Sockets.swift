import Foundation

/// TCP/TLS pipe for the shared IMAP/SMTP code. CFStream (Foundation streams) because it can switch an open connection to
/// TLS (STARTTLS), which Network.framework can't. Each socket runs blocking I/O on its own serial queue.
final class SocketPool {
    static let shared = SocketPool()
    private var sockets: [Int: Conn] = [:]
    private var next = 1
    private let lock = NSLock()
    private static let allowedPorts: Set<Int> = [143, 993, 465, 587, 25, 2525]

    final class Conn {
        let input: InputStream
        let output: OutputStream
        let queue: DispatchQueue
        init(input: InputStream, output: OutputStream, id: Int) {
            self.input = input; self.output = output
            queue = DispatchQueue(label: "app.dispatch.socket.\(id)")
        }
        func secure() {
            input.setProperty(StreamSocketSecurityLevel.negotiatedSSL, forKey: .socketSecurityLevelKey)
            output.setProperty(StreamSocketSecurityLevel.negotiatedSSL, forKey: .socketSecurityLevelKey)
        }
        func waitOpen(_ timeout: TimeInterval) throws {
            let end = Date().addingTimeInterval(timeout)
            while Date() < end {
                if let e = input.streamError ?? output.streamError { throw e }
                if output.streamStatus == .open && input.streamStatus == .open { return }
                Thread.sleep(forTimeInterval: 0.01)
            }
            throw NSError(domain: "Dispatch", code: 1, userInfo: [NSLocalizedDescriptionKey: "Connection timed out"])
        }
    }

    func open(host: String, port: Int, tls: Bool, done: @escaping (Result<Int, Error>) -> Void) {
        guard Self.allowedPorts.contains(port), !host.isEmpty else { return done(.failure(NSError(domain: "Dispatch", code: 2, userInfo: [NSLocalizedDescriptionKey: "port not allowed"]))) }
        var i: InputStream?; var o: OutputStream?
        Stream.getStreamsToHost(withName: host, port: port, inputStream: &i, outputStream: &o)
        guard let input = i, let output = o else { return done(.failure(NSError(domain: "Dispatch", code: 3, userInfo: [NSLocalizedDescriptionKey: "Couldn't reach \(host)"]))) }
        lock.lock(); let id = next; next += 1; lock.unlock()
        let c = Conn(input: input, output: output, id: id)
        c.queue.async {
            if tls { c.secure() }
            input.open(); output.open()
            do {
                try c.waitOpen(20)
                self.lock.lock(); self.sockets[id] = c; self.lock.unlock()
                done(.success(id))
            } catch { input.close(); output.close(); done(.failure(error)) }
        }
    }

    private func conn(_ id: Int) -> Conn? { lock.lock(); defer { lock.unlock() }; return sockets[id] }

    func write(id: Int, base64: String, done: @escaping (Error?) -> Void) {
        guard let c = conn(id), let data = Data(base64Encoded: base64) else { return done(NSError(domain: "Dispatch", code: 4, userInfo: [NSLocalizedDescriptionKey: "socket closed"])) }
        c.queue.async {
            var sent = 0
            let bytes = [UInt8](data)
            while sent < bytes.count {
                let n = bytes[sent...].withUnsafeBufferPointer { c.output.write($0.baseAddress!, maxLength: $0.count) }
                if n <= 0 { return done(c.output.streamError ?? NSError(domain: "Dispatch", code: 5, userInfo: [NSLocalizedDescriptionKey: "write failed"])) }
                sent += n
            }
            done(nil)
        }
    }

    /// "" on timeout, nil on end of stream.
    func read(id: Int, timeoutMs: Int, done: @escaping (Result<String?, Error>) -> Void) {
        guard let c = conn(id) else { return done(.failure(NSError(domain: "Dispatch", code: 4, userInfo: [NSLocalizedDescriptionKey: "socket closed"]))) }
        c.queue.async {
            let end = Date().addingTimeInterval(Double(min(timeoutMs, 300_000)) / 1000)
            while !c.input.hasBytesAvailable {
                if let e = c.input.streamError { return done(.failure(e)) }
                if c.input.streamStatus == .atEnd || c.input.streamStatus == .closed { return done(.success(nil)) }
                if Date() >= end { return done(.success("")) }
                Thread.sleep(forTimeInterval: 0.005)
            }
            var buf = [UInt8](repeating: 0, count: 262_144)
            let n = c.input.read(&buf, maxLength: buf.count)
            if n < 0 { return done(.failure(c.input.streamError ?? NSError(domain: "Dispatch", code: 6, userInfo: [NSLocalizedDescriptionKey: "read failed"]))) }
            if n == 0 { return done(.success(nil)) }
            done(.success(Data(buf[0..<n]).base64EncodedString()))
        }
    }

    func startTLS(id: Int, done: @escaping (Error?) -> Void) {
        guard let c = conn(id) else { return done(NSError(domain: "Dispatch", code: 4, userInfo: [NSLocalizedDescriptionKey: "socket closed"])) }
        c.queue.async { c.secure(); done(nil) }   // the handshake runs on the next read/write
    }

    func close(id: Int) {
        lock.lock(); let c = sockets.removeValue(forKey: id); lock.unlock()
        c?.queue.async { c?.input.close(); c?.output.close() }
    }
}
