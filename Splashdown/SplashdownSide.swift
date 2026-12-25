import UIKit

// Splashdown (Reddit) as a side of the app. Placeholder until its own branch is merged; the names below are what the shell uses.
@MainActor
public final class SplashdownSide {
    public static let shared = SplashdownSide()
    public private(set) lazy var view: UIView = UIView()
    public var soundStarted: (() -> Void)?
    public var openSwitch: ((CGRect) -> Void)?
    public var landscape: ((Bool) -> Void)?
    private init() {}
    public func shown(_ on: Bool) {}
    public func stopSound() {}
}
