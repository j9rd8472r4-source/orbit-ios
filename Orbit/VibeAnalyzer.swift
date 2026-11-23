import AVFoundation
import Foundation

// Conservative offline-file PCM descriptors. This never touches AVPlayer and
// never slows down stream resolution or starts a second network request.
// Reuse cached file bytes only; a live-stream tap is a separate capability test.
enum VibeAnalyzer {
    private static func clamp(_ x: Double) -> Double { min(1, max(0, x)) }

    static func analyze(file: URL, trackId: String) -> [String: Any]? {
        let asset = AVURLAsset(url: file)
        guard let track = asset.tracks(withMediaType: .audio).first else { return nil }
        guard let reader = try? AVAssetReader(asset: asset) else { return nil }
        let sampleRate = 11025.0
        let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
            AVFormatIDKey: Int(kAudioFormatLinearPCM),
            AVSampleRateKey: sampleRate,
            AVNumberOfChannelsKey: 1,
            AVLinearPCMBitDepthKey: 16,
            AVLinearPCMIsFloatKey: false,
            AVLinearPCMIsBigEndianKey: false,
            AVLinearPCMIsNonInterleaved: false
        ])
        output.alwaysCopiesSampleData = false
        guard reader.canAdd(output) else { return nil }
        reader.add(output)
        reader.timeRange = CMTimeRange(start: .zero, duration: CMTime(seconds: 30, preferredTimescale: 600))
        guard reader.startReading() else { return nil }

        // 100 ms windows: level, positive onset flux, low-frequency weight,
        // high-frequency/zero-crossing proxy. These are sonic texture, NOT emotion.
        let perWindow = Int(sampleRate / 10)
        var frames = 0, sumSquare = 0.0, bassSquare = 0.0
        var crossings = 0, previous = 0.0, lowpass = 0.0
        let alpha = (2 * Double.pi * 170 / sampleRate) / (1 + 2 * Double.pi * 170 / sampleRate)
        var energyWindows: [Double] = []
        var bassWindows: [Double] = []
        var crossingWindows: [Double] = []
        var processed = 0
        let limit = Int(sampleRate * 30)
        func pushWindow() {
            guard frames > 0 else { return }
            energyWindows.append(sqrt(sumSquare / Double(frames)))
            bassWindows.append(sqrt(bassSquare / Double(frames)))
            crossingWindows.append(Double(crossings) / Double(frames))
            frames = 0; sumSquare = 0; bassSquare = 0; crossings = 0
        }

        while reader.status == .reading, processed < limit {
            guard let buffer = output.copyNextSampleBuffer() else { break }
            defer { CMSampleBufferInvalidate(buffer) }
            guard let data = CMSampleBufferGetDataBuffer(buffer) else { continue }
            let len = CMBlockBufferGetDataLength(data)
            guard len > 1 else { continue }
            var bytes = [UInt8](repeating: 0, count: len)
            let status = bytes.withUnsafeMutableBytes { ptr in
                CMBlockBufferCopyDataBytes(data, atOffset: 0, dataLength: len, destination: ptr.baseAddress!)
            }
            guard status == noErr else { continue }
            for i in stride(from: 0, through: max(0, len - 2), by: 2) {
                if processed >= limit { break }
                let raw = Int16(bitPattern: UInt16(bytes[i]) | (UInt16(bytes[i + 1]) << 8))
                let x = Double(raw) / 32768.0
                lowpass += alpha * (x - lowpass)
                sumSquare += x * x
                bassSquare += lowpass * lowpass
                if (x >= 0) != (previous >= 0) { crossings += 1 }
                previous = x
                frames += 1; processed += 1
                if frames == perWindow { pushWindow() }
            }
        }
        reader.cancelReading()
        pushWindow()
        let seconds = Double(processed) / sampleRate
        guard seconds >= 8, energyWindows.count >= 80 else { return nil }
        func mean(_ a: [Double]) -> Double { a.reduce(0,+) / Double(max(1,a.count)) }
        let rms = mean(energyWindows)
        guard rms >= 0.003 else { return nil } // silence: no vibe claim
        let avgBass = mean(bassWindows)
        let zcr = mean(crossingWindows)
        var flux: [Double] = []
        for i in 1..<energyWindows.count {
            flux.append(max(0, energyWindows[i] - energyWindows[i-1]) / max(0.015, rms))
        }
        let avgFlux = mean(flux)
        let onsetCount = flux.filter { $0 >= 0.18 }.count
        let onsetDensity = Double(onsetCount) / Double(max(1,flux.count))
        // Initial, explicitly heuristic normalization. These are not subjective
        // tags, calibrated classifications, or BPM predictions.
        let energy = Self.clamp((rms - 0.012) / 0.14)
        let bass = Self.clamp((avgBass / max(rms,0.001) - 0.18) / 0.65)
        let brightness = Self.clamp((zcr - 0.02) / 0.20)
        let punch = Self.clamp(avgFlux / 0.24)
        let density = Self.clamp(onsetDensity / 0.52)
        var tags:[[String:Any]]=[]
        if bass >= 0.77 { tags.append(["id":"bass-forward","probability":0.68,"evidence":"phone_pcm"]) }
        if punch >= 0.77 { tags.append(["id":"percussive","probability":0.68,"evidence":"phone_pcm"]) }
        if energy <= 0.19 { tags.append(["id":"gentle","probability":0.68,"evidence":"phone_pcm"]) }
        if brightness >= 0.83 { tags.append(["id":"bright-texture","probability":0.68,"evidence":"phone_pcm"]) }
        return [
            "schemaVersion":1,
            "trackId":trackId,
            "source":"phone_pcm",
            "analyzerVersion":"offline-pcm-dsp-1",
            "analyzedSeconds":seconds,
            "coverage":1.0,
            "confidence": min(0.75, 0.48 + (seconds / 30) * 0.27),
            "measured":[
                "energy":energy, "punch":punch,
                "bass":bass, "brightness":brightness,
                "density":density
            ],
            "tags":tags
        ]
    }
}
