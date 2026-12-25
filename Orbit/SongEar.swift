import AVFoundation
import Accelerate
import Foundation
import SoundAnalysis

// What the moving pictures react to: a song on the phone turned into small numbers, 24 bands 50 times a second and 49 notes
// 25 times a second. The same numbers as tests/lib/ear-measure.js and the desktop's preload-ytm.js, so all of them hear the same
// beats (tests/ear-native.swift compares them). The sound itself is never kept, and the player is never touched.
// It works on the file in one go, away from the page and at low priority: about a second for a whole song.
enum SongEar {
    static let rate = 22050.0, bands = 24, notes = 49
    private static let longest = 15 * 60 * 50          // frames: a long mix is read up to here
    private static let queue = DispatchQueue(label: "orbit.song-ear", qos: .utility)

    /// The whole song: "ORBE", its length in seconds (Float64), the number of frames (Int32), the bands, the notes. nil: unreadable.
    static func answer(file: URL) async -> Data? {
        await withCheckedContinuation { c in queue.async { c.resume(returning: autoreleasepool { measure(file: file) }) } }
    }

    /// Who plays: iOS's own sound recogniser over the whole song, [[seconds, [[name, how sure 0-1], ...]], ...] as JSON.
    static func band(file: URL) async -> Data? {
        await withCheckedContinuation { c in queue.async { c.resume(returning: autoreleasepool { recognise(file: file) }) } }
    }
    private final class Names: NSObject, SNResultsObserving {
        var list: [[Any]] = []
        func request(_ request: SNRequest, didProduce result: SNResult) {
            guard let r = result as? SNClassificationResult else { return }
            let sure = r.classifications.prefix(12).filter { $0.confidence > 0.12 && $0.identifier != "music" }
            list.append([(r.timeRange.start.seconds * 10).rounded() / 10, sure.map { [$0.identifier, ($0.confidence * 100).rounded() / 100] as [Any] }])
        }
    }
    private static func recognise(file: URL) -> Data? {
        guard let analyzer = try? SNAudioFileAnalyzer(url: file), let request = try? SNClassifySoundRequest(classifierIdentifier: .version1) else { return nil }
        request.windowDuration = CMTime(seconds: 1.5, preferredTimescale: 48000)
        request.overlapFactor = 0
        let names = Names()
        guard (try? analyzer.add(request, withObserver: names)) != nil else { return nil }
        analyzer.analyze()
        return names.list.isEmpty ? nil : try? JSONSerialization.data(withJSONObject: names.list)
    }

