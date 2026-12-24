import AVFoundation
import Foundation

// A song kept on the phone, for the pictures that move with the music: reads the file's sound and hands it to the page in
// 2.5 second pieces (window.orbitSound in Web/music-ear.js, which measures them the same way as a streamed song's). Never
// touches the player. One song at a time: a new one ends the one before.
enum SongEar {
    private static let rate = 22050.0
    private static let queue = DispatchQueue(label: "orbit.song-ear", qos: .utility)
    private static var turn = 0   // main thread only

    // piece: JSON for the page, called on the main thread.
    static func listen(id: String, file: URL, piece: @escaping (String) -> Void) {
        turn += 1
        let mine = turn
        queue.async {
            let asset = AVURLAsset(url: file)
            guard let track = asset.tracks(withMediaType: .audio).first, let reader = try? AVAssetReader(asset: asset) else { return }
            let output = AVAssetReaderTrackOutput(track: track, outputSettings: [
                AVFormatIDKey: Int(kAudioFormatLinearPCM), AVSampleRateKey: rate, AVNumberOfChannelsKey: 1,
                AVLinearPCMBitDepthKey: 16, AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false, AVLinearPCMIsNonInterleaved: false
            ])
            output.alwaysCopiesSampleData = false
            guard reader.canAdd(output) else { return }
            reader.add(output)
            guard reader.startReading() else { return }
            let length = asset.duration.seconds.isFinite ? asset.duration.seconds : 0
            let size = Int(rate * 2.5) * 2
            var held = Data(), sent = 0, going = true
            func send(_ data: Data) {
                let body: [String: Any] = ["id": id, "d": length, "t": Double(sent) / 2 / rate, "pcm": data.base64EncodedString()]
                sent += data.count
                guard let json = try? JSONSerialization.data(withJSONObject: body), let text = String(data: json, encoding: .utf8) else { return }
                DispatchQueue.main.sync { going = mine == turn; if going { piece(text) } }
                Thread.sleep(forTimeInterval: 0.05)   // leaves the page room to draw in between
            }
            while going, reader.status == .reading, let buffer = output.copyNextSampleBuffer() {
                if let block = CMSampleBufferGetDataBuffer(buffer) {
                    let n = CMBlockBufferGetDataLength(block)
                    if n > 0 {
                        var bytes = [UInt8](repeating: 0, count: n)
                        if CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: n, destination: &bytes) == noErr { held.append(contentsOf: bytes) }
                    }
                }
                CMSampleBufferInvalidate(buffer)
                while going, held.count >= size { send(held.prefix(size)); held = Data(held.dropFirst(size)) }
            }
            if going, held.count > 2048 { send(held) }
            reader.cancelReading()
        }
    }
}
