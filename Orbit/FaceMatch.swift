import Foundation
#if canImport(CoreML)
import CoreML
import Vision
import CoreImage
#endif

// Whether two faces are the same person, for the artist's moving picture (ArtistLoop.swift): a music video also shows guests, actors and
// children. A small network (Models/SameFace.mlpackage, SFace from OpenCV's model zoo, made by tools/same-face.py) turns a face into 128 numbers
// that point the same way for the same person. Used on the phone only, and only to choose pictures; nothing about a face is kept.
enum FaceMatch {
    typealias Print = [Float]   // length 1
    static let same: Float = 0.36   // OpenCV's own limit for this network

    static let surely: Float = 0.42   // in a video shot, where there is enough to choose from: a guest who looks a bit like them gets to 0.36

    static func alike(_ a: Print, _ b: Print) -> Float { a.count == b.count ? zip(a, b).reduce(0) { $0 + $1.0 * $1.1 } : 0 }
    static func best(_ a: Print, _ known: [Print]) -> Float { known.map { alike(a, $0) }.max() ?? 0 }
    /// What the artist looks like: the faces in their own photo and every face like one of them. Without one: the face that comes back in the
    /// most other pictures, three or more. A guest who is often beside them doesn't count.
    static func known(own: [Print], others: [[Print]]) -> [Print] {
        var seed = own
        if seed.isEmpty {
            var most = 0
            for (i, faces) in others.enumerated() { for f in faces { let n = others.enumerated().filter { $0.offset != i && best(f, $0.element) > same }.count; if n > max(1, most) { most = n; seed = [f] } } }
        }
        return own + others.flatMap { $0 }.filter { best($0, seed) > same }
    }
    static func middle(_ l: [Float]) -> Float { l.isEmpty ? 0 : l.sorted()[l.count / 2] }

    // where the eyes and the corners of the mouth sit in the 112 x 112 picture the network was trained on, from the top left
    static let spots: [(Double, Double)] = [(38.2946, 51.6963), (73.5318, 51.5014), (41.5493, 92.3655), (70.7299, 92.2041)]
    /// Turn, size and place (x' = a x - b y + c, y' = b x + a y + d) that bring the four points nearest to `spots`.
    static func fit(_ p: [(Double, Double)]) -> (a: Double, b: Double, c: Double, d: Double)? {
        guard p.count == spots.count else { return nil }
        let n = Double(p.count), mx = p.reduce(0) { $0 + $1.0 } / n, my = p.reduce(0) { $0 + $1.1 } / n, tx = spots.reduce(0) { $0 + $1.0 } / n, ty = spots.reduce(0) { $0 + $1.1 } / n
        var s = 0.0, u = 0.0, v = 0.0
        for (q, t) in zip(p, spots) { let x = q.0 - mx, y = q.1 - my, X = t.0 - tx, Y = t.1 - ty; s += x * x + y * y; u += x * X + y * Y; v += x * Y - y * X }
        guard s > 1e-6 else { return nil }
        let a = u / s, b = v / s; return (a, b, tx - a * mx + b * my, ty - b * mx - a * my)
    }

    #if canImport(CoreML)
    private static let model: MLModel? = {
        guard let u = Bundle.main.url(forResource: "SameFace", withExtension: "mlmodelc") else { return nil }
        let c = MLModelConfiguration(); c.computeUnits = .cpuOnly; return try? MLModel(contentsOf: u, configuration: c)   // a few milliseconds, and the picture engine stays free
    }()
    /// Without the network nothing is refused.
    static var works: Bool { model != nil }
    /// The faces of a picture, the largest first, at most three. Small ones say nothing.
    static func prints(_ cg: CGImage, most: Int = 3) -> [Print] {
        guard works else { return [] }
        let r = VNDetectFaceLandmarksRequest()
        #if targetEnvironment(simulator)
        r.usesCPUOnly = true
        #endif
        guard (try? VNImageRequestHandler(cgImage: cg).perform([r])) != nil else { return [] }
        let size = CGSize(width: cg.width, height: cg.height)
        return (r.results ?? []).filter { $0.boundingBox.height * size.height >= 36 }.sorted { $0.boundingBox.height > $1.boundingBox.height }.prefix(most).compactMap { f in
            guard let l = f.landmarks, let e1 = l.leftEye, let e2 = l.rightEye, let lips = l.outerLips, e1.pointCount > 0, e2.pointCount > 0, lips.pointCount > 1 else { return nil }
            let mid = { (r: VNFaceLandmarkRegion2D) -> (Double, Double) in let p = r.pointsInImage(imageSize: size); return (p.reduce(0) { $0 + Double($1.x) } / Double(p.count), Double(size.height) - p.reduce(0) { $0 + Double($1.y) } / Double(p.count)) }
            let eyes = [mid(e1), mid(e2)].sorted { $0.0 < $1.0 }, mouth = lips.pointsInImage(imageSize: size).map { (Double($0.x), Double(size.height) - Double($0.y)) }.sorted { $0.0 < $1.0 }
            guard let m = fit(eyes + [mouth[0], mouth[mouth.count - 1]]) else { return nil }
            return print(cg, m)
        }
    }
    private static func print(_ cg: CGImage, _ m: (a: Double, b: Double, c: Double, d: Double)) -> Print? {
        var out: CVPixelBuffer?
        guard CVPixelBufferCreate(nil, 112, 112, kCVPixelFormatType_32BGRA, [kCVPixelBufferCGBitmapContextCompatibilityKey: true] as CFDictionary, &out) == kCVReturnSuccess, let px = out else { return nil }
        CVPixelBufferLockBaseAddress(px, [])
        let ctx = CGContext(data: CVPixelBufferGetBaseAddress(px), width: 112, height: 112, bitsPerComponent: 8, bytesPerRow: CVPixelBufferGetBytesPerRow(px), space: CGColorSpace(name: CGColorSpace.sRGB)!,
                            bitmapInfo: CGImageAlphaInfo.noneSkipFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        if let ctx {
            ctx.interpolationQuality = .high
            // both from the top left, then the picture the right way up inside that
            ctx.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: 112))
            ctx.concatenate(CGAffineTransform(a: m.a, b: m.b, c: -m.b, d: m.a, tx: m.c, ty: m.d))
            ctx.concatenate(CGAffineTransform(a: 1, b: 0, c: 0, d: -1, tx: 0, ty: CGFloat(cg.height)))
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: cg.width, height: cg.height))
        }
        CVPixelBufferUnlockBaseAddress(px, [])
        guard ctx != nil, let input = try? MLDictionaryFeatureProvider(dictionary: ["face": MLFeatureValue(pixelBuffer: px)]), let v = try? model?.prediction(from: input).featureValue(for: "print")?.multiArrayValue, v.count == 128 else { return nil }
        let p = (0..<128).map { v[$0].floatValue }, n = p.reduce(0) { $0 + $1 * $1 }.squareRoot()
        return n > 0 ? p.map { $0 / n } : nil
    }
    #endif
}