    static func measure(file: URL) -> Data? {
        let asset = AVURLAsset(url: file)
        guard let track = asset.tracks(withMediaType: .audio).first, let reader = try? AVAssetReader(asset: asset) else { return nil }
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: Int(kAudioFormatLinearPCM), AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { return nil }
        reader.add(output)
        guard reader.startReading() else { return nil }
        let meter = Meter()
        while meter.frames < longest, reader.status == .reading, let buffer = output.copyNextSampleBuffer() {
            autoreleasepool {
                if let block = CMSampleBufferGetDataBuffer(buffer) {
                    let n = CMBlockBufferGetDataLength(block) / 4
                    if n > 0 {
                        var part = [Float](repeating: 0, count: n)
                        if CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: n * 4, destination: &part) == noErr { meter.add(part) }
                    }
                }
                CMSampleBufferInvalidate(buffer)
            }
        }
        let whole = meter.frames < longest
        reader.cancelReading()
        guard reader.status != .failed else { return nil }
        if whole { meter.finish() }
        guard meter.frames > 250 else { return nil }
        let length = asset.duration.seconds
        return meter.data(length: length.isFinite ? length : Double(meter.frames) / 50)
    }

    final class Meter {
        private static let pad = 2048
        private let quick = Spectrum(10), fine = Spectrum(12)
        private let spans: [Range<Int>], places: [ClosedRange<Int>]
        private var held: [Float], base = -Meter.pad      // base: which sample of the song held[0] is
        private var low = [UInt8](), high = [UInt8]()
        private(set) var frames = 0

        init() {
            let step = SongEar.rate / 1024, edge = (0...SongEar.bands).map { 40 * pow(10500 / 40, Double($0) / Double(SongEar.bands)) / step }
            spans = (0..<SongEar.bands).map { k in let a = max(1, Int(edge[k].rounded())); return a..<max(a + 1, Int(edge[k + 1].rounded())) }
            places = (0..<SongEar.notes).map { k in
                let f = 440 * pow(2, Double(45 + k - 69) / 12) / (SongEar.rate / 4096)
                return Int((f * 0.974).rounded())...Int((f * 1.027).rounded())
            }
            held = [Float](repeating: 0, count: Meter.pad)
        }

        func add(_ x: [Float]) {
            held.append(contentsOf: x)
            while true {
                let at = Int((Double(frames) / 50 * SongEar.rate).rounded()) - base
                guard at + Meter.pad <= held.count else { break }
                frame(at)
            }
            // what the next frame still needs stays
            let next = Int((Double(frames) / 50 * SongEar.rate).rounded()) - base - Meter.pad
            if next > 0 { held.removeFirst(min(next, held.count)); base += next }
        }
        func finish() {
            add([Float](repeating: 0, count: Meter.pad))
            if frames % 2 == 1 { frames -= 1; low.removeLast(SongEar.bands); high.removeLast(SongEar.notes) }
        }

        private func frame(_ at: Int) {
            held.withUnsafeBufferPointer { h in
                let g = quick.run(h.baseAddress! + at - 512)
                for s in spans { var e: Float = 0; for k in s { e += g[k] * g[k] }; low.append(Meter.level(e)) }
                if frames % 2 == 0 {
                    let g = fine.run(h.baseAddress! + at - Meter.pad)
                    for s in places { var e: Float = 0; for k in s where g[k] > e { e = g[k] }; high.append(Meter.level(e * e)) }
                }
            }
            frames += 1
        }
        private static func level(_ p: Float) -> UInt8 { UInt8(max(0, min(255, ((10 * log10(Double(p) + 1e-11) + 100) * 2.4).rounded()))) }

        func data(length: Double) -> Data {
            let even = frames / 2 * 2
            var d = Data("ORBE".utf8), l = length.bitPattern.littleEndian, n = Int32(even).littleEndian
            withUnsafeBytes(of: &l) { d.append(contentsOf: $0) }
            withUnsafeBytes(of: &n) { d.append(contentsOf: $0) }
            d.append(contentsOf: low.prefix(even * SongEar.bands)); d.append(contentsOf: high.prefix(even / 2 * SongEar.notes))
            return d
        }
    }

    /// How strong each frequency is in 2^bits samples: 1 for a full-scale tone, after a Hann window.
    private final class Spectrum {
        private let n: Int, bits: vDSP_Length, setup: FFTSetup
        private var window: [Float], work: [Float], re: [Float], im: [Float], out: [Float]
        init(_ b: Int) {
            n = 1 << b; bits = vDSP_Length(b); setup = vDSP_create_fftsetup(vDSP_Length(b), FFTRadix(kFFTRadix2))!
            let size = n
            window = (0..<size).map { Float(0.5 - 0.5 * cos(2 * Double.pi * Double($0) / Double(size))) }
            work = [Float](repeating: 0, count: n); re = [Float](repeating: 0, count: n / 2); im = re; out = re
        }
        deinit { vDSP_destroy_fftsetup(setup) }
        func run(_ x: UnsafePointer<Float>) -> [Float] {
            vDSP_vmul(x, 1, window, 1, &work, 1, vDSP_Length(n))
            re.withUnsafeMutableBufferPointer { r in im.withUnsafeMutableBufferPointer { i in
                var split = DSPSplitComplex(realp: r.baseAddress!, imagp: i.baseAddress!)
                work.withUnsafeBufferPointer { w in
                    w.baseAddress!.withMemoryRebound(to: DSPComplex.self, capacity: n / 2) { vDSP_ctoz($0, 2, &split, 1, vDSP_Length(n / 2)) }
                }
                vDSP_fft_zrip(setup, &split, 1, bits, FFTDirection(FFT_FORWARD))
                vDSP_zvabs(&split, 1, &out, 1, vDSP_Length(n / 2))
            } }
            var k = 2 / Float(n)      // vDSP gives twice the usual result
            vDSP_vsmul(out, 1, &k, &out, 1, vDSP_Length(n / 2))
            return out
        }
    }
}
