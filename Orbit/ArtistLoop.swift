#if !SIGNAL && !VIDEOS
import UIKit
import AVFoundation
import CoreImage
import Vision
import ImageIO

// The looping picture on top of an artist page (Web/artist-term.js). Made once per artist, on the phone, and kept.
// - photo: the best picture of them that can be found (their own photo, stills of their music videos, their covers), framed round
//   the face, with their outline. Best is one person, upright, the whole head, sharp. Holding the picture asks for the next best.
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
    // for the photo somebody is looking at right now: an answer in seconds or none
    private let quick: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 5; c.timeoutIntervalForResource = 7
        return URLSession(configuration: c)
    }()
    // what was tried for each artist and why it stopped (Settings, Problem log)
    private var lines = [String]()
    private func note(_ s: String) {
        Diary.note("artist", s)
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"; lock.lock(); lines.append(f.string(from: Date()) + " " + s); if lines.count > 80 { lines.removeFirst(lines.count - 80) }; lock.unlock()
    }
    var log: [String] { lock.lock(); defer { lock.unlock() }; return lines }
    // no colour conversions: what goes in comes out
    private let ci = CIContext(options: [.workingColorSpace: NSNull(), .outputColorSpace: NSNull(), .cacheIntermediates: false])
    private let dir: URL = {
        var d = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("artist-loops-2", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: d.deletingLastPathComponent().appendingPathComponent("artist-loops", isDirectory: true))   // 6.3's own files, in another format
        for f in (try? FileManager.default.contentsOfDirectory(at: d, includingPropertiesForKeys: nil)) ?? [] where f.pathExtension == "none" { try? FileManager.default.removeItem(at: f) }   // 6.4 gave up on these: try again
        for f in (try? FileManager.default.contentsOfDirectory(at: d, includingPropertiesForKeys: nil)) ?? [] where f.lastPathComponent.hasSuffix(".clip.no") { try? FileManager.default.removeItem(at: f) }   // 6.6.1 looks further than the version that gave up
        // clips from before 6.6.1 (".clip") are never shown as they are: each is looked at again (again(_:)), and a good one goes on without a download
        var v = URLResourceValues(); v.isExcludedFromBackup = true; try? d.setResourceValues(v)
        return d
    }()

    private init() {
        let c = NotificationCenter.default
        c.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(true) }
        c.addObserver(forName: UIApplication.didBecomeActiveNotification, object: nil, queue: nil) { [weak self] _ in self?.setAway(false) }
    }
    /// You just started or skipped a song: a clip that is being made rests until that is done (a tap on Next took a second beside one).
    func giveWay(_ seconds: Double = 2.5) { lock.lock(); until = Date().addingTimeInterval(seconds); lock.unlock() }
    private var until = Date.distantPast
    private func rest(_ usual: Double) {
        Thread.sleep(forTimeInterval: usual)
        while !stopped { lock.lock(); let left = until.timeIntervalSinceNow; lock.unlock(); if left <= 0 { return }; Thread.sleep(forTimeInterval: min(left, 0.25)) }
    }
    private func setAway(_ v: Bool) { lock.lock(); away = v; lock.unlock() }
    private var stopped: Bool { lock.lock(); defer { lock.unlock() }; return away }
    private var tired: Bool { ProcessInfo.processInfo.thermalState.rawValue >= ProcessInfo.ThermalState.serious.rawValue }

    /// kind: photo, clip, kept (the clip if it is already there), or have (is there nothing left to make?). busy: a song is loading, or only just started.
    @MainActor func answer(kind: String, id: String, name: String, art: String, more: [String] = [], pose: Int = 0, busy: @escaping @MainActor () -> Bool) async -> Data? {
        guard id.range(of: #"^[A-Za-z0-9_-]{4,64}$"#, options: .regularExpression) != nil else { return nil }
        let clip = kind != "photo", nth = min(9, max(0, pose)), key = id + (clip ? ".clip2" : nth == 0 ? ".photo2" : ".photo2-\(nth)")
        let file = dir.appendingPathComponent(key), none = dir.appendingPathComponent(key + ".no")
        if kind == "have" { let there = { (k: String) in [k, k + ".no"].contains { FileManager.default.fileExists(atPath: self.dir.appendingPathComponent($0).path) } }; return there(id + ".photo2") && there(id + ".clip2") ? Data("yes".utf8) : nil }
        if let d = try? Data(contentsOf: file) { touch(file); return d }
        if kind == "kept" { return nil }
        if let made = (try? FileManager.default.attributesOfItem(atPath: none.path))?[.modificationDate] as? Date, Date().timeIntervalSince(made) < 14 * 86400 { return nil }
        if let job = jobs[key] { return await job.value }
        let job = Task(priority: clip ? .utility : .userInitiated) { () -> Data? in
            if clip { await self.turn(id) }
            defer { if clip { Task { @MainActor in self.next() } } }
            let began = Date(), what = "\(name), \(clip ? "video" : "photo \(nth)")"
            for _ in 0..<3 {
                guard await (clip ? self.calm(busy) : self.soon(busy)) else { self.note("\(what): gave up waiting, heat \(ProcessInfo.processInfo.thermalState.rawValue)"); return nil }
                do {
                    let d: Data
                    if !clip { d = try await self.makePhoto(name, art, more, nth) } else if let kept = try await self.again(id, name, art, more) { d = kept } else { d = try await self.makeClip(name, art, more) }
                    try d.write(to: file, options: .atomic); self.trim(); self.note(what + String(format: ": made in %.1f s", Date().timeIntervalSince(began))); return d
                } catch Stop.nothing { self.note("\(what): nothing usable"); try? Data().write(to: none); return nil } catch { self.note("\(what): stopped, \(error)"); if !self.stopped { return nil } }   // you left the app: again when you're back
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
    // One photo is little work and somebody is looking at the page: at most two seconds for a song that is starting, warm phone or not.
    private func soon(_ busy: @MainActor () -> Bool) async -> Bool {
        for k in 0..<240 {
            if !stopped, ProcessInfo.processInfo.thermalState != .critical { if k >= 8 { return true }; if await !busy() { return true } }
            try? await Task.sleep(nanoseconds: 250_000_000)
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

    private struct Found { var score: Double; let image: CGImage; let face: CGRect?; let thing: Bool; var own = false; var prints = [FaceMatch.Print]() }   // face in pixels from the top left
    /// How good a picture of them this is; nil when nobody is in it.
    private func judge(_ d: Data, own: Bool) -> Found? {
        let o = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 1600, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary
        guard let src = CGImageSourceCreateWithData(d as CFData, nil), let cg = CGImageSourceCreateThumbnailAtIndex(src, 0, o), cg.width >= 200, cg.height >= 200, !blank(cg) else { return nil }
        let size = CGSize(width: cg.width, height: cg.height), find = VNDetectFaceRectanglesRequest(), body = outliner(.balanced); Self.plainCPU(find)
        try? VNImageRequestHandler(cgImage: cg).perform([find, body])
        let person = body.results?.first?.pixelBuffer, part = person.map { share($0) } ?? 0
        var score = min(1, Double(min(cg.width, cg.height)) / 720) + (own ? 0.4 : 0)
        guard let b = biggest(find.results) else {
            if part > 0.06, part < 0.9 { return Found(score: score + 1, image: cg, face: nil, thing: false) }   // turned away, or a mask
            // a costume or a drawn figure: only in their own photo or a video still, because a cover can show anything
            guard own, let m = thing(CIImage(cgImage: cg)) else { return nil }
            let n = share(m); return n > 0.08 && n < 0.8 ? Found(score: score + 0.4, image: cg, face: nil, thing: true) : nil
        }
        let faces = find.results ?? [], roll = abs(faces.max { $0.boundingBox.height < $1.boundingBox.height }?.roll?.doubleValue ?? 0)
        score += 2 + (roll < 0.35 ? 1 : roll < 0.7 ? 0 : -1.2)
        if faces.filter({ $0.boundingBox.height > b.height * 0.6 }).count > 1 { score -= 1.5 }
        score += b.minY - b.height * 0.35 > 0 ? 1 : -0.8                                 // room above the face for the whole head
        score += b.minX > 0.01 && b.maxX < 0.99 && b.maxY < 0.99 ? 0.4 : -0.8
        let tall = Double(b.height * size.height); score += tall > 220 ? 0.6 : tall > 120 ? 0.3 : tall < 60 ? -1 : 0
        if part < 0.06 { score -= 1.5 }
        return Found(score: score, image: cg, face: CGRect(x: b.minX * size.width, y: b.minY * size.height, width: b.width * size.width, height: b.height * size.height), thing: false, own: own, prints: FaceMatch.prints(cg))
    }
    /// One colour, or nearly.
    private func blank(_ cg: CGImage) -> Bool {
        var px = [UInt8](repeating: 0, count: 256)
        px.withUnsafeMutableBytes { b in
            CGContext(data: b.baseAddress, width: 16, height: 16, bitsPerComponent: 8, bytesPerRow: 16, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?.draw(cg, in: CGRect(x: 0, y: 0, width: 16, height: 16))
        }
        let mean = Double(px.reduce(0) { $0 + Int($1) }) / 256, off = px.reduce(0.0) { $0 + abs(Double($1) - mean) } / 256
        return off < 6
    }
    /// The outline of whatever stands out, person or not (iOS 17).
    private func thing(_ i: CIImage) -> CVPixelBuffer? {
        guard #available(iOS 17.0, *) else { return nil }
        let r = VNGenerateForegroundInstanceMaskRequest(), h = VNImageRequestHandler(ciImage: i)
        guard (try? h.perform([r])) != nil, let o = r.results?.first, !o.allInstances.isEmpty, let f = try? o.generateScaledMaskForImage(forInstances: o.allInstances, from: h) else { return nil }
        // as one byte a pixel, like the person outline
        let w = CVPixelBufferGetWidth(f), hh = CVPixelBufferGetHeight(f); var out: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, w, hh, kCVPixelFormatType_OneComponent8, [kCVPixelBufferIOSurfacePropertiesKey: [:] as CFDictionary] as CFDictionary, &out) == kCVReturnSuccess, let out else { return nil }
        CVPixelBufferLockBaseAddress(f, .readOnly); CVPixelBufferLockBaseAddress(out, [])
        defer { CVPixelBufferUnlockBaseAddress(out, []); CVPixelBufferUnlockBaseAddress(f, .readOnly) }
        guard CVPixelBufferGetPixelFormatType(f) == kCVPixelFormatType_OneComponent32Float, let a = CVPixelBufferGetBaseAddress(f), let b = CVPixelBufferGetBaseAddress(out) else { return nil }
        let ra = CVPixelBufferGetBytesPerRow(f), rb = CVPixelBufferGetBytesPerRow(out)
        for y in 0..<hh {
            let from = (a + y * ra).assumingMemoryBound(to: Float32.self), to = (b + y * rb).assumingMemoryBound(to: UInt8.self)
            for x in 0..<w { to[x] = UInt8(max(0, min(1, from[x])) * 255) }
        }
        return out
    }
    private func picture(_ u: String) async -> Data? {
        guard u.hasPrefix("https://"), let url = URL(string: u), let (d, res) = try? await quick.data(from: url), (res as? HTTPURLResponse)?.statusCode == 200 else { return nil }
        return d
    }
    /// Their own photo when it is a good one; otherwise the best of everything that can be found.
    func makePhoto(_ name: String, _ art: String, _ more: [String], _ nth: Int) async throws -> Data {
        var found = [Found](), got = 0
        func look(_ d: Data, own: Bool, theirs: Bool = false) async throws {
            got += 1; if var f = try await onQueue(photos, { self.judge(d, own: own) }) { f.own = theirs; found.append(f) }
        }
        if let d = await picture(art) { try await look(d, own: true, theirs: true) }
        if nth > 0 || (found.first?.score ?? 0) < 4.6 {
            let stills = Self.stills(of: (try? await videos(name, over: quick)) ?? [])
            let all = stills.map { ($0, true) } + more.prefix(5).map { ($0, false) }
            await withTaskGroup(of: (Int, Data?).self) { g in
                for (i, a) in all.enumerated() { g.addTask { (i, await self.picture(a.0)) } }
                var list = [(Int, Data)](); for await (i, d) in g { if let d { list.append((i, d)) } }
                for (i, d) in list.sorted(by: { $0.0 < $1.0 }) { try? await look(d, own: all[i].1) }
            }
        }
        if got == 0 { throw Stop.later }
        // a guest or an actor in a still, or somebody else on a cover: after every picture that is really them
        let known = FaceMatch.known(own: found.filter(\.own).flatMap(\.prints), others: found.filter { !$0.own }.map(\.prints))
        if !known.isEmpty { for i in found.indices where !found[i].own { if let p = found[i].prints.first, FaceMatch.best(p, known) < FaceMatch.same { found[i].score -= 4 } } }
        let best = found.sorted { $0.score > $1.score }
        note("\(name): \(got) pictures, \(best.count) with somebody in them, best \(best.first.map { String(format: "%.1f", $0.score) } ?? "none")")
        guard !best.isEmpty else { throw Stop.nothing }
        // a sleeping or half-hidden face is still better than nobody
        for k in 0..<best.count { if let d = try await onQueue(photos, { try self.photo(best[(nth + k) % best.count], known) }) { return d } }
        throw Stop.nothing
    }
    /// The picture framed and cut out; nil when that doesn't work.
    private func photo(_ f: Found, _ known: [FaceMatch.Print]) throws -> Data? {
        let size = CGSize(width: f.image.width, height: f.image.height)
        let c = frame(f.face, in: CGRect(origin: .zero, size: size), least: CGFloat(Self.picH) / 1.25)
        let pic = crop(CIImage(cgImage: f.image, options: [.colorSpace: NSNull()]), c), r = outliner(.accurate)
        var mask: CVPixelBuffer?
        if f.thing { mask = thing(pic) } else { do { try VNImageRequestHandler(ciImage: pic).perform([r]) } catch { throw Stop.later }; mask = r.results?.first?.pixelBuffer }
        // no usable outline of a person: whatever stands out in the picture
        if !f.thing, !(0.06...0.96).contains(mask.map { share($0) } ?? 0), let other = thing(pic) { mask = other }
        guard let mask else { note("  no outline"); return nil }
        let s = share(mask); guard s > 0.06, s < 0.96 else { note(String(format: "  outline covers %.2f", s)); return nil }
        // the same rules as for a video: all of one person, in one piece, and to be seen
        let cut = coarse(mask)
        if let cg = ci.createCGImage(pic, from: pic.extent) {
            let (face, crowd) = front(cg, cut), g = face.map { greys(cg, $0) } ?? []
            if f.face != nil, face == nil { note("  turned away or lying down"); return nil }
            if let why = ClipCheck.flaw(ClipCheck.Look(mask: cut, face: face, crowd: crowd)) ?? ClipCheck.hidden([g]) { note("  \(why)"); return nil }
            if face != nil, !known.isEmpty, let p = FaceMatch.prints(cg, most: 1).first, FaceMatch.best(p, known) < FaceMatch.same { note("  somebody else"); return nil }
        }
        guard let jpg = jpeg(sheet(pic, mask, CGSize(width: Self.picW, height: Self.picH)), 0.86) else { return nil }
        return pack([jpg], fps: 0, face: part(f.face, of: c), top: topEdge(mask))
    }
    private static func stills(of l: [Hit]) -> [String] {
        l.compactMap(\.artworkUrl100).prefix(6).map { $0.replacingOccurrences(of: #"/\d+x\d+bb"#, with: "/1280x1280bb", options: .regularExpression) }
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

    private struct Hit: Decodable { let artistName: String?; let artistId: Int?; let trackName: String?; let previewUrl: String?; let artworkUrl100: String? }
    private struct Hits: Decodable { let results: [Hit] }
    private static let picW = 960, picH = 720

    private func plain(_ s: String) -> String {
        s.folding(options: [.caseInsensitive, .diacriticInsensitive, .widthInsensitive], locale: nil).filter { $0.isLetter || $0.isNumber }
    }
    private func ask(_ path: String, _ q: [String: String], over net: URLSession) async throws -> [Hit] {
        var c = URLComponents(string: "https://itunes.apple.com/" + path)!
        c.queryItems = (q.merging(["country": "AU"]) { a, _ in a }).map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let u = c.url, let (d, res) = try? await net.data(from: u), (res as? HTTPURLResponse)?.statusCode == 200, let hits = try? JSONDecoder().decode(Hits.self, from: d) else { throw Stop.later }
        return hits.results
    }
    /// Their music videos: the artist first, then the artist's own list (a search for videos by name misses most). Only videos they
    /// are named first on. Lyric videos and the like have no artist in them.
    private func videos(_ given: String, over net: URLSession) async throws -> [Hit] {
        let name = plain(given) == "ye" ? "Kanye West" : given, me = plain(name)   // Apple keeps his videos under the old name
        guard let who = try await ask("search", ["term": name, "entity": "musicArtist", "limit": "10"], over: net).first(where: { plain($0.artistName ?? "") == me })?.artistId else { return [] }
        var titles = Set<String>()
        return try await ask("lookup", ["id": String(who), "entity": "musicVideo", "limit": "100"], over: net).filter { h in
            guard let a = h.artistName, h.artistId == who || plain(a).hasPrefix(me), let t = h.trackName?.lowercased() else { return false }
            if ["lyric", "visuali", "audio", "karaoke", "animated", "behind the"].contains(where: { t.contains($0) }) { return false }
            return titles.insert(plain(t)).inserted
        }
    }
    /// The ones with an HD preview.
    private func previews(_ name: String) async throws -> [URL] {
        try await videos(name, over: wifi).compactMap { h -> URL? in
            guard let p = h.previewUrl, p.hasPrefix("https://"), let w = p.range(of: #"\d{3,4}w"#, options: .regularExpression), (Int(p[w].dropLast()) ?? 0) >= 1280 else { return nil }
            return URL(string: p)
        }.prefix(14).map { $0 }
    }

    /// What they look like, from their own photo, the covers of their songs and the stills of their videos. Empty: nobody can tell.
    private func faces(_ name: String, _ art: String, _ more: [String]) async throws -> [FaceMatch.Print] {
        guard FaceMatch.works else { return [] }
        let stills = Self.stills(of: (try? await videos(name, over: wifi)) ?? [])
        func look(_ u: String) async throws -> [FaceMatch.Print] {
            guard let d = await picture(u) else { return [] }
            let o = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 1000, kCGImageSourceCreateThumbnailWithTransform: true] as CFDictionary
            return try await onQueue { () -> [FaceMatch.Print] in guard let s = CGImageSourceCreateWithData(d as CFData, nil), let cg = CGImageSourceCreateThumbnailAtIndex(s, 0, o) else { return [] }; return FaceMatch.prints(cg) }
        }
        let own = try await look(art); var others = [[FaceMatch.Print]](); for u in more.prefix(5) + stills { if stopped || tired { throw Stop.later }; others.append(try await look(u)) }
        let l = FaceMatch.known(own: own, others: others); note("\(name): \(own.count) faces in their photo, \(l.count) to go by"); return l
    }
    /// A clip made before 6.6.1: does it make sense, and is it them? It has its outlines in it, so this takes a second and no download.
    private func again(_ id: String, _ name: String, _ art: String, _ more: [String]) async throws -> Data? {
        let old = dir.appendingPathComponent(id + ".clip"); guard let d = try? Data(contentsOf: old), d.count > 32 else { return nil }
        let known = try await faces(name, art, more)
        let why = try await onQueue { () -> String? in
            func int(_ at: Int) -> Int { d.subdata(in: at..<(at + 4)).withUnsafeBytes { Int($0.loadUnaligned(as: Int32.self)) } }
            let n = int(4), fps = d.subdata(in: 8..<12).withUnsafeBytes { Double($0.loadUnaligned(as: Float32.self)) }; guard n >= 16, n < 400, d.count > 32 + n * 4 else { return "not a clip" }
            var at = 32 + n * 4, looks = [ClipCheck.Look](), seen = [Seen](); let every = max(1, Int((fps / 4).rounded()))
            for k in 0..<n {
                let l = int(32 + k * 4); guard l > 0, at + l <= d.count else { return "not a clip" }
                if k % every == 0 {
                    if self.stopped || self.tired { throw Stop.later }
                    autoreleasepool {
                        guard let s = CGImageSourceCreateWithData(d.subdata(in: at..<(at + l)) as CFData, nil), let page = CGImageSourceCreateImageAtIndex(s, 0, nil),
                              let pic = page.cropping(to: CGRect(x: 0, y: 0, width: Self.picW, height: Self.picH)), let m = page.cropping(to: CGRect(x: 0, y: Self.picH, width: Self.picW / 2, height: Self.picH / 2)) else { return }
                        let c = self.coarse(m), (f, crowd) = self.front(pic, c), one = f.map { self.see(looks.count, pic, $0, known) }
                        looks.append(ClipCheck.Look(mask: c, face: f, crowd: crowd, bright: one?.bright ?? 0)); if let one { seen.append(one) }
                    }
                }
                at += l
            }
            let (wrong, score) = self.judge(seen, known, looks: looks.count); if let why = ClipCheck.problem(looks) ?? wrong { return why }
            return score >= ClipCheck.great ? nil : String(format: "%.2f, there may be a better one", score)
        }
        try? FileManager.default.removeItem(at: old); note("\(name), the clip from before: \(why ?? "still good")"); return why == nil ? d : nil
    }
    /// A face in greys, point for point as in the picture.
    private func greys(_ cg: CGImage, _ f: (x: Double, y: Double, width: Double, height: Double)) -> [UInt8] {
        let w = max(1, Int(f.width * Double(cg.width))), h = max(1, Int(f.height * Double(cg.height)))
        guard let face = cg.cropping(to: CGRect(x: Int(f.x * Double(cg.width)), y: Int(f.y * Double(cg.height)), width: w, height: h)) else { return [] }
        var px = [UInt8](repeating: 0, count: w * h)
        px.withUnsafeMutableBytes { b in CGContext(data: b.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?.draw(face, in: CGRect(x: 0, y: 0, width: face.width, height: face.height)) }
        return px
    }
    /// What a few looks at the face say about the picture.
    private struct Seen { let look: Int; let greys: [UInt8]; let crisp: Double; let light: Double; let bright: Double; let tall: Double; var like: Float? }
    private func see(_ k: Int, _ cg: CGImage, _ f: (x: Double, y: Double, width: Double, height: Double), _ known: [FaceMatch.Print]) -> Seen {
        let g = greys(cg, f), w = max(1, Int(f.width * Double(cg.width)))
        let like = k % 2 == 0 && !known.isEmpty ? FaceMatch.prints(cg, most: 1).first.map { FaceMatch.best($0, known) } : nil   // every other look is enough to tell who it is
        return Seen(look: k, greys: g, crisp: ClipCheck.crisp(g, w), light: ClipCheck.light(g), bright: ClipCheck.bright(g, w), tall: f.height, like: like)
    }
    /// What is wrong with the face in these looks, and how good a shot it makes.
    private func judge(_ s: [Seen], _ known: [FaceMatch.Print], looks: Int) -> (String?, Double) {
        let like = known.isEmpty ? 0.5 : Double(FaceMatch.middle(s.compactMap(\.like)))
        let score = ClipCheck.score(crisp: ClipCheck.middle(s.map(\.crisp)), tall: ClipCheck.middle(s.map(\.tall)), like: like, light: ClipCheck.middle(s.map(\.light)), bright: ClipCheck.middle(s.map(\.bright))) - (looks < 7 ? 0.1 : 0)
        let why = ClipCheck.hidden(s.map(\.greys)) ?? (like < Double(FaceMatch.surely) ? String(format: "somebody else (%.2f alike)", like) : nil)
        return (why, score)
    }
    /// The largest face when it is upright and looks this way, and whether somebody else was cut out with it.
    private func front(_ cg: CGImage, _ mask: [Bool]) -> ((x: Double, y: Double, width: Double, height: Double)?, Bool) {
        let find = VNDetectFaceRectanglesRequest(); Self.plainCPU(find); try? VNImageRequestHandler(cgImage: cg).perform([find])
        let l = (find.results ?? []).sorted { $0.boundingBox.height > $1.boundingBox.height }; guard let big = l.first else { return (nil, false) }
        let crowd = l.dropFirst().contains { o in
            let b = o.boundingBox, x = min(ClipCheck.w - 1, max(0, Int(b.midX * CGFloat(ClipCheck.w)))), y = min(ClipCheck.h - 1, max(0, Int((1 - b.midY) * CGFloat(ClipCheck.h))))
            return b.height > big.boundingBox.height * 0.4 && mask[y * ClipCheck.w + x]
        }
        let good = abs(big.roll?.doubleValue ?? 0) < 0.45 && abs(big.yaw?.doubleValue ?? 0) < 0.7
        return (good ? biggest([big]).map { (Double($0.minX), Double($0.minY), Double($0.width), Double($0.height)) } : nil, crowd)
    }
    private func coarse(_ m: CGImage) -> [Bool] {
        var px = [UInt8](repeating: 0, count: ClipCheck.w * ClipCheck.h)
        px.withUnsafeMutableBytes { b in CGContext(data: b.baseAddress, width: ClipCheck.w, height: ClipCheck.h, bitsPerComponent: 8, bytesPerRow: ClipCheck.w, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)?.draw(m, in: CGRect(x: 0, y: 0, width: ClipCheck.w, height: ClipCheck.h)) }
        return px.map { $0 > 128 }
    }

    /// The best shot of eight videos, or of up to fourteen while there is none. A great one ends the search.
    func makeClip(_ name: String, _ art: String = "", _ more: [String] = []) async throws -> Data {
        let known = try await faces(name, art, more); var good = [(score: Double, file: URL, shot: Shot)](), files = [URL]()
        defer { for f in files { try? FileManager.default.removeItem(at: f) } }
        for (n, url) in try await previews(name).enumerated() {
            if n >= 8, !good.isEmpty { break }
            if stopped || tired { throw Stop.later }
            guard let (tmp, res) = try? await wifi.download(from: url), (res as? HTTPURLResponse)?.statusCode == 200 else { throw Stop.later }
            let src = scratch(); do { try FileManager.default.moveItem(at: tmp, to: src) } catch { throw Stop.later }; files.append(src)
            let l = try await onQueue { () -> [(Double, Shot)] in
                let asset = AVURLAsset(url: src); guard let shots = try? self.findShots(asset) else { if self.stopped || self.tired { throw Stop.later }; return [] }
                var l = [(Double, Shot)]()
                for shot in shots {
                    let c = try self.check(asset, shot, known); self.note(String(format: "%@: shot at %.1f s: ", name, shot.start) + (c.why ?? String(format: "%.2f, %.1f s long", c.score, c.shot.length)))
                    if c.why == nil { l.append((c.score, c.shot)) }
                }
                return l
            }
            good += l.map { ($0.0, src, $0.1) }
            if l.contains(where: { $0.0 >= ClipCheck.great }) { break }
            if l.isEmpty { try? FileManager.default.removeItem(at: src) }   // nothing in it: no need to keep it until the end
        }
        for g in good.sorted(by: { $0.score > $1.score }).prefix(4) {
            do { return try await onQueue { try self.cutOut(AVURLAsset(url: g.file), g.shot) } } catch Stop.nothing { note(String(format: "%@: shot at %.1f s didn't hold up", name, g.shot.start)) }
        }
        throw Stop.nothing
    }
    private func scratch() -> URL { FileManager.default.temporaryDirectory.appendingPathComponent("artist-\(UUID().uuidString).mp4") }

    private struct Shot { let start: Double; let length: Double; let crop: CGRect; let face: CGRect }   // pixels from the top left; crop is 4:3

    /// A few looks at a shot, cut out as it will be: its clean part and how good that is, or what is wrong (ClipCheck.swift, FaceMatch.swift).
    private func check(_ asset: AVAsset, _ shot: Shot, _ known: [FaceMatch.Print]) throws -> (why: String?, score: Double, shot: Shot) {
        let gen = AVAssetImageGenerator(asset: asset), near = CMTime(value: 1, timescale: 60); gen.requestedTimeToleranceBefore = near; gen.requestedTimeToleranceAfter = near
        var looks = [ClipCheck.Look](), seen = [Seen](), t = shot.start; let step = 0.25
        while t <= shot.start + shot.length {
            if stopped || tired { throw Stop.later }
            autoreleasepool {
                var l = ClipCheck.Look(mask: [Bool](repeating: false, count: ClipCheck.w * ClipCheck.h), face: nil)   // no picture here: not a good one
                defer { looks.append(l) }
                guard let cg = try? gen.copyCGImage(at: CMTime(seconds: t, preferredTimescale: 600), actualTime: nil) else { return }
                let pic = crop(CIImage(cgImage: cg, options: [.colorSpace: NSNull()]), shot.crop), body = outliner(.balanced)
                guard (try? VNImageRequestHandler(ciImage: pic).perform([body])) != nil, let m = body.results?.first?.pixelBuffer, let whole = ci.createCGImage(pic, from: pic.extent) else { return }
                let c = coarse(m), (f, crowd) = front(whole, c), one = f.map { see(looks.count, whole, $0, known) }
                l = ClipCheck.Look(mask: c, face: f, crowd: crowd, bright: one?.bright ?? 0); if let one { seen.append(one) }
            }
            t += step; rest(0.01)
        }
        let (run, why) = ClipCheck.clean(looks); if let why { return (why, 0, shot) }
        let part = Shot(start: shot.start + Double(run.lowerBound) * step, length: Double(run.count - 1) * step + 0.06, crop: shot.crop, face: shot.face)
        let (wrong, score) = judge(seen.filter { run.contains($0.look) }, known, looks: run.count); return (wrong, score, part)
    }
    /// The outline in a few big squares.
    private func coarse(_ b: CVPixelBuffer) -> [Bool] {
        CVPixelBufferLockBaseAddress(b, .readOnly); defer { CVPixelBufferUnlockBaseAddress(b, .readOnly) }
        var m = [Bool](repeating: false, count: ClipCheck.w * ClipCheck.h)
        guard let p = CVPixelBufferGetBaseAddress(b)?.assumingMemoryBound(to: UInt8.self) else { return m }
        let w = CVPixelBufferGetWidth(b), h = CVPixelBufferGetHeight(b), row = CVPixelBufferGetBytesPerRow(b)
        for y in 0..<ClipCheck.h {
            let line = (y * 2 + 1) * h / (ClipCheck.h * 2) * row
            for x in 0..<ClipCheck.w { let at = (x * 2 + 1) * w / (ClipCheck.w * 2); m[y * ClipCheck.w + x] = p[line + at] > 128 }
        }
        return m
    }

    /// The best stretches without a cut that have the artist's face in them, best first, at most six.
    private func findShots(_ asset: AVAsset) throws -> [Shot] {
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
                let faces = (r.results ?? []).filter { abs($0.roll?.doubleValue ?? 0) < 0.35 }.map(\.boundingBox)   // 0 to 1, from the bottom left; nobody lying down or tilted
                let big = faces.max { $0.height < $1.height }
                // two people about as large: not clearly the artist
                let crowd = faces.filter { $0.height > (big?.height ?? 1) * 0.6 }.count > 1
                looks.append(Look(t: t, small: px, face: crowd ? nil : big.map { CGRect(x: $0.minX, y: 1 - $0.maxY, width: $0.width, height: $0.height) }))
            }
            t += step; rest(0.004)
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
        var all = [(score: Double, shot: Shot)]()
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
                let xs: [CGFloat] = faces.map(\.midX), ys: [CGFloat] = faces.map(\.midY)
                let aside = Double((xs.max() ?? 0) - (xs.min() ?? 0)), up = Double((ys.max() ?? 0) - (ys.min() ?? 0))
                let roam = aside + up, tall = Double(fh / area.height)
                guard tall > 0.1, tall < 0.85 else { continue }
                let there = CGRect(x: fx - fw / 2, y: fy - fh / 2, width: fw, height: fh)
                // the face about a third of the picture's height, and hardly ever enlarged: HD only
                let c = self.frame(there, in: area, least: CGFloat(Self.picH) / 1.1), x = c.minX, w = c.width
                guard c.height >= CGFloat(Self.picH) / 1.25 else { continue }
                let middle = 1 - min(1, abs(Double(fx - (x + w / 2)) / Double(w)) * 2.5)
                let score = min(tall, 0.4) * 2 + middle - roam * 2 + Double(faces.count) / Double(part.count) + min(3.4, Double(part.count) * step) * 0.1
                all.append((score, Shot(start: part.first!.t, length: part.last!.t - part.first!.t, crop: c, face: there)))
            }
        }
        var shots = [Shot]()
        for (_, s) in all.sorted(by: { $0.score > $1.score }) where shots.count < 6 && !shots.contains(where: { abs($0.start - s.start) < 1.5 }) { shots.append(s) }
        if shots.isEmpty { throw Stop.nothing }
        return shots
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
        var pages = [Data](), seen = 0, whole = 0.0, top = 0.0, masks = [[Bool]]()
        let every = max(1, Int((rate / Double(skip) / 4).rounded()))
        while let s = out.copyNextSampleBuffer() {
            if stopped || tired { throw Stop.later }
            seen += 1; if skip == 2, seen % 2 == 0 { continue }
            try autoreleasepool {
                guard let px = CMSampleBufferGetImageBuffer(s) else { return }
                let pic = self.crop(CIImage(cvPixelBuffer: px, options: [.colorSpace: NSNull()]), shot.crop)
                do { try series.perform([ask], on: pic) } catch { throw Stop.later }
                guard let mask = ask.results?.first?.pixelBuffer else { throw Stop.nothing }
                whole += self.share(mask); top += self.topEdge(mask); if pages.count % every == 0 { masks.append(self.coarse(mask)) }
                guard let j = self.jpeg(self.sheet(pic, mask, size), 0.8) else { throw Stop.later }
                pages.append(j)
            }
            rest(0.012)   // a rest between pictures, so nothing else on the phone waits
        }
        let n = Double(max(1, pages.count)); guard pages.count >= 16, whole / n > 0.06, whole / n < 0.93, ClipCheck.unsteady(masks) == nil else { throw Stop.nothing }
        return pack(pages, fps: rate / Double(skip), face: part(shot.face, of: shot.crop), top: top / n)
    }
}
#endif
