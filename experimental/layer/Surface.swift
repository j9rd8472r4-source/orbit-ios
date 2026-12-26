import AVFoundation
import UIKit

// The picture inside Signal's player (VideoView's `surface`): YouTube's player view, held on a stage.
// The stage keeps one size while things move and is only scaled, so YouTube lays its picture out once, not on every frame
// of a movement, and it can never end up somewhere else than its box.
final class PlayerSurface: UIView {
    // what VideoView asks of a picture
    final class Picture {
        fileprivate weak var surface: PlayerSurface?
        var videoGravity = AVLayerVideoGravity.resizeAspect { didSet { if videoGravity != oldValue { surface?.setNeedsLayout() } } }
        var videoRect: CGRect { surface?.pictureRect ?? .zero }
    }
    let playerLayer = Picture()
    let stage = UIView()
    // width over height of the video, once known
    var aspect: CGFloat = 16 / 9 { didSet { if abs(aspect - oldValue) > 0.005 { base = .zero; setNeedsLayout() } } }
    private var base = CGSize.zero

    override init(frame: CGRect) {
        super.init(frame: frame)
        playerLayer.surface = self
        clipsToBounds = false
        backgroundColor = .black             // beside or above a picture of another shape: black, never the thumbnail behind
        isUserInteractionEnabled = false     // every touch is Signal's; an ad is the one exception (VideoPlayer)
        stage.backgroundColor = .black
        stage.accessibilityElementsHidden = true
        addSubview(stage)
    }
    required init?(coder: NSCoder) { fatalError("not used") }

    // The video's place in this view: whole inside it, or filling it (Shorts).
    private var pictureRect: CGRect {
        let b = bounds
        guard b.width > 1, b.height > 1 else { return .zero }
        let wide = b.width / b.height > aspect, fill = playerLayer.videoGravity == .resizeAspectFill
        let size = wide == fill ? CGSize(width: b.width, height: b.width / aspect) : CGSize(width: b.height * aspect, height: b.height)
        return CGRect(x: b.midX - size.width / 2, y: b.midY - size.height / 2, width: size.width, height: size.height)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        let r = pictureRect
        guard r.width > 1 else { return }
        if base.width < 1 { resize(r.size) }
        stage.center = CGPoint(x: r.midX, y: r.midY)
        let k = r.width / base.width
        stage.transform = abs(k - 1) < 0.002 ? .identity : CGAffineTransform(scaleX: k, y: k)
    }

    private func resize(_ size: CGSize) {
        UIView.performWithoutAnimation {
            base = CGSize(width: size.width.rounded(), height: size.height.rounded())
            stage.transform = .identity
            stage.bounds = CGRect(origin: .zero, size: base)
            SLEngine.shared.keepPicture()
        }
    }

    // Nothing moves any more: YouTube's view gets its real size for this place. It looks the same; YouTube just knows how big
    // it is shown (it picks the sharpness by that). The small player keeps the size it had, so opening it again is instant.
    func settle(small: Bool) {
        let r = pictureRect
        guard !small, r.width > 1, abs(r.width - base.width) > 1.5 else { return }
        resize(r.size)
        UIView.performWithoutAnimation { setNeedsLayout(); layoutIfNeeded() }
    }
}
