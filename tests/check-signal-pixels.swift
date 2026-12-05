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
    func measure(_ rows: Range<Int>, _ columns: Range<Int>, channel: Int) -> Int {
        let otherChannel = 2 - channel
        var matches = 0
        for y in rows {
            for x in columns {
                let i = (y * width + x) * 4
                if rgba[i + channel] > 120 && rgba[i + 1] < 65 && rgba[i + otherChannel] < 65 { matches += 1 }
            }
        }
        return matches * 100 / (rows.count * columns.count)
    }
    let horizontal = (measure(window, red, channel: 0), measure(window, blue, channel: 2))
    // Some Simulator screenshots retain the portrait framebuffer after the app rotates.
    // Require both distinct halves inside the fullscreen region in either hardware orientation.
    guard fullscreen && width < height else { return horizontal }
    let top = Int(Double(height) * 0.17)..<Int(Double(height) * 0.44)
    let bottom = Int(Double(height) * 0.56)..<Int(Double(height) * 0.83)
    let middle = Int(Double(width) * 0.22)..<Int(Double(width) * 0.78)
    let clockwise = (measure(top, middle, channel: 0), measure(bottom, middle, channel: 2))
    let counterclockwise = (measure(bottom, middle, channel: 0), measure(top, middle, channel: 2))
    return [horizontal, clockwise, counterclockwise].max { min($0.0, $0.1) < min($1.0, $1.1) } ?? horizontal
}
print("\(fullscreen ? "Fullscreen" : "Inline") watch pixels: red \(counts.0)%, blue \(counts.1)%")
exit(counts.0 >= 45 && counts.1 >= 45 ? 0 : 1)
