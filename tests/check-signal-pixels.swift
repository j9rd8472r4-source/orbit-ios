import CoreGraphics
import Foundation
import ImageIO

let url = URL(fileURLWithPath: CommandLine.arguments[1])
guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil),
      let space = CGColorSpace(name: CGColorSpace.sRGB) else { exit(2) }
let width = image.width, height = image.height
let fullscreen = CommandLine.arguments.dropFirst(2).first == "fullscreen"
var pixels = [UInt8](repeating: 0, count: width * height * 4)
let counts = pixels.withUnsafeMutableBytes { buffer -> (Int, Int) in
    guard let context = CGContext(data: buffer.baseAddress, width: width, height: height,
                                  bitsPerComponent: 8, bytesPerRow: width * 4, space: space,
                                  bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return (0, 0) }
    context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
    let rgba = buffer.bindMemory(to: UInt8.self)
    let window = fullscreen
        ? Int(Double(height) * 0.41)..<Int(Double(height) * 0.51)
        : Int(Double(height) * 0.135)..<Int(Double(height) * 0.29)
    let red = Int(Double(width) * 0.09)..<Int(Double(width) * 0.43)
    let blue = Int(Double(width) * 0.55)..<Int(Double(width) * 0.82)
    var redCount = 0, blueCount = 0
    for y in window {
        for x in red {
            let i = (y * width + x) * 4
            if rgba[i] > 120 && rgba[i + 1] < 65 && rgba[i + 2] < 65 { redCount += 1 }
        }
        for x in blue {
            let i = (y * width + x) * 4
            if rgba[i + 2] > 120 && rgba[i] < 65 && rgba[i + 1] < 65 { blueCount += 1 }
        }
    }
    return (redCount * 100 / (window.count * red.count), blueCount * 100 / (window.count * blue.count))
}
print("\(fullscreen ? "Fullscreen" : "Inline") watch pixels: red \(counts.0)%, blue \(counts.1)%")
exit(counts.0 >= 45 && counts.1 >= 45 ? 0 : 1)
