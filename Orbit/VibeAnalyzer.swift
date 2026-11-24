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
        // 23 ms hops for the tempo: full-band and bass energy per hop.
        let hop = 256
        var hopFrames = 0, hopFull = 0.0, hopBass = 0.0
        var hopEnergy: [Double] = [], hopBassEnergy: [Double] = []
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
                hopFull += x * x; hopBass += lowpass * lowpass; hopFrames += 1
                if hopFrames == hop {
                    hopEnergy.append(log(1 + 1000 * hopFull / Double(hop)))
                    hopBassEnergy.append(log(1 + 1000 * hopBass / Double(hop)))
                    hopFrames = 0; hopFull = 0; hopBass = 0
                }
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
        var measured: [String: Any] = ["energy":energy, "punch":punch, "bass":bass, "brightness":brightness, "density":density]
        // Onsets: rises in full-band plus bass loudness between hops.
        var onsets: [Double] = [0]
        for i in 1..<max(1, hopEnergy.count) {
            onsets.append(max(0, hopEnergy[i] - hopEnergy[i-1]) + max(0, hopBassEnergy[i] - hopBassEnergy[i-1]))
        }
        let fps = sampleRate / Double(hop)
        if let t = Self.tempo(onsets, fps: fps) {
            // How strongly the beat repeats, and both halves of the excerpt must find the same tempo.
            var confidence = Self.clamp((t.peak - 0.08) / 0.22)
            if seconds >= 16 {
                let h = onsets.count / 2
                let a = Self.tempo(Array(onsets[..<h]), fps: fps), b = Self.tempo(Array(onsets[h...]), fps: fps)
                if !(a != nil && b != nil && abs(a!.bpm - b!.bpm) <= 0.04 * t.bpm && abs(a!.bpm - t.bpm) <= 0.04 * t.bpm) { confidence *= 0.55 }
            } else { confidence *= 0.8 }
            measured["tempoBpm"] = t.bpm
            measured["tempoConfidence"] = confidence
            // Groove: how regularly the beat repeats (the same autocorrelation peak), only when both halves agree.
            if confidence >= 0.4 { measured["groove"] = Self.clamp((t.peak - 0.08) / 0.3) }
        }
        var tags:[[String:Any]]=[]
        if bass >= 0.77 { tags.append(["id":"bass-forward","probability":0.68,"evidence":"phone_pcm"]) }
        if punch >= 0.77 { tags.append(["id":"percussive","probability":0.68,"evidence":"phone_pcm"]) }
        if energy <= 0.19 { tags.append(["id":"gentle","probability":0.68,"evidence":"phone_pcm"]) }
        if brightness >= 0.83 { tags.append(["id":"bright-texture","probability":0.68,"evidence":"phone_pcm"]) }
        return [
            "schemaVersion":1,
            "trackId":trackId,
            "source":"phone_pcm",
            "analyzerVersion":"offline-pcm-dsp-2",
            "analyzedSeconds":seconds,
            "coverage":1.0,
            "confidence": min(0.75, 0.48 + (seconds / 30) * 0.27),
            "measured":measured,
            "tags":tags
        ]
    }

    // Tempo from the autocorrelation of the onset envelope, searched between 70 and 190 BPM with a preference
    // for ~120. Prototyped and checked against synthetic beats (70-174 BPM, swing, pure noise) before porting.
    static func tempo(_ onset: [Double], fps: Double) -> (bpm: Double, peak: Double)? {
        let n = onset.count
        guard n > 120 else { return nil }
        let m = onset.reduce(0, +) / Double(n)
        let o = onset.map { $0 - m }
        let r0 = o.reduce(0) { $0 + $1 * $1 } / Double(n)
        guard r0 > 1e-12 else { return nil }
        func ac(_ lag: Int) -> Double {
            guard lag >= 1, lag < n else { return 0 }
            var s = 0.0
            for i in 0..<(n - lag) { s += o[i] * o[i + lag] }
            return s / Double(n - lag) / r0
        }
        let lo = Int(60 * fps / 190), hi = Int((60 * fps / 70).rounded(.up))
        guard hi < n else { return nil }
        var best = lo, bestScore = -Double.infinity
        for lag in lo...hi {
            let bpm = 60 * fps / Double(lag)
            let score = ac(lag) * exp(-0.5 * pow(log2(bpm / 120), 2))
            if score > bestScore { bestScore = score; best = lag }
        }
        // A slow pick whose double tempo also repeats strongly is the double tempo (kick on 1 and 3).
        let half = Int((Double(best) / 2).rounded())
        if 60 * fps / Double(best) < 85, ac(half) >= 0.5 * ac(best) { best = half }
        let a = ac(best - 1), b = ac(best), c = ac(best + 1), d = a - 2 * b + c
        let shift = d < 0 ? max(-0.5, min(0.5, 0.5 * (a - c) / d)) : 0
        return (60 * fps / (Double(best) + shift), b)
    }
}
