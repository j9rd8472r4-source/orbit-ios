#if !SIGNAL && !VIDEOS
import UIKit
import AVFoundation
import CoreImage
import Vision
import ImageIO

// The looping picture on top of an artist page (Web/artist-term.js). Made once per artist, on the phone, and kept.
// - photo: the artist's own photo, framed round their face, with their outline (Vision's person segmentation).
// - clip: a few seconds of one shot from their music video (the free HD preview in Apple's iTunes Search), with an outline
//   for every picture. The page plays it forwards and then backwards, so the loop has no seam.
// Both are one file, a pack: "ORBL", pictures (Int32), pictures a second (Float32), then where the face is (x, y, width, height,
// 0 to 1 from the top left) and how much of the top edge the artist covers (Float32 each), the size of each picture (Int32), and the
// pictures as JPEG: the picture on top and the outline under it at half size, white where the artist is. Pictures instead of a video
// file, because iOS doesn't start videos by itself in Low Power Mode.
// The sound comes first: work happens only with the app in front, not while a song is loading, not on a hot phone, and with rests
// in between. Leaving the app stops it; it starts again when you come back. Videos download on Wi-Fi only.
final class ArtistLoop: @unchecked Sendable {
    static let shared = ArtistLoop()
    private enum Stop: Error { case nothing, later }   // nothing: this artist has no usable video (remembered); later: try again next time
    private let queue = DispatchQueue(label: "orbit.artist-loop", qos: .utility)
    private let photos = DispatchQueue(label: "orbit.artist-photo", qos: .userInitiated)
    private let lock = NSLock()
    private var away = false
    @MainActor private var jobs = [String: Task<Data?, Never>]()
    @MainActor private var waiting = [(id: String, go: CheckedContinuation<Void, Never>)](), making = false
    private let wifi: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.allowsExpensiveNetworkAccess = false; c.allowsConstrainedNetworkAccess = false; c.timeoutIntervalForRequest = 20; c.timeoutIntervalForResource = 120
        return URLSession(configuration: c)
    }()
    // no colour conversions: what goes in comes out
    private let ci = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false])
    private let dir: URL = {
        var d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("artist-loops-2", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: d.deletingLastPathComponent().appendingPathComponent("artist-loops", isDirectory: true))   // 6.3's own files, in another format
        var v = URLResourceValues(); v.isExcludedFromBackup = true; try? d.setResourceValues(v)
        return d
    }()

    private init() {
        let c = NotificationCenter.default
        c.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(true) }
        c.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(false) }
    }
    private func setAway(_ v: Bool) { lock.lock(); away = v; lock.unlock() }
    private var stopped: Bool { lock.lock(); defer { lock.unlock() }; return away }
    private var tired: Bool { ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue }

    /// kind: photo, clip, or kept (the clip if it is already there). busy: a song is loading, or only just started.
    @MainActor func answer(kind: String, id: String, name: String, art: String, busy: @escaping @MainActor () -> Bool) async -> Data? {
        guard id.range(of: #"^[A-Za-z0-9_-]{4,64}$"#, options: .regularExpression) != nil else { return nil }
        let clip = kind != "photo", key = id + (clip ? ".clip" : ".photo")
        let file = dir.appendingPathComponent(key), none = dir.appendingPathComponent(key + ".none")
        if let d = try? Data(contentsOf: file) { touch(file); return d }
        if kind == "kept" { return nil }
        if let made = (try? FileManager.default.attributesOfItem(atPath: none.path))?[.modificationDate] as? Date, Date().timeIntervalSince(made) < 14 * 86400 { return nil }
        if let job = jobs[key] { return await job.value }
        let job = Task { () -> Data? in
            if clip { await self.turn(id) }
            defer { if clip { Task { @MainActor in self.next() } } }
            for _ in 0..<3 {
                guard await self.calm(busy) else { return nil }
                do {
                    let d = clip ? try await self.makeClip(name) : try await self.makePhoto(art)
                    try d.write(to: file, options: .atomic); self.trim(); return d
                } catch Stop.nothing { try? Data().write(to: none); return nil } catch { if !self.stopped { return nil } }   // you left the app: again when you're back
            }
            return nil
        }
        jobs[key] = job; let d = await job.value; jobs[key] = nil; return d
    }
    // one clip at a time, the artist asked for last goes first
    @MainActor private func turn(_ id: String) async {
        if !making { making = true; return }
        await withCheckedContinuation { waiting.append((id, $0)) }
    }
    @MainActor private func next() { if let n = waiting.popLast() { n.go.resume() } else { making = false } }

    private func calm(_ busy: @MainActor () -> Bool) async -> Bool {
        for _ in 0..<600 {
            if !stopped, !tired, await !busy() { return true }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        return false
    }
    private func onQueue<T>(_ q: DispatchQueue? = nil, _ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { c in (q ?? queue).async { c.resume(with: Result { try autoreleasepool { try work() } }) } }
    }
    private func touch(_ f: URL) { try? FileManager.default.setAttributes([.modificationDate: Date()], ofItemAtPath: f.path) }
    // at most 150 MB: the artists not opened for the longest go first
    private func trim() {
        let keys: Set<URLResourceKey> = [.contentModificationDateKey, .fileSizeKey]
        let all = ((try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: Array(keys))) ?? []).compactMap { u -> (URL, Date, Int)? in
            guard let v = try? u.resourceValues(forKeys: keys) else { return nil }
            return (u, v.contentModificationDate ?? .distantPast, v.fileSize ?? 0)
        }
        var total = all.reduce(0) { $0 + $1.2 }
        for f in all.sorted(by: { $0.1 < $1.1 }) where total > 150_000_000 { try? FileManager.default.removeItem(at: f.0); total -= f.2 }
    }

    // MARK: the outline

    private func outliner(_ q: VNGeneratePersonSegmentationRequest.QualityLevel) -> VNGeneratePersonSegmentationRequest {
        let r = VNGeneratePersonSegmentationRequest(); r.qualityLevel = q; r.outputPixelFormat = kCVPixelFormatType_OneComponent8; Self.plainCPU(r); return r
    }
    /// The picture on top, its outline at half size bottom left.
    private func sheet(_ picture: CIImage, _ mask: CVPixelBuffer, _ size: CGSize) -> CIImage {
        let m = CIImage(cvPixelBuffer: mask, options: [.colorSpace: NSNull()]), one = CIVector(x: 1, y: 0, z: 0, w: 0)
        let white = m.applyingFilter("CIColorMatrix", parameters: ["inputRVector": one, "inputGVector": one, "inputBVector": one])
            .transformed(by: CGAffineTransform(scaleX: size.width / 2 / m.extent.width, y: size.height / 2 / m.extent.height))
        let all = CGRect(x: 0, y: 0, width: size.width, height: size.height * 1.5)
        return picture.transformed(by: CGAffineTransform(translationX: 0, y: size.height / 2)).composited(over: white).composited(over: CIImage(color: .black).cropped(to: all)).cropped(to: all)
    }
    /// How much of the picture is the artist, 0 to 1.
    private func share(_ b: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(b, .readOnly); defer { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
        guard let p = CVPixelBufferGetBaseAddress(b)?.assumingMemoryBound(to: UInt8.self) else { return 0 }
        let w = CVPixelBufferGetWidth(b), h = CVPixelBufferGetHeight(b), row = CVPixelBufferGetBytesPerRow(b)
        var on = 0, n = 0
        for y in stride(from: 0, to: h, by: 8) { for x in stride(from: 0, to: w, by: 8) { n += 1; if p[y * row + x] > 128 { on += 1 } } }
        return Double(on) / Double(max(1, n))
    }

    /// How much of the picture's top edge is the artist: a head that the picture itself cuts off.
    private func topEdge(_ b: CVPixelBuffer) -> Double {
        CVPixelBufferLockBaseAddress(b, .readOnly); defer { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
        guard let p = CVPixelBufferGetBaseAddress(b)?.assumingMemoryBound(to: UInt8.self) else { return 0 }
        let w = CVPixelBufferGetWidth(b), y = min(3, CVPixelBufferGetHeight(b) - 1), row = CVPixelBufferGetBytesPerRow(b); var on = 0
        for x in 0..<w where p[y * row + x] > 128 { on += 1 }
        return Double(on) / Double(max(1, w))
    }
    private func pack(_ pages: [Data], fps: Double, face: CGRect, top: Double) -> Data {
        var d = Data("ORBL".utf8)
        func put<T>(_ v: T) { withUnsafeBytes(of: v) { d.append(contentsOf: $0) } }
        put(Int32(pages.count)); put(Float32(fps)); for v in [face.minX, face.minY, face.width, face.height, CGFloat(top)] { put(Float32(v)) }
        for p in pages { put(Int32(p.count)) }
        for p in pages { d.append(p) }
        return d
    }
    private func jpeg(_ i: CIImage, _ q: Double) -> Data? {
        ci.jpegRepresentation(of: i, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)!, options: [CIImageRepresentationOption(rawValue: kCGImageDestinationLossyCompressionQuality as String): q])
    }
    /// 4:3 with the face about a third of the height and a little above the middle, inside `area` (pixels from the top left).
    private func frame(_ face: CGRect?, in area: CGRect, least: CGFloat) -> CGRect {
        let most = min(area.height, area.width * 0.75)
        guard let f = face else { return CGRect(x: area.midX - most * 2 / 3, y: area.minY, width: most * 4 / 3, height: most) }
        let h = min(most, max(f.height / 0.36, least)), w = h * 4 / 3
        let x: CGFloat = min(max(area.minX, f.midX - w / 2), area.maxX - w)
        let y: CGFloat = min(max(area.minY, f.midY - h * 0.42), area.maxY - h)
        return CGRect(x: x, y: y, width: w, height: h)
    }
    private func part(_ f: CGRect?, of c: CGRect) -> CGRect {
        guard let f, c.width > 0 else { return CGRect(x: 0.4, y: 0.24, width: 0.2, height: 0.36) }
        let x: CGFloat = (f.minX - c.minX) / c.width, y: CGFloat = (f.minY - c.minY) / c.height
        return CGRect(x: x, y: y, width: f.width / c.width, height: f.height / c.height)
    }
    private func crop(_ i: CIImage, _ c: CGRect) -> CIImage {   // c from the top left, onto picW x picH
        let low = i.extent.height - c.maxY, k = CGFloat(Self.picW) / c.width
        return i.clampedToExtent().cropped(to: CGRect(x: c.minX, y: low, width: c.width, height: c.height).insetBy(dx: -1, dy: -1)).transformed(by: CGAffineTransform(translationX: -c.minX, y: -low))
            .transformed(by: CGAffineTransform(scaleX: k, y: k)).cropped(to: CGRect(x: 0, y: 0, width: Self.picW, height: Self.picH))
    }

    // MARK: photo

    func makePhoto(_ art: String) async throws -> Data {
        guard art.hasPrefix("https://"), let url = URL(string: art) else { throw Stop.nothing }
        guard let (d, _) = try? await URLSession.shared.data(from: url) else { throw Stop.later }
        return try await onQueue(photos) {
            guard let cg = UIImage(data: d)?.cgImage, cg.width >= 200, cg.height >= 200 else { throw Stop.nothing }
            let size = CGSize(width: cg.width, height: cg.height), find = VNDetectFaceRectanglesRequest(); Self.plainCPU(find)
            try? VNImageRequestHandler(cgImage: cg).perform([find])
            var face: CGRect?
            if let b = self.biggest(find.results) { face = CGRect(x: b.minX * size.width, y: b.minY * size.height, width: b.width * size.width, height: b.height * size.height) }
            let c = self.frame(face, in: CGRect(origin: .zero, size: size), least: CGFloat(Self.picH) / 1.6)
            let pic = self.crop(CIImage(cgImage: cg, options: [.colorSpace: NSNull()]), c), r = self.outliner(.accurate)
            do { try VNImageRequestHandler(ciImage: pic).perform([r]) } catch { throw Stop.later }
            guard let mask = r.results?.first?.pixelBuffer else { throw Stop.nothing }
            let s = self.share(mask); guard s > 0.06, s < 0.96 else { throw Stop.nothing }
            guard let jpg = self.jpeg(self.sheet(pic, mask, CGSize(width: Self.picW, height: Self.picH)), 0.86) else { throw Stop.later }
            return self.pack([jpg], fps: 0, face: self.part(face, of: c), top: self.topEdge(mask))
        }
    }
    /// The largest face, 0 to 1 from the top left.
    private func biggest(_ found: [VNFaceObservation]?) -> CGRect? {
        var best: CGRect?
        for f in found ?? [] where f.boundingBox.height > (best?.height ?? 0) { best = f.boundingBox }
        guard let b = best else { return nil }
        return CGRect(x: b.minX, y: 1 - b.maxY, width: b.width, height: b.height)
    }
    // the simulator has no neural engine
    private static func plainCPU(_ r: VNRequest) {
        #if targetEnvironment(simulator)
        r.usesCPUOnly = true
        #endif
    }

    // MARK: clip

    private struct Hit: Decodable { let artistName: String?; let artistId: Int?; let trackName: String?; let previewUrl: String? }
    private struct Hits: Decodable { let results: [Hit] }
    private static let picW = 960, picH = 720

    private func plain(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    }
    private func ask(_ path: String, _ q: [String: String]) async throws -> [Hit] {
        var c = URLComponents(string: "https://itunes.apple.com/" + path)!
        c.queryItems = (q.merging(["country": "AU"]) { a, _ in a }).map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let u = c.url, let (d, res) = try? await wifi.data(from: u), (res as? HTTPURLResponse)?.statusCode == 200, let hits = try? JSONDecoder().decode(Hits.self, from: d) else { throw Stop.later }
        return hits.results
    }
    /// Their music videos with an HD preview, at most four: the artist first, then the artist's own list (a search for videos by
    /// name misses most). Only videos they are named first on. Lyric videos and the like have no artist in them.
    private func previews(_ given: String) async throws -> [URL] {
        let name = plain(given) == "ye" ? "Kanye West" : given, me = plain(name)   // Apple keeps his videos under the old name
        guard let who = try await ask("search", ["term": name, "entity": "musicArtist", "limit": "10"]).first(where: { plain($0.artistName ?? "") == me })?.artistId else { return [] }
        var out = [URL](), titles = Set<String>()
        for h in try await ask("lookup", ["id": String(who), "entity": "musicVideo", "limit": "100"]) {
            guard let a = h.artistName, h.artistId == who || plain(a).hasPrefix(me), let p = h.previewUrl, p.hasPrefix("https://"), let url = URL(string: p) else { continue }
            let title = (h.trackName ?? "").lowercased()
            if ["lyric", "visuali", "audio", "karaoke", "animated", "behind the"].contains(where: { title.contains($0) }) { continue }
            guard let w = p.range(of: #"\d{3,4}w"#, options: .regularExpression), (Int(p[w].dropLast()) ?? 0) >= 1280, titles.insert(plain(title)).inserted else { continue }
            out.append(url); if out.count == 4 { break }
        }
        return out
    }

    func makeClip(_ name: String) async throws -> Data {
        for url in try await previews(name) {
            if stopped || tired { throw Stop.later }
            guard let (tmp, res) = try? await wifi.download(from: url), (res as? HTTPURLResponse)?.statusCode == 200 else { throw Stop.later }
            let src = scratch(); defer { try? FileManager.default.removeItem(at: src) }
            do { try FileManager.default.moveItem(at: tmp, to: src) } catch { throw Stop.later }
            do {
                return try await onQueue { let asset = AVURLAsset(url: src); return try self.cutOut(asset, try self.findShot(asset)) }
            } catch Stop.nothing { continue }   // no good shot in this one: the next video
        }
        throw Stop.nothing
    }
    private func scratch() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("artist-\(UUID().uuidString).mp4") }

    private struct Shot { let start: Double; let length: Double; let crop: CGRect; let face: CGRect }   // pixels from the top left; crop is 4:3

    /// The best stretch without a cut that has the artist's face in it.
    private func findShot(_ asset: AVAsset) throws -> Shot {
        guard let track = asset.tracks(withMediaType: .video).first else { throw Stop.nothing }
        let size = track.naturalSize, total = min(asset.duration.seconds, 40); guard size.width >= 1280, total > 3 else { throw Stop.nothing }
        let gen = AVAssetImageGenerator(asset: asset); gen.maximumSize = CGSize(width: 640, height: 640)
        let near = CMTime(value: 1, timescale: 60); gen.requestedTimeToleranceBefore = near; gen.requestedTimeToleranceAfter = near
        let step = 0.2, gw = 32, gh = 36
        struct Look { let t: Double; let small: [UInt8]; let face: CGRect? }
        var looks = [Look](), brightest = [UInt8](repeating: 0, count: gw * gh), t = 0.1
        while t < total - 0.1 {
            if stopped { throw Stop.later }
            autoreleasepool {
                guard let cg = try? gen.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
                var px = [UInt8](repeating: 0, count: gw * gh)
                px.withUnsafeMutableBytes { b in
                    let c = CGContext(data: b.baseAddress, width: gw, height: gh, bitsPerComponent: 8, bytesPerRow: gw, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
                    c?.interpolationQuality = .medium; c?.draw(cg, in: CGRect(x: 0, y: 0, width: gw, height: gh))
                }
                for i in 0..<px.count { brightest[i] = max(brightest[i], px[i]) }
                let r = VNDetectFaceRectanglesRequest(); Self.plainCPU(r); try? VNImageRequestHandler(cgImage: cg).perform([r])
                let faces = (r.results ?? []).map(\.boundingBox)   // 0 to 1, from the bottom left
                let big = faces.max { $0.height < $1.height }
                // two people about as large: not clearly the artist
                let crowd = faces.filter { $0.height > (big?.height ?? 1) * 0.6 }.count > 1
                looks.append(Look(t: t, small: px, face: crowd ? nil : big.map { CGRect(x: $0.minX, y: 1 - $0.maxY, width: $0.width, height: $0.height) }))
            }
            t += step; Thread.sleep(forTimeInterval: 0.004)
        }
        guard looks.count > 10 else { throw Stop.nothing }
        // black bars: rows and columns that are dark in every picture
        let lit = { (i: Int) in brightest[i] > 26 }
        var top = 0, bottom = gh, left = 0, right = gw
        while top < gh / 3, !(0..<gw).contains(where: { lit(top * gw + $0) }) { top += 1 }
        while bottom > gh * 2 / 3, !(0..<gw).contains(where: { lit((bottom - 1) * gw + $0) }) { bottom -= 1 }
        while left < gw / 3, !(0..<gh).contains(where: { lit($0 * gw + left) }) { left += 1 }
        while right > gw * 2 / 3, !(0..<gh).contains(where: { lit($0 * gw + right - 1) }) { right -= 1 }
        // one more line inside each bar found, because a bar can end between two of these coarse lines
        let x0 = CGFloat(left > 0 ? left + 1 : 0) / CGFloat(gw), x1 = CGFloat(right < gw ? right - 1 : gw) / CGFloat(gw)
        let y0 = CGFloat(top > 0 ? top + 1 : 0) / CGFloat(gh), y1 = CGFloat(bottom < gh ? bottom - 1 : gh) / CGFloat(gh)
        let area = CGRect(x: x0 * size.width, y: y0 * size.height, width: (x1 - x0) * size.width, height: (y1 - y0) * size.height)

        let change = { (a: Look, b: Look) -> Double in
            var s = 0; for i in 0..<a.small.count { s += abs(Int(a.small[i]) - Int(b.small[i])) }
            return Double(s) / Double(a.small.count) / 255
        }
        var best: (score: Double, shot: Shot)?
        var i = 0
        while i < looks.count {
            var j = i; while j + 1 < looks.count, change(looks[j], looks[j + 1]) < 0.13 { j += 1 }
            let run = Array(looks[i...j]); i = j + 1
            let most = min(run.count, Int(3.4 / step) + 1), least = Int(1.3 / step) + 1
            guard run.count >= least else { continue }
            for a in stride(from: 0, through: run.count - most, by: 2) {
                let part = run[a..<(a + most)], faces = part.compactMap(\.face)
                guard Double(faces.count) >= Double(part.count) * 0.55 else { continue }
                let n = CGFloat(faces.count)
                let fh = faces.map(\.height).reduce(0, +) / n * size.height, fw = faces.map(\.width).reduce(0, +) / n * size.width, fx = faces.map(\.midX).reduce(0, +) / n * size.width, fy = faces.map(\.midY).reduce(0, +) / n * size.height
                let roam = Double((faces.map(\.midX).max() ?? 0) - (faces.map(\.midX).min() ?? 0)), tall = Double(fh / area.height)
                guard tall > 0.1, tall < 0.85 else { continue }
                let there = CGRect(x: fx - fw / 2, y: fy - fh / 2, width: fw, height: fh)
                // the face about a third of the picture's height, never enlarged past 1.5 times
                let c = self.frame(there, in: area, least: CGFloat(Self.picH) / 1.5), x = c.minX, w = c.width
                guard c.height >= CGFloat(Self.picH) / 1.6 else { continue }
                let middle = 1 - min(1, abs(Double(fx - (x + w / 2)) / Double(w)) * 2.5)
                let score = min(tall, 0.4) * 2 + middle - roam * 2 + Double(faces.count) / Double(part.count) + min(3.4, Double(part.count) * step) * 0.1
                if best == nil || score > best!.score { best = (score, Shot(start: part.first!.t, length: part.last!.t - part.first!.t, crop: c, face: there)) }
            }
        }
        guard let found = best else { throw Stop.nothing }
        return found.shot
    }

    /// The shot cropped, with an outline per picture, at most 25 a second.
    private func cutOut(_ asset: AVAsset, _ shot: Shot) throws -> Data {
        guard let track = asset.tracks(withMediaType: .video).first else { throw Stop.nothing }
        let rate = Double(track.nominalFrameRate), skip = rate > 26 ? 2 : 1
        let reader = try AVAssetReader(asset: asset)
        reader.timeRange = CMTimeRange(start: CMTime(seconds: shot.start, preferredTimescale: 600), duration: CMTime(seconds: shot.length, preferredTimescale: 600))
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]); out.alwaysCopiesSampleData = false
        guard reader.canAdd(out) else { throw Stop.later }
        reader.add(out); guard reader.startReading() else { throw Stop.later }
        defer { reader.cancelReading() }
        let size = CGSize(width: Self.picW, height: Self.picH), ask = outliner(.balanced), series = VNSequenceRequestHandler()
        var pages = [Data](), seen = 0, whole = 0.0, top = 0.0
        while let s = out.copyNextSampleBuffer() {
            if stopped || tired { throw Stop.later }
            seen += 1; if skip == 2, seen % 2 == 0 { continue }
            try autoreleasepool {
                guard let px = CMSampleBufferGetImageBuffer(s) else { return }
                let pic = self.crop(CIImage(cvPixelBuffer: px, options: [.colorSpace: NSNull()]), shot.crop)
                do { try series.perform([ask], on: pic) } catch { throw Stop.later }
                guard let mask = ask.results?.first?.pixelBuffer else { throw Stop.nothing }
                whole += self.share(mask); top += self.topEdge(mask)
                guard let j = self.jpeg(self.sheet(pic, mask, size), 0.8) else { throw Stop.later }
                pages.append(j)
            }
            Thread.sleep(forTimeInterval: 0.012)   // a rest between pictures, so nothing else on the phone waits
        }
        let n = Double(max(1, pages.count)); guard pages.count >= 16, whole / n > 0.06, whole / n < 0.93 else { throw Stop.nothing }
        return pack(pages, fps: rate / Double(skip), face: part(shot.face, of: shot.crop), top: top / n)
    }
}
#endif
