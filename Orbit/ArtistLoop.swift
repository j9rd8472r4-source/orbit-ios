#if !SIGNAL && !VIDEOS
import UIKit
import AVFoundation
import CoreImage
import Vision

// The looping picture on top of an artist page (Web/artist-term.js, Orbit 6.3). Made once per artist, on the phone, and kept.
// - photo: the artist's own photo with their outline (Vision's person segmentation).
// - clip: a few seconds of one shot from their music video (the free HD preview in Apple's iTunes Search), with an outline
//   for every frame, played forwards and then backwards so the loop has no seam.
// Both files hold the picture on top and the outline under it at half size, white where the artist is.
// The sound comes first: work happens only with the app in front, not while a song is loading, not in Low Power Mode or
// on a hot phone, one artist at a time, with rests in between. Leaving the app stops it. Clips download on Wi-Fi only.
final class ArtistLoop: @unchecked Sendable {
    static let shared = ArtistLoop()
    private enum Stop: Error { case nothing, later }   // nothing: this artist has no usable video (remembered); later: try again next time
    private let queue = DispatchQueue(label: "orbit.artist-loop", qos: .utility)
    private let lock = NSLock()
    private var wantedID = "", away = false
    private var last: Task<Data?, Never>?
    private let wifi: URLSession = {
        let c = URLSessionConfiguration.ephemeral
        c.allowsExpensiveNetworkAccess = false; c.allowsConstrainedNetworkAccess = false; c.timeoutIntervalForRequest = 20; c.timeoutIntervalForResource = 120
        return URLSession(configuration: c)
    }()
    // no colour conversions: what goes in comes out
    private let ci = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false])
    private let dir: URL = {
        var d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("artist-loops", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        var v = URLResourceValues(); v.isExcludedFromBackup = true; try? d.setResourceValues(v)
        return d
    }()

    private init() {
        let c = NotificationCenter.default
        c.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(true) }
        c.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(false) }
    }
    private func setAway(_ v: Bool) { lock.lock(); away = v; lock.unlock() }
    private func want(_ id: String) { lock.lock(); wantedID = id; lock.unlock() }
    private func stopped(_ id: String) -> Bool { lock.lock(); defer { lock.unlock() }; return away || wantedID != id }
    private var tired: Bool { let p = ProcessInfo.processInfo; return p.isLowPowerModeEnabled || p.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue }

    /// busy: a song is loading, or only just started.
    @MainActor func answer(kind: String, id: String, name: String, art: String, busy: @escaping @MainActor () -> Bool) async -> (Data, String)? {
        guard id.range(of: #"^[A-Za-z0-9_-]{4,64}$"#, options: .regularExpression) != nil else { return nil }
        let clip = kind == "clip", type = clip ? "video/mp4" : "image/jpeg"
        let file = dir.appendingPathComponent(id + (clip ? ".mp4" : ".jpg")), none = dir.appendingPathComponent(id + (clip ? ".noclip" : ".nophoto"))
        want(id)
        if let d = try? Data(contentsOf: file) { touch(file); return (d, type) }
        if let made = (try? FileManager.default.attributesOfItem(atPath: none.path))?[.modificationDate] as? Date, Date().timeIntervalSince(made) < 14 * 86400 { return nil }
        let before = last
        let job = Task { () -> Data? in
            _ = await before?.value
            guard await self.calm(id, busy) else { return nil }
            do {
                let d = clip ? try await self.makeClip(id, name) : try await self.makePhoto(id, art)
                try d.write(to: file, options: .atomic); self.trim(); return d
            } catch Stop.nothing { try? Data().write(to: none); return nil } catch { return nil }
        }
        last = job
        return await job.value.map { ($0, type) }
    }

    private func calm(_ id: String, _ busy: @MainActor () -> Bool) async -> Bool {
        for _ in 0..<90 {
            if stopped(id) || tired { return false }
            if await !busy() { return true }
            try? await Task.sleep(nanoseconds: 1_000_000_000)
        }
        return false
    }
    private func onQueue<T>(_ work: @escaping () throws -> T) async throws -> T {
        try await withCheckedThrowingContinuation { c in queue.async { c.resume(with: Result { try autoreleasepool { try work() } }) } }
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
        let r = VNGeneratePersonSegmentationRequest(); r.qualityLevel = q; r.outputPixelFormat = kCVPixelFormatType_OneComponent8; return r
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

    // MARK: photo

    private func makePhoto(_ id: String, _ art: String) async throws -> Data {
        guard art.hasPrefix("https://"), let url = URL(string: art) else { throw Stop.nothing }
        guard let (d, _) = try? await URLSession.shared.data(from: url) else { throw Stop.later }
        return try await onQueue {
            guard let ui = UIImage(data: d), let cg = ui.cgImage else { throw Stop.nothing }
            let k = min(1, 1280 / CGFloat(cg.width)), w = (CGFloat(cg.width) * k / 2).rounded(.down) * 2, h = (CGFloat(cg.height) * k / 2).rounded(.down) * 2
            guard w >= 200, h >= 200 else { throw Stop.nothing }
            let r = self.outliner(.accurate)
            do { try VNImageRequestHandler(cgImage: cg).perform([r]) } catch { throw Stop.later }
            guard let mask = r.results?.first?.pixelBuffer else { throw Stop.nothing }
            let s = self.share(mask); guard s > 0.06, s < 0.92 else { throw Stop.nothing }
            let pic = CIImage(cgImage: cg, options: [.colorSpace: NSNull()]).transformed(by: CGAffineTransform(scaleX: w / CGFloat(cg.width), y: h / CGFloat(cg.height)))
            let out = self.sheet(pic, mask, CGSize(width: w, height: h))
            guard let made = self.ci.createCGImage(out, from: out.extent, format: .RGBA8, colorSpace: CGColorSpace(name: CGColorSpace.sRGB)),
                  let jpg = UIImage(cgImage: made).jpegData(compressionQuality: 0.88) else { throw Stop.later }
            return jpg
        }
    }

    // MARK: clip

    private struct Hit: Decodable { let artistName: String?; let trackName: String?; let previewUrl: String? }
    private struct Hits: Decodable { let results: [Hit] }
    private static let picW = 1280, picH = 960

    private func plain(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    }
    /// Their music videos with an HD preview, at most three. Lyric videos and the like have no artist in them.
    private func previews(_ name: String) async throws -> [URL] {
        var c = URLComponents(string: "https://itunes.apple.com/search")!
        c.queryItems = [.init(name: "term", value: name), .init(name: "entity", value: "musicVideo"), .init(name: "attribute", value: "artistTerm"), .init(name: "country", value: "AU"), .init(name: "limit", value: "40")]
        guard let u = c.url, let (d, res) = try? await wifi.data(from: u), (res as? HTTPURLResponse)?.statusCode == 200, let hits = try? JSONDecoder().decode(Hits.self, from: d) else { throw Stop.later }
        let me = plain(name)
        var out = [URL]()
        for h in hits.results {
            guard let a = h.artistName, plain(a) == me, let p = h.previewUrl, p.hasPrefix("https://"), let url = URL(string: p) else { continue }
            let title = (h.trackName ?? "").lowercased()
            if ["lyric", "visuali", "audio", "karaoke", "animated"].contains(where: { title.contains($0) }) { continue }
            guard let w = p.range(of: #"\d{3,4}w"#, options: .regularExpression), (Int(p[w].dropLast()) ?? 0) >= 1280, !out.contains(url) else { continue }
            out.append(url); if out.count == 3 { break }
        }
        return out
    }

    private func makeClip(_ id: String, _ name: String) async throws -> Data {
        let list = try await previews(name)
        for url in list {
            if stopped(id) || tired { throw Stop.later }
            guard let (tmp, res) = try? await wifi.download(from: url), (res as? HTTPURLResponse)?.statusCode == 200 else { throw Stop.later }
            let src = scratch(), mid = scratch(), end = scratch()
            defer { for f in [src, mid, end] { try? FileManager.default.removeItem(at: f) } }
            do { try FileManager.default.moveItem(at: tmp, to: src) } catch { throw Stop.later }
            do {
                return try await onQueue {
                    let asset = AVURLAsset(url: src)
                    let shot = try self.findShot(asset, id)
                    let (count, fps) = try self.cutOut(asset, shot, id, to: mid)
                    try self.thereAndBack(mid, count, fps, id, to: end)
                    return try Data(contentsOf: end)
                }
            } catch Stop.nothing { continue }   // no good shot in this one: the next video
        }
        throw Stop.nothing
    }
    private func scratch() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("artist-\(UUID().uuidString).mp4") }

    private struct Shot { let start: Double; let length: Double; let crop: CGRect }   // crop: pixels from the top left, 4:3

    /// The best stretch without a cut that has the artist's face in it.
    private func findShot(_ asset: AVAsset, _ id: String) throws -> Shot {
        guard let track = asset.tracks(withMediaType: .video).first else { throw Stop.nothing }
        let size = track.naturalSize, total = min(asset.duration.seconds, 40); guard size.width >= 1280, total > 3 else { throw Stop.nothing }
        let gen = AVAssetImageGenerator(asset: asset); gen.maximumSize = CGSize(width: 640, height: 640)
        let near = CMTime(value: 1, timescale: 60); gen.requestedTimeToleranceBefore = near; gen.requestedTimeToleranceAfter = near
        let step = 0.2, gw = 32, gh = 36
        struct Look { let t: Double; let small: [UInt8]; let face: CGRect? }
        var looks = [Look](), brightest = [UInt8](repeating: 0, count: gw * gh), t = 0.1
        while t < total - 0.1 {
            if stopped(id) { throw Stop.later }
            autoreleasepool {
                guard let cg = try? gen.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
                var px = [UInt8](repeating: 0, count: gw * gh)
                px.withUnsafeMutableBytes { b in
                    let c = CGContext(data: b.baseAddress, width: gw, height: gh, bitsPerComponent: 8, bytesPerRow: gw, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)
                    c?.interpolationQuality = .medium; c?.draw(cg, in: CGRect(x: 0, y: 0, width: gw, height: gh))
                }
                for i in 0..<px.count { brightest[i] = max(brightest[i], px[i]) }
                let r = VNDetectFaceRectanglesRequest(); try? VNImageRequestHandler(cgImage: cg).perform([r])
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
            var j = i; while j + 1 < looks.count, change(looks[j], looks[j + 1]) < 0.09 { j += 1 }
            let run = Array(looks[i...j]); i = j + 1
            let most = min(run.count, Int(3.4 / step) + 1), least = Int(1.7 / step) + 1
            guard run.count >= least else { continue }
            for a in stride(from: 0, through: run.count - most, by: 2) {
                let part = run[a..<(a + most)], faces = part.compactMap(\.face)
                guard Double(faces.count) >= Double(part.count) * 0.8 else { continue }
                let n = CGFloat(faces.count)
                let fh = faces.map(\.height).reduce(0, +) / n * size.height, fx = faces.map(\.midX).reduce(0, +) / n * size.width, fy = faces.map(\.midY).reduce(0, +) / n * size.height
                let roam = Double((faces.map(\.midX).max() ?? 0) - (faces.map(\.midX).min() ?? 0)), tall = Double(fh / area.height)
                guard tall > 0.13, tall < 0.8 else { continue }
                // the face about a third of the picture's height, never enlarged past 1.5 times
                let h = min(area.height, area.width * 0.75, max(fh / 0.36, CGFloat(Self.picH) / 1.5)), w = h * 4 / 3
                guard h >= CGFloat(Self.picH) / 1.6 else { continue }
                let x = min(max(area.minX, fx - w / 2), area.maxX - w), y = min(max(area.minY, fy - h * 0.42), area.maxY - h)
                let middle = 1 - min(1, abs(Double(fx - (x + w / 2)) / Double(w)) * 2.5)
                let score = min(tall, 0.4) * 2 + middle - roam * 2 + Double(faces.count) / Double(part.count) + min(3.4, Double(part.count) * step) * 0.1
                if best == nil || score > best!.score { best = (score, Shot(start: part.first!.t, length: part.last!.t - part.first!.t, crop: CGRect(x: x, y: y, width: w, height: h))) }
            }
        }
        guard let found = best else { throw Stop.nothing }
        return found.shot
    }

    /// The shot cropped, with an outline per frame, written forwards. Every frame is a key frame, so it can be read backwards.
    private func cutOut(_ asset: AVAsset, _ shot: Shot, _ id: String, to file: URL) throws -> (Int, Int32) {
        guard let track = asset.tracks(withMediaType: .video).first else { throw Stop.nothing }
        let rate = Double(track.nominalFrameRate), skip = rate > 40 ? 2 : 1, fps = Int32(max(12, (rate / Double(skip)).rounded()))
        let reader = try AVAssetReader(asset: asset)
        reader.timeRange = CMTimeRange(start: CMTime(seconds: shot.start, preferredTimescale: 600), duration: CMTime(seconds: shot.length, preferredTimescale: 600))
        let out = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA]); out.alwaysCopiesSampleData = false
        guard reader.canAdd(out) else { throw Stop.later }
        reader.add(out); guard reader.startReading() else { throw Stop.later }
        defer { reader.cancelReading() }
        let pen = try Pen(file, fps: fps, bits: 24_000_000, keys: 1); defer { pen.drop() }
        let size = CGSize(width: Self.picW, height: Self.picH), ask = outliner(.balanced), series = VNSequenceRequestHandler()
        var n = 0, seen = 0, whole = 0.0
        while let s = out.copyNextSampleBuffer() {
            if stopped(id) || tired { throw Stop.later }
            seen += 1; if skip == 2, seen % 2 == 0 { continue }
            try autoreleasepool {
                guard let px = CMSampleBufferGetImageBuffer(s) else { return }
                let full = CIImage(cvPixelBuffer: px, options: [.colorSpace: NSNull()]), c = shot.crop
                let low = full.extent.height - c.maxY, k = size.width / c.width
                let pic = full.cropped(to: CGRect(x: c.minX, y: low, width: c.width, height: c.height))
                    .transformed(by: CGAffineTransform(translationX: -c.minX, y: -low)).transformed(by: CGAffineTransform(scaleX: k, y: k)).cropped(to: CGRect(origin: .zero, size: size))
                do { try series.perform([ask], on: pic) } catch { throw Stop.later }
                guard let mask = ask.results?.first?.pixelBuffer else { throw Stop.nothing }
                whole += self.share(mask)
                guard let page = pen.page() else { throw Stop.later }
                self.ci.render(self.sheet(pic, mask, size), to: page, bounds: CGRect(x: 0, y: 0, width: size.width, height: size.height * 1.5), colorSpace: nil)
                try pen.add(page)
            }
            n += 1; Thread.sleep(forTimeInterval: 0.012)   // a rest between frames, so nothing else on the phone waits
        }
        guard reader.status == .completed || reader.status == .reading else { throw Stop.later }
        let mean = whole / Double(max(1, n)); guard n >= 20, mean > 0.06, mean < 0.9 else { throw Stop.nothing }
        try pen.close(); return (n, fps)
    }

    /// Forwards, then backwards without repeating either end, so the loop turns around without a jump.
    private func thereAndBack(_ file: URL, _ count: Int, _ fps: Int32, _ id: String, to end: URL) throws {
        let asset = AVURLAsset(url: file); guard let track = asset.tracks(withMediaType: .video).first else { throw Stop.later }
        let pen = try Pen(end, fps: fps, bits: 5_000_000, keys: Int(fps)); defer { pen.drop() }
        let read = { (from: Int, n: Int) throws -> [CVPixelBuffer] in
            let r = try AVAssetReader(asset: asset); r.timeRange = CMTimeRange(start: CMTime(value: CMTimeValue(from), timescale: fps), duration: CMTime(value: CMTimeValue(n), timescale: fps))
            let o = AVAssetReaderTrackOutput(track: track, outputSettings: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange])
            guard r.canAdd(o) else { throw Stop.later }
            r.add(o); guard r.startReading() else { throw Stop.later }
            defer { r.cancelReading() }
            var l = [CVPixelBuffer]()
            while let s = o.copyNextSampleBuffer() {
                let at = Int((CMSampleBufferGetPresentationTimeStamp(s).seconds * Double(fps)).rounded())
                if at >= from, at < from + n, let b = CMSampleBufferGetImageBuffer(s) { l.append(b) }
            }
            return l
        }
        let piece = 10   // about 28 MB of pictures at a time
        for a in stride(from: 0, to: count, by: piece) {
            if stopped(id) { throw Stop.later }
            try autoreleasepool { for b in try read(a, min(piece, count - a)) { try pen.add(b) } }; Thread.sleep(forTimeInterval: 0.03)
        }
        var top = count - 1   // the last picture is already there, and so is the first
        while top > 1 {
            if stopped(id) { throw Stop.later }
            let a = max(1, top - piece)
            try autoreleasepool { for b in try read(a, top - a).reversed() { try pen.add(b) } }; top = a; Thread.sleep(forTimeInterval: 0.03)
        }
        try pen.close()
    }

    /// Writes pictures of 1280 x 1440 to an H.264 file without sound.
    private final class Pen {
        private let writer: AVAssetWriter, input: AVAssetWriterInput, pad: AVAssetWriterInputPixelBufferAdaptor, fps: Int32
        private var n: Int64 = 0
        init(_ file: URL, fps: Int32, bits: Int, keys: Int) throws {
            self.fps = fps; let w = ArtistLoop.picW, h = ArtistLoop.picH * 3 / 2
            writer = try AVAssetWriter(outputURL: file, fileType: .mp4); writer.shouldOptimizeForNetworkUse = true
            input = AVAssetWriterInput(mediaType: .video, outputSettings: [
                AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: w, AVVideoHeightKey: h,
                AVVideoColorPropertiesKey: [AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2, AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2, AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2],
                AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: bits, AVVideoMaxKeyFrameIntervalKey: keys, AVVideoAllowFrameReorderingKey: false, AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel] as [String: Any],
            ])
            input.expectsMediaDataInRealTime = false
            pad = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
                kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: w, kCVPixelBufferHeightKey as String: h, kCVPixelBufferIOSurfacePropertiesKey as String: [String: Any](),
            ])
            guard writer.canAdd(input) else { throw Stop.later }
            writer.add(input); guard writer.startWriting() else { throw Stop.later }
            writer.startSession(atSourceTime: .zero)
        }
        func page() -> CVPixelBuffer? {
            guard let pool = pad.pixelBufferPool else { return nil }
            var b: CVPixelBuffer?; CVPixelBufferPoolCreatePixelBuffer(nil, pool, &b); return b
        }
        func add(_ b: CVPixelBuffer) throws {
            var waits = 0
            while !input.isReadyForMoreMediaData { guard writer.status == .writing, waits < 2000 else { throw Stop.later }; waits += 1; Thread.sleep(forTimeInterval: 0.004) }
            guard pad.append(b, withPresentationTime: CMTime(value: n, timescale: fps)) else { throw Stop.later }
            n += 1
        }
        func close() throws {
            input.markAsFinished(); writer.endSession(atSourceTime: CMTime(value: n, timescale: fps))
            let done = DispatchSemaphore(value: 0); writer.finishWriting { done.signal() }
            guard done.wait(timeout: .now() + 20) == .success, writer.status == .completed else { throw Stop.later }
        }
        func drop() { if writer.status == .writing { writer.cancelWriting() } }
    }
}
#endif
