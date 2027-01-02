import AppKit
import AVFoundation
import Vision

// The app's own artist pictures (Orbit/ArtistLoop.swift) made on a cloud Mac: real previews, real photos, the system's real outlines, which
// the iPhone simulator can't draw. tests/artist-mac.sh builds and runs it and prints the log and the pictures.
final class Diary { static func note(_ kind: String, _ text: String) { print(text); fflush(stdout) } }

@main enum ArtistMac {
    static let out = URL(fileURLWithPath: CommandLine.arguments[1])
    static func main() async {
        print("face comparison loaded: \(FaceMatch.works)")
        for n in CommandLine.arguments.dropFirst(2) {
            for photo in [false, true] {
                let t = Date(), what = photo ? "photo" : "clip"
                do {
                    let d = photo ? try await ArtistLoop.shared.makePhoto(n, "", [], 0) : try await ArtistLoop.shared.makeClip(n, photo: true)
                    print(String(format: "== %@ %@: %.1f s, %.1f MB, %d pictures", what, n, Date().timeIntervalSince(t), Double(d.count) / 1e6, strip(d, what + "-" + n.filter { $0.isLetter || $0.isNumber })))
                } catch { print(String(format: "== %@ %@: none (%@), %.1f s", what, n, String(describing: error), Date().timeIntervalSince(t))) }
                fflush(stdout)
            }
        }
    }
    // four pictures of a pack, cut out on coral as the page shows them
    static func strip(_ d: Data, _ name: String) -> Int {
        func int(_ at: Int) -> Int { d.subdata(in: at..<(at + 4)).withUnsafeBytes { Int($0.loadUnaligned(as: Int32.self)) } }
        let n = int(4); var at = 32 + n * 4, all = [Data](); for k in 0..<n { let l = int(32 + k * 4); all.append(d.subdata(in: at..<(at + l))); at += l }
        let W = 400, H = 300, show = n < 4 ? [0] : [0, n / 3, n * 2 / 3, n - 1], ctx = CGContext(data: nil, width: W * show.count, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
        ctx.setFillColor(CGColor(red: 1, green: 0.38, blue: 0.25, alpha: 1)); ctx.fill(CGRect(x: 0, y: 0, width: W * show.count, height: H))
        for (i, k) in show.enumerated() {
            guard let s = CGImageSourceCreateWithData(all[k] as CFData, nil), let cg = CGImageSourceCreateImageAtIndex(s, 0, nil), let top = cg.cropping(to: CGRect(x: 0, y: 0, width: cg.width, height: cg.height * 2 / 3)),
                  let m = cg.cropping(to: CGRect(x: 0, y: cg.height * 2 / 3, width: cg.width / 2, height: cg.height / 3)) else { continue }
            let box = CGRect(x: i * W, y: 0, width: W, height: H), grey = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: W, space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue)!
            grey.draw(m, in: CGRect(x: 0, y: 0, width: W, height: H)); ctx.saveGState(); ctx.clip(to: box, mask: grey.makeImage()!); ctx.draw(top, in: box); ctx.restoreGState()
        }
        let r = NSBitmapImageRep(cgImage: ctx.makeImage()!); try? r.representation(using: .jpeg, properties: [.compressionFactor: 0.7])?.write(to: out.appendingPathComponent(name + ".jpg")); return n
    }
}
