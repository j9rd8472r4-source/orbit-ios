#import "Engine.h"
#import <AVKit/AVKit.h>
#import <objc/message.h>
#import <objc/runtime.h>

@implementation SLState
@end

// ---- asking an object whose class we only know by name. A missing method answers `none`.
static BOOL Has(id o, NSString *name) { return o != nil && [o respondsToSelector:NSSelectorFromString(name)]; }
static id Obj(id o, NSString *name) { return Has(o, name) ? ((id (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name)) : nil; }
static BOOL Yes(id o, NSString *name) { return Has(o, name) && ((BOOL (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name)); }
static double Num(id o, NSString *name) { return Has(o, name) ? ((double (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name)) : 0; }
static NSInteger Int(id o, NSString *name) { return Has(o, name) ? ((NSInteger (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name)) : -1; }
static BOOL Do(id o, NSString *name) {
    if (!Has(o, name)) return NO;
    ((void (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name));
    return YES;
}
static NSString *Text(id o) { return [o isKindOfClass:NSString.class] && [o length] ? o : nil; }
static id Key(id o, NSString *key) {
    @try { return [o valueForKey:key]; } @catch (__unused NSException *e) { return nil; }
}
static BOOL SetKey(id o, id value, NSString *key) {
    if (!o || !value) return NO;
    @try { [o setValue:value forKey:key]; return YES; } @catch (__unused NSException *e) { return NO; }
}

// Replaces a method on a YouTube class and gives back the one that was there.
static IMP Hook(NSString *className, NSString *name, IMP with) {
    Class cls = NSClassFromString(className);
    SEL sel = NSSelectorFromString(name);
    Method m = cls ? class_getInstanceMethod(cls, sel) : NULL;
    if (!m) return NULL;
    IMP old = method_getImplementation(m);
    if (!class_addMethod(cls, sel, with, method_getTypeEncoding(m))) method_setImplementation(class_getInstanceMethod(cls, sel), with);
    return old;
}

@interface SLEngine ()
- (id)player;
@end

static void (*OldKeyWindow)(id, SEL, id);
static void (*OldFail)(id, SEL, id, id);
static void (*OldWelcome)(id, SEL);
static UIInterfaceOrientationMask (*OldOrientations)(id, SEL, UIApplication *, UIWindow *);

// ---- the picture stays where Signal holds it
// While Signal holds YouTube's player view, YouTube still lays out its own hidden page and would put the view back there, or
// give it that page's size. A size or place that isn't Signal's is ignored; a view that was taken comes back before the next
// frame is drawn (the run loop observer in Start).
static BOOL Mine, Moved;
static void (*OldFrame)(id, SEL, CGRect);
static void (*OldBounds)(id, SEL, CGRect);
static void (*OldCenter)(id, SEL, CGPoint);
static void (*OldTransform)(id, SEL, CGAffineTransform);
static void (*OldHidden)(id, SEL, BOOL);
static void (*OldAlpha)(id, SEL, CGFloat);
static void (*OldSuperview)(id, SEL);
static void (*OldSubview)(id, SEL, UIView *);
static BOOL Held(UIView *v) { UIView *place = SLEngine.shared.place; return !Mine && place && v.superview == place; }
static void SetFrame(id self, SEL sel, CGRect r) { if (!Held(self)) OldFrame(self, sel, r); }
static void SetBounds(id self, SEL sel, CGRect r) { if (!Held(self)) OldBounds(self, sel, r); }
static void SetCenter(id self, SEL sel, CGPoint p) { if (!Held(self)) OldCenter(self, sel, p); }
static void SetTransform(id self, SEL sel, CGAffineTransform t) { if (!Held(self)) OldTransform(self, sel, t); }
static void SetHidden(id self, SEL sel, BOOL on) { if (!Held(self)) OldHidden(self, sel, on); }
static void SetAlpha(id self, SEL sel, CGFloat a) { if (!Held(self)) OldAlpha(self, sel, a); }
// YouTube's page can also pin the picture inside this view to a size of its own (that of its small upright page); the picture
// then stays that small in Signal's full screen. YouTube asks for it while the view is being laid out too, so Mine doesn't count.
static void (*OldPin)(id, SEL, CGRect, BOOL, double);
static void (*OldShift)(id, SEL, CGPoint, double, BOOL, double);
static BOOL Placed(UIView *v) { UIView *place = SLEngine.shared.place; return place && v.superview == place; }
static void Pin(id self, SEL sel, CGRect r, BOOL animated, double seconds) { if (!Placed(self)) OldPin(self, sel, r, animated, seconds); }
static void Shift(id self, SEL sel, CGPoint by, double scale, BOOL animated, double seconds) { if (!Placed(self)) OldShift(self, sel, by, scale, animated, seconds); }
static NSString *const PinName = @"setRenderingViewCustomFrame:animated:duration:", *const ShiftName = @"setRenderingViewCustomTranslation:customScale:animated:duration:";
static void Unpin(UIView *v) {
    if (OldPin) OldPin(v, NSSelectorFromString(PinName), CGRectNull, NO, 0);   // no size of its own: it fills the view
    if (OldShift) OldShift(v, NSSelectorFromString(ShiftName), CGPointZero, 1, NO, 0);
}
static void NewSuperview(id self, SEL sel) { if (OldSuperview) OldSuperview(self, sel); if (!Mine) Moved = YES; }
static void NewSubview(id self, SEL sel, UIView *v) { if (OldSubview) OldSubview(self, sel, v); Moved = YES; }
// iOS ends the app when a view controller gets a new parent while its view sits in someone else's page. So when YouTube takes
// its player back, the view leaves Signal's page first; keepPicture fetches both again before the next frame.
static void (*OldAddChild)(id, SEL, UIViewController *);
static void AddChild(id self, SEL sel, UIViewController *child) {
    UIView *place = SLEngine.shared.place;
    if (!Mine && place && child.isViewLoaded && child.view.superview == place) {
        Mine = YES;
        [child.view removeFromSuperview];
        Mine = NO;
        Moved = YES;
    }
    OldAddChild(self, sel, child);
}

// Leaving the app, YouTube stops drawing the video unless picture in picture is already on at that very moment, and nothing
// makes it look again when it comes on a little later: a still picture with the sound going on, until you come back to the
// app. So it looks again as the small window opens, and once more when it's open.
static NSMutableDictionary<NSString *, NSValue *> *OldFloat;
static void Float(id self, SEL sel) {
    void (*old)(id, SEL) = (void (*)(id, SEL))OldFloat[[NSString stringWithFormat:@"%@ %@", NSStringFromClass([self class]), NSStringFromSelector(sel)]].pointerValue;
    if (old) old(self, sel);
    Do(self, @"updateActiveTrackRenderers");
}

// YouTube pauses when another window takes the keyboard focus. Signal's window does that all the time.
static BOOL NoPause(__unused id self, __unused SEL sel) { return NO; }
static void KeyWindowChanged(id self, SEL sel, id note) {
    UIWindow *layer = SLEngine.shared.layerWindow;
    if (OldKeyWindow && (!layer || layer.hidden)) OldKeyWindow(self, sel, note);
}
// An error and the ones it came from, by kind and number only: their texts can hold a video's address.
static NSString *Numbers(NSError *error) {
    NSMutableArray *parts = [NSMutableArray array];
    for (id e = error; [e isKindOfClass:NSError.class] && parts.count < 4; e = ((NSError *)e).userInfo[NSUnderlyingErrorKey]) [parts addObject:[NSString stringWithFormat:@"%@ %ld", ((NSError *)e).domain, (long)((NSError *)e).code]];
    return [parts componentsJoinedByString:@" < "];
}
static void DidFail(id self, SEL sel, id controller, NSError *error) {
    if (OldFail) OldFail(self, sel, controller, error);
    id shown = SLEngine.shared.player;
    if (shown && self != shown) { NSLog(@"Signal: another player of YouTube's failed: %@", Numbers(error)); return; }   // another player of YouTube's (a preview), not the one Signal shows
    NSString *said = [error isKindOfClass:NSError.class] ? error.localizedDescription : nil, *detail = Numbers(error);
    dispatch_async(dispatch_get_main_queue(), ^{ if (SLEngine.shared.onFailure) SLEngine.shared.onFailure(said ?: @"YouTube couldn't play this video.", detail); });
}
// Signal is upright on an iPhone, except its full screen. YouTube's answer only counts while you are in YouTube's app.
static UIInterfaceOrientationMask Orientations(id self, SEL sel, UIApplication *app, UIWindow *window) {
    SLEngine *engine = SLEngine.shared;
    if (engine.layerWindow && UIDevice.currentDevice.userInterfaceIdiom == UIUserInterfaceIdiomPhone) {
        if (window == engine.layerWindow) return engine.landscape ? UIInterfaceOrientationMaskAllButUpsideDown : UIInterfaceOrientationMaskPortrait;
        if (!engine.layerWindow.hidden) return UIInterfaceOrientationMaskPortrait;   // YouTube's page, out of sight, stays upright
    } else if (window && window == engine.layerWindow) return UIInterfaceOrientationMaskAll;
    return OldOrientations ? OldOrientations(self, sel, app, window) : UIInterfaceOrientationMaskAllButUpsideDown;
}

// Every way into YouTube's own full screen (turning the phone, its button, its gestures) asks this first.
static BOOL (*OldMayFill)(id, SEL);
static BOOL MayFill(id self, SEL sel) {
    UIWindow *layer = SLEngine.shared.layerWindow;
    return layer && !layer.hidden ? NO : OldMayFill ? OldMayFill(self, sel) : YES;
}

// Nobody has to be signed in to YouTube's own app here. Without an account it opens a full-screen page ("Welcome to
// YouTube") at every start, and iOS takes everything under a full-screen page off the screen: the video too. So YouTube is
// told that page was already answered, and where it still wants to open it, its own "Use YouTube signed out" is chosen.
static BOOL WelcomeAnswered(__unused id self, __unused SEL sel) { return YES; }
static void Welcome(id self, SEL sel) {
    UIWindow *layer = SLEngine.shared.layerWindow;
    if (layer && layer.hidden) { if (OldWelcome) OldWelcome(self, sel); return; }   // you are in YouTube's app yourself: you may sign in
    dispatch_async(dispatch_get_main_queue(), ^{ Do(self, @"didSelectContinueAsGuest"); });
}

@implementation SLEngine {
    __weak UIViewController *_watch;   // YTWatchLayerViewController: the watch page and its small player
    __weak UIWindow *_window;
    __weak UIViewController *_heldParent;
    BOOL _lent;
    double _welcomeSince;
    __weak UIView *_drawn;             // the drawing view that was measured last, and the window it was in
    __weak UIWindow *_drawnIn;
    __weak id _armed;                  // the picture-in-picture maker that was already asked for its controller, and for which video
    NSString *_armedFor;
}

+ (SLEngine *)shared {
    static SLEngine *it;
    static dispatch_once_t once;
    dispatch_once(&once, ^{ it = [SLEngine new]; });
    return it;
}

// Runs before YouTube starts: settings for the ad blocker, the hooks, then Signal's window as soon as there is a screen.
__attribute__((constructor)) static void Start(void) {
    @autoreleasepool {
        NSUserDefaults *d = NSUserDefaults.standardUserDefaults;
        if ([d integerForKey:@"SignalExperimental.Settings"] < 1) {   // once: later changes in YTKACE's own settings stay
            NSDictionary<NSString *, NSNumber *> *first = @{
                @"Ads.Blocking": @YES, @"Playback.BackgroundAudio": @YES, @"Player.PiP": @YES,
                @"Playback.AutoplayDisabled": @YES,          // Signal picks the next video
                @"Feed.InlinePlaybackDisabled": @YES,        // nothing plays by itself in YouTube's hidden Home
                @"Playback.YouThereDisabled": @YES, @"Overlay.ContinueWatchingDisabled": @YES,
                @"Onboarding.Shown": @YES, @"App.UpdateAlerts": @NO, @"Appearance.LaunchAnimationDisabled": @YES,
            };
            [first enumerateKeysAndObjectsUsingBlock:^(NSString *key, NSNumber *on, __unused BOOL *stop) {
                [d setBool:on.boolValue forKey:[@"YTKACE.Preference." stringByAppendingString:key]];
            }];
            [d setInteger:1 forKey:@"SignalExperimental.Settings"];
        }
        NSString *overlay = @"YTMainAppVideoPlayerOverlayViewController";
        Hook(overlay, @"shouldPauseOnKeyWindowChange", (IMP)NoPause);
        OldKeyWindow = (void (*)(id, SEL, id))Hook(overlay, @"handleKeyWindowChangeNotification:", (IMP)KeyWindowChanged);
        OldFail = (void (*)(id, SEL, id, id))Hook(@"YTPlayerViewController", @"playbackController:didFailWithError:", (IMP)DidFail);
        OldOrientations = (UIInterfaceOrientationMask (*)(id, SEL, UIApplication *, UIWindow *))Hook(@"YTAppDelegate", @"application:supportedInterfaceOrientationsForWindow:", (IMP)Orientations);
        Hook(@"YTSettingsImpl", @"isWelcomeDismissed", (IMP)WelcomeAnswered);
        Hook(@"YTUserDefaults", @"isWelcomeDismissed", (IMP)WelcomeAnswered);
        OldWelcome = (void (*)(id, SEL))Hook(@"YTFirstTimeSignInController", @"presentFirstTimeSignInViewController", (IMP)Welcome);
        OldMayFill = (BOOL (*)(id, SEL))Hook(@"YTWatchLayerViewController", @"canPresentFullScreen", (IMP)MayFill);
        NSString *view = @"YTPlayerView";
        OldFrame = (void (*)(id, SEL, CGRect))Hook(view, @"setFrame:", (IMP)SetFrame);
        OldBounds = (void (*)(id, SEL, CGRect))Hook(view, @"setBounds:", (IMP)SetBounds);
        OldCenter = (void (*)(id, SEL, CGPoint))Hook(view, @"setCenter:", (IMP)SetCenter);
        OldTransform = (void (*)(id, SEL, CGAffineTransform))Hook(view, @"setTransform:", (IMP)SetTransform);
        OldHidden = (void (*)(id, SEL, BOOL))Hook(view, @"setHidden:", (IMP)SetHidden);
        OldAlpha = (void (*)(id, SEL, CGFloat))Hook(view, @"setAlpha:", (IMP)SetAlpha);
        OldPin = (void (*)(id, SEL, CGRect, BOOL, double))Hook(view, PinName, (IMP)Pin);
        OldShift = (void (*)(id, SEL, CGPoint, double, BOOL, double))Hook(view, ShiftName, (IMP)Shift);
        OldSuperview = (void (*)(id, SEL))Hook(view, @"didMoveToSuperview", (IMP)NewSuperview);
        OldSubview = (void (*)(id, SEL, UIView *))Hook(view, @"didAddSubview:", (IMP)NewSubview);
        OldAddChild = (void (*)(id, SEL, UIViewController *))Hook(@"UIViewController", @"addChildViewController:", (IMP)AddChild);
        OldFloat = [NSMutableDictionary dictionary];
        for (NSString *name in @[@"MLHAMQueuePlayer", @"MLHAMMultiPlayer"]) for (NSString *moment in @[@"willStartPictureInPicture", @"didStartPictureInPicture"]) {
            if (![NSClassFromString(name) instancesRespondToSelector:NSSelectorFromString(@"updateActiveTrackRenderers")]) continue;
            IMP old = Hook(name, moment, (IMP)Float);
            if (old) OldFloat[[NSString stringWithFormat:@"%@ %@", name, moment]] = [NSValue valueWithPointer:(const void *)old];
        }
        // just before iOS draws (its own observer has order 2000000)
        CFRunLoopObserverRef eye = CFRunLoopObserverCreateWithHandler(NULL, kCFRunLoopBeforeWaiting | kCFRunLoopExit, true, 1000000, ^(__unused CFRunLoopObserverRef o, __unused CFRunLoopActivity a) {
            if (Moved) { Moved = NO; [SLEngine.shared keepPicture]; }
        });
        CFRunLoopAddObserver(CFRunLoopGetMain(), eye, kCFRunLoopCommonModes);
        // no queue: the answer has to come before the window is drawn, not a moment after
        [NSNotificationCenter.defaultCenter addObserverForName:UIWindowDidBecomeVisibleNotification object:nil queue:nil usingBlock:^(NSNotification *n) {
            Class layer = NSClassFromString(@"SignalLayer");
            SEL covers = NSSelectorFromString(@"covers:");
            if (NSThread.isMainThread && [n.object isKindOfClass:UIWindow.class] && [layer respondsToSelector:covers]) ((void (*)(id, SEL, id))objc_msgSend)(layer, covers, n.object);
        }];
        for (NSNotificationName name in @[UISceneWillEnterForegroundNotification, UISceneDidActivateNotification]) {
            [NSNotificationCenter.defaultCenter addObserverForName:name object:nil queue:NSOperationQueue.mainQueue usingBlock:^(__unused NSNotification *n) {
                Do(NSClassFromString(@"SignalLayer"), @"boot");
            }];
        }
    }
}

- (NSString *)youtubeVersion {
    return [NSBundle.mainBundle objectForInfoDictionaryKey:@"SignalYouTubeVersion"] ?: [NSBundle.mainBundle objectForInfoDictionaryKey:@"CFBundleShortVersionString"] ?: @"";
}

// ---- finding YouTube's window, watch page and player
- (UIWindow *)window {
    if (_window && _window.windowScene) return _window;
    Class main = NSClassFromString(@"YTMainWindow");
    UIWindow *other = nil;
    for (UIScene *scene in UIApplication.sharedApplication.connectedScenes) {
        if (![scene isKindOfClass:UIWindowScene.class]) continue;
        for (UIWindow *w in ((UIWindowScene *)scene).windows) {
            if (w == self.layerWindow) continue;
            if (main && [w isKindOfClass:main]) return _window = w;
            if (!main && !other && w.rootViewController && w.windowLevel == UIWindowLevelNormal) other = w;
        }
    }
    return _window = other;
}

- (UIViewController *)find:(Class)cls {
    if (!cls) return nil;
    NSMutableArray<UIViewController *> *todo = [NSMutableArray array];
    UIViewController *root = self.window.rootViewController;
    if (root) [todo addObject:root];
    for (NSUInteger i = 0; i < todo.count && i < 400; i++) {
        UIViewController *vc = todo[i];
        if ([vc isKindOfClass:cls]) return vc;
        [todo addObjectsFromArray:vc.childViewControllers];
        if (vc.presentedViewController && ![todo containsObject:vc.presentedViewController]) [todo addObject:vc.presentedViewController];
    }
    return nil;
}

- (UIViewController *)watch {
    if (!_watch) _watch = [self find:NSClassFromString(@"YTWatchLayerViewController")];
    return _watch;
}
- (id)player { return Obj(self.watch, @"playerViewController"); }
- (UIView *)playerView {
    id v = Obj(self.player, @"playerView");
    return [v isKindOfClass:UIView.class] ? v : nil;
}

- (SLState *)state {
    SLState *s = [SLState new];
    id watch = self.watch, player = self.player;
    s.hasPlayer = player != nil;
    s.videoID = Text(Obj(player, @"contentVideoID")) ?: Text(Obj(player, @"currentVideoID"));
    s.ad = Yes(player, @"isPlayingAd");
    s.time = Num(player, s.ad ? @"contentVideoMediaTime" : @"currentVideoMediaTime");
    s.total = s.ad ? 0 : Num(player, @"currentVideoTotalMediaTime");
    if (!isfinite(s.time)) s.time = 0;
    if (!isfinite(s.total)) s.total = 0;
    s.playerState = Int(player, @"playerState");
    s.finished = Yes(player, @"isPlaybackFinished") || Yes(player, @"isVideoFinished");
    s.pip = Yes(player, @"isPictureInPictureActive");
    s.expanded = Yes(watch, @"isWatchExpanded");
    s.fullscreen = Yes(watch, @"isWatchFullScreen");
    s.collapsed = Yes(watch, @"isCollapsed");
    s.hiddenWatch = Yes(watch, @"isWatchHidden");
    return s;
}

// YouTube's own place for the picture, on its watch page.
- (UIView *)picturePlace {
    id v = Obj(Obj(self.watch, @"currentWatchViewController"), @"watchView");
    return [v isKindOfClass:UIView.class] && Has(v, @"setPlayerView:") ? v : nil;
}
- (void)returnPicture {
    UIView *v = self.playerView, *place = self.picturePlace;
    if (!v || !place || v.superview == place) return;
    @try { ((void (*)(id, SEL, id))objc_msgSend)(place, NSSelectorFromString(@"setPlayerView:"), v); }
    @catch (NSException *problem) { NSLog(@"Signal: returning the picture failed: %@", problem.reason); }
}
- (void)setPlace:(UIView *)place {
    if (_place == place) return;
    UIView *old = _place;
    _place = place;
    if (old && !place) [self releasePicture:old];
    [self keepPicture];
}
// Called whenever something may have changed; does nothing when everything is as it should be.
- (void)keepPicture {
    UIView *place = self.place, *v = self.playerView;
    if (!place || !v || _lent) return;
    BOOL was = Mine;
    Mine = YES;
    @try {
        if (v.superview != place) {
            // a view that belongs to a view controller can only move together with it, so the controller leaves its parent first
            UIViewController *owner = [self.player isKindOfClass:UIViewController.class] ? self.player : nil, *parent = owner.parentViewController;
            if (parent) { [owner willMoveToParentViewController:nil]; [owner removeFromParentViewController]; _heldParent = parent; }
            for (UIView *old in place.subviews.copy) if (old != v) [old removeFromSuperview];   // the player before this one
            [UIView performWithoutAnimation:^{ [place addSubview:v]; Unpin(v); }];
            _drawn = nil;
        }
        if (v.hidden) v.hidden = NO;
        if (v.alpha < 1) v.alpha = 1;
        CGRect whole = place.bounds;
        if (!CGAffineTransformIsIdentity(v.transform) || !CGRectEqualToRect(v.frame, whole)) [UIView performWithoutAnimation:^{ v.transform = CGAffineTransformIdentity; v.frame = whole; [v setNeedsLayout]; [v layoutIfNeeded]; }];
        [self coverControls:v];
        [self freshenPicture];
    } @catch (NSException *problem) { NSLog(@"Signal: holding the picture failed: %@", problem.reason); }
    @finally { Mine = was; }
}
// Everything on YouTube's player that isn't the video (its buttons, its bar, its captions) gets an empty mask: YouTube goes on
// using it, nothing of it is seen, and taking the mask off brings it back exactly as it was.
static NSString *const Unseen = @"signal.unseen";
- (void)coverControls:(UIView *)v {
    UIView *drawing = self.drawingView;
    for (UIView *part in v.subviews) {
        BOOL video = !drawing || [drawing isDescendantOfView:part], cover = !video && !_lent && !self.showsOwnControls && self.place;
        BOOL covered = [part.layer.mask.name isEqual:Unseen];
        if (cover && !covered) { CALayer *none = [CALayer layer]; none.name = Unseen; part.layer.mask = none; }
        else if (!cover && covered) part.layer.mask = nil;
    }
}
- (void)setShowsOwnControls:(BOOL)on { _showsOwnControls = on; if (self.playerView) [self coverControls:self.playerView]; }
- (void)releasePicture:(UIView *)place {
    UIView *view = self.playerView;
    UIViewController *owner = [self.player isKindOfClass:UIViewController.class] ? self.player : nil, *parent = _heldParent;
    _heldParent = nil;
    BOOL was = Mine;
    Mine = YES;
    @try {
        for (UIView *v in place.subviews.copy) [v removeFromSuperview];
        if (parent && owner && !owner.parentViewController) { [parent addChildViewController:owner]; [owner didMoveToParentViewController:parent]; }
        [self returnPicture];
        if (view) [self coverControls:view];
        _drawn = nil;
        [self.picturePlace setNeedsLayout];
    } @catch (NSException *problem) { NSLog(@"Signal: giving the picture back failed: %@", problem.reason); }
    @finally { Mine = was; }
}
- (void)lendPicture:(BOOL)on {
    if (on == _lent) return;
    _lent = on;
    if (on && self.place) [self releasePicture:self.place]; else [self keepPicture];
}
// The view YouTube draws the video in. YouTube can wrap it (to crop black edges); the inner one does the drawing.
- (UIView *)drawingView {
    UIView *v = Obj(self.playerView, @"renderingView"), *inner = Obj(v, @"SBDLSampleBufferRenderingView");
    if ([inner isKindOfClass:UIView.class]) return inner;
    return [v isKindOfClass:UIView.class] ? v : nil;
}
// That view measures its picture by the window it is in, once. Measured in no window the picture is 0x0, and nothing makes
// it measure again: sound, but black until the phone is turned. So it measures again for each new view and each new window.
- (void)freshenPicture {
    UIView *v = self.drawingView, *player = self.playerView;
    if (!v.window || (v == _drawn && v.window == _drawnIn)) return;
    if (player.bounds.size.width < 1) return;
    [player setNeedsLayout]; [player layoutIfNeeded];
    for (UIView *up = v; up && up != player; up = up.superview) [up setNeedsLayout];
    [player layoutIfNeeded]; [v layoutIfNeeded];
    if (v.bounds.size.width < 1) return;
    _drawn = v; _drawnIn = v.window;
}
- (NSString *)drawingStory {
    UIView *v = self.drawingView;
    if (!v) return @"no drawing view";
    NSMutableArray *sizes = [NSMutableArray array];
    for (CALayer *l in v.layer.sublayers) if (sizes.count < 3) [sizes addObject:[NSString stringWithFormat:@"%@ %.0fx%.0f", NSStringFromClass(l.class), l.frame.size.width, l.frame.size.height]];
    UIWindow *w = v.window;
    return [NSString stringWithFormat:@"%@ %.0fx%.0f [%@] in %@, ready %d", NSStringFromClass(v.class), v.bounds.size.width, v.bounds.size.height, [sizes componentsJoinedByString:@", "],
            !w ? @"no window" : w == self.window ? @"YouTube's window" : @"Signal's window", Yes(self.playerView, @"readyForDisplay")];
}
- (BOOL)pictureReady { return Yes(self.playerView, @"readyForDisplay"); }
// Where the picture is right now, in words, for Player checks: every view above it, and what is on top of it.
- (NSString *)pictureStory {
    UIView *v = self.playerView;
    UIWindow *w = self.window;
    if (!v) return @"no player view";
    NSMutableArray *parts = [NSMutableArray array];
    for (UIView *up = v; up && parts.count < 14; up = up.superview) {
        CGRect f = up.frame;
        [parts addObject:[NSString stringWithFormat:@"%@ %.0f,%.0f %.0fx%.0f%@%@", NSStringFromClass(up.class), f.origin.x, f.origin.y, f.size.width, f.size.height,
                          up.hidden ? @" hidden" : @"", up.alpha < 0.99 ? [NSString stringWithFormat:@" alpha %.2f", up.alpha] : @""]];
    }
    NSString *story = [parts componentsJoinedByString:@" < "];
    if (!v.window) story = [story stringByAppendingString:@"; in no window"];
    else if (v.window != w) story = [story stringByAppendingFormat:@"; in another window (level %.0f)", v.window.windowLevel];
    else {
        CGRect r = [v convertRect:v.bounds toView:w];
        UIView *top = [w hitTest:CGPointMake(CGRectGetMidX(r), CGRectGetMidY(r)) withEvent:nil];
        story = [story stringByAppendingFormat:@"; on top %@%@", top ? NSStringFromClass(top.class) : @"nothing", top && ![top isDescendantOfView:v] ? @" (not the player)" : @""];
    }
    UIView *drawing = Obj(v, @"renderingView"), *place = self.picturePlace;
    if ([drawing isKindOfClass:UIView.class]) story = [story stringByAppendingFormat:@"; draws in %@ %.0fx%.0f%@", NSStringFromClass(drawing.class), drawing.bounds.size.width, drawing.bounds.size.height, drawing.superview ? @"" : @" (loose)"];
    else story = [story stringByAppendingString:@"; no drawing view"];
    return [story stringByAppendingFormat:@"; ready %d; page %@%@", Yes(v, @"readyForDisplay"), place ? NSStringFromClass(place.class) : @"none", place && !place.window ? @" (in no window)" : @""];
}

// ---- telling it what to do
static BOOL IsVideo(NSString *s) {
    return [s rangeOfString:@"^[A-Za-z0-9_-]{11}$" options:NSRegularExpressionSearch].location != NSNotFound;
}

- (BOOL)open:(NSString *)videoID start:(double)seconds {
    if (!IsVideo(videoID)) return NO;
    UIViewController *root = self.window.rootViewController;
    Class event = NSClassFromString(@"YTCommandResponderEvent");
    SEL make = NSSelectorFromString(@"eventWithCommand:fromView:displayTitle:firstResponder:");
    id command = Obj(NSClassFromString(@"YTICommand"), @"message"), endpoint = Obj(NSClassFromString(@"YTIWatchEndpoint"), @"message");
    if (!root || ![event respondsToSelector:make] || !SetKey(endpoint, videoID, @"videoId")) return NO;
    if (seconds >= 1) SetKey(endpoint, @((NSInteger)seconds), @"startTimeSeconds");
    if (!SetKey(command, endpoint, @"watchEndpoint")) return NO;
    // the event travels up YouTube's own responder chain, which its app-level controller belongs to
    UIViewController *from = [self find:NSClassFromString(@"YTAppViewController")] ?: root;
    @try {
        id e = ((id (*)(id, SEL, id, id, id, id))objc_msgSend)(event, make, command, from.viewIfLoaded ?: root.view, nil, from);
        return Do(e, @"send");
    } @catch (NSException *problem) {
        NSLog(@"Signal: opening failed: %@", problem.reason);
        return NO;
    }
}

- (BOOL)openByLink:(NSString *)videoID start:(double)seconds {
    if (!IsVideo(videoID)) return NO;
    NSURL *url = [NSURL URLWithString:[NSString stringWithFormat:@"youtube://www.youtube.com/watch?v=%@&t=%ld", videoID, (long)MAX(0, seconds)]];
    id app = UIApplication.sharedApplication.delegate;
    SEL old = NSSelectorFromString(@"application:openURL:sourceApplication:annotation:");
    @try {
        if ([app respondsToSelector:old]) return ((BOOL (*)(id, SEL, id, id, id, id))objc_msgSend)(app, old, UIApplication.sharedApplication, url, nil, nil);
        if ([app respondsToSelector:@selector(application:openURL:options:)]) return [app application:UIApplication.sharedApplication openURL:url options:@{}];
    } @catch (NSException *problem) { NSLog(@"Signal: opening by link failed: %@", problem.reason); }
    return NO;
}

static id Part(id o, const char *name) {
    Ivar v = o ? class_getInstanceVariable(object_getClass(o), name) : NULL;
    const char *type = v ? ivar_getTypeEncoding(v) : NULL;
    return type && type[0] == '@' ? object_getIvar(o, v) : nil;
}
// YouTube makes its picture-in-picture controller when the player changes state, and only if it thinks this account may
// have one. This makes sure it is there and may start by itself; YTKACE's "only with the button" setting still wins.
- (NSString *)armPictureInPicture:(BOOL)leaving {
    id keeper = Part(Part(self.player, "_playbackController"), "_playerPIPController"), maker = Part(keeper, "_pipController");
    if (!keeper || !maker) return @"no controller";
    if (!Yes(keeper, @"canEnablePictureInPicture")) return @"YouTube says no";
    NSString *video = Text(Obj(self.player, @"contentVideoID")) ?: @"";
    AVPictureInPictureController *c = Part(maker, "_pictureInPictureController");
    if ((![c isKindOfClass:AVPictureInPictureController.class] || Yes(maker, @"contentSourceNeedsRefresh")) && (leaving || _armed != maker || ![video isEqual:_armedFor])) {
        _armed = maker; _armedFor = video;
        @try { Do(maker, @"activatePiPController"); } @catch (NSException *problem) { return problem.reason ?: @"failed"; }
        c = Part(maker, "_pictureInPictureController");
    }
    if (![c isKindOfClass:AVPictureInPictureController.class]) return @"not made";
    if (!c.canStartPictureInPictureAutomaticallyFromInline) c.canStartPictureInPictureAutomaticallyFromInline = YES;
    return c.pictureInPictureActive ? @"active" : c.pictureInPicturePossible ? @"ready" : @"not possible";
}

- (void)play { Do(self.player, @"play"); }
- (void)pause { Do(self.player, @"pause"); }
- (void)seek:(double)seconds {
    id p = self.player;
    if (Has(p, @"seekToTime:") && isfinite(seconds)) ((void (*)(id, SEL, double))objc_msgSend)(p, NSSelectorFromString(@"seekToTime:"), MAX(0, seconds));
}
- (void)setSpeed:(float)rate {
    id p = self.player;
    SEL set = NSSelectorFromString(@"setPlaybackRate:");   // YouTube keeps it within what the video allows
    if ([p respondsToSelector:set]) ((void (*)(id, SEL, float))objc_msgSend)(p, set, rate);
}

// ---- the video itself
static int Whole(id o, NSString *name) { return Has(o, name) ? ((int (*)(id, SEL))objc_msgSend)(o, NSSelectorFromString(name)) : 0; }
static NSArray *List(id o) { return [o isKindOfClass:NSArray.class] ? o : @[]; }
- (id)video { return Obj(self.player, @"activeVideo"); }
- (CGSize)pictureSize {
    id v = self.video;
    double a = Num(v, @"currentAspectRatio");
    if (isfinite(a) && a > 0.1) return CGSizeMake(1000 * a, 1000);
    id f = Obj(v, @"selectedVideoFormat");
    return CGSizeMake(Whole(f, @"width"), Whole(f, @"height"));
}
- (NSArray *)formats { return List(Obj(self.video, @"selectableVideoFormats")); }
- (double)playingHeight { return Whole(Obj(self.video, @"selectedVideoFormat"), @"singleDimensionResolution"); }
- (NSArray<NSNumber *> *)qualities {
    NSMutableSet *all = [NSMutableSet set];
    for (id f in self.formats) { int h = Whole(f, @"singleDimensionResolution"); if (h > 0) [all addObject:@(h)]; }
    return [all.allObjects sortedArrayUsingDescriptors:@[[NSSortDescriptor sortDescriptorWithKey:@"self" ascending:NO]]];
}
// The way YouTube's own quality menu does it. A video without this height gets the next one down.
- (void)setQuality:(NSInteger)height {
    id p = self.player, limit = nil;
    SEL set = NSSelectorFromString(@"setVideoFormatConstraint:"), make = NSSelectorFromString(@"initWithVideoQualitySetting:formatSelectionReason:qualityLabel:");
    if (![p respondsToSelector:set]) return;
    if (height > 0) {
        id best = nil;
        for (id f in self.formats) {
            int h = Whole(f, @"singleDimensionResolution"), now = Whole(best, @"singleDimensionResolution");
            if (h <= height && Text(Obj(f, @"qualityLabel")) && (h > now || (h == now && Num(f, @"FPS") > Num(best, @"FPS")))) best = f;
        }
        id raw = [NSClassFromString(@"MLQuickMenuVideoQualitySettingFormatConstraint") alloc];
        if (!best || ![raw respondsToSelector:make]) return;
        limit = ((id (*)(id, SEL, int, NSInteger, id))objc_msgSend)(raw, make, 3, 2, Obj(best, @"qualityLabel"));
    }
    @try { ((void (*)(id, SEL, id))objc_msgSend)(p, set, limit); }
    @catch (NSException *problem) { NSLog(@"Signal: choosing the quality failed: %@", problem.reason); }
}
static NSString *Words(id o) {
    NSString *simple = Text(Key(o, @"simpleText"));
    if (simple) return simple;
    NSMutableString *all = [NSMutableString string];
    for (id run in List(Key(o, @"runsArray"))) [all appendString:Text(Key(run, @"text")) ?: @""];
    return all;
}
- (NSDictionary<NSString *, id> *)videoExtras {
    id answer = Obj(Obj(self.player, @"contentPlayerResponse"), @"playerData");
    if (!answer) return nil;
    NSMutableDictionary *out = [NSMutableDictionary dictionary];
    NSString *spec = Text(Key(Key(Key(answer, @"storyboards"), @"playerStoryboardSpecRenderer"), @"spec"));
    if (spec) out[@"storyboards"] = @{ @"playerStoryboardSpecRenderer": @{ @"spec": spec } };
    id list = Key(Key(answer, @"captions"), @"playerCaptionsTracklistRenderer");
    NSMutableArray *tracks = [NSMutableArray array], *langs = [NSMutableArray array];
    for (id t in List(Key(list, @"captionTracksArray"))) {
        NSString *url = Text(Key(t, @"baseURL"));
        if (url) [tracks addObject:@{ @"baseUrl": url, @"languageCode": Text(Key(t, @"languageCode")) ?: @"", @"name": @{ @"simpleText": Words(Key(t, @"name")) }, @"kind": Text(Key(t, @"kind")) ?: @"", @"isTranslatable": @([Key(t, @"isTranslatable") boolValue]) }];
    }
    for (id l in List(Key(list, @"translationLanguagesArray"))) {
        NSString *code = Text(Key(l, @"languageCode"));
        if (code) [langs addObject:@{ @"languageCode": code, @"languageName": @{ @"simpleText": Words(Key(l, @"languageName")) } }];
    }
    if (tracks.count) out[@"captions"] = @{ @"playerCaptionsTracklistRenderer": @{ @"captionTracks": tracks, @"translationLanguages": langs } };
    return out;
}

- (void)closeWatch {
    [self pause];
    id w = self.watch;
    if (Yes(w, @"isWatchFullScreen")) [self leaveFullscreen];
    SEL away = NSSelectorFromString(@"collapseAndDismissWatchWithCompletion:");
    if ([w respondsToSelector:away]) ((void (*)(id, SEL, id))objc_msgSend)(w, away, ^{});
}
- (void)expandWatch { Do(self.watch, @"minibarViewControllerDidRequestWatchExpansion"); }
- (void)leaveFullscreen { Do(Obj(self.watch, @"currentWatchController"), @"showSmallScreen"); }

- (UIViewController *)welcome {
    Class page = NSClassFromString(@"YTFirstTimeSignInViewController");
    if (page) for (UIViewController *vc = self.window.rootViewController.presentedViewController; vc; vc = vc.presentedViewController) {
        if ([vc isKindOfClass:page]) return vc;
        for (UIViewController *child in vc.childViewControllers) if ([child isKindOfClass:page]) return child;
    }
    return nil;
}
- (void)closeWelcome {
    UIViewController *page = self.welcome;
    double now = CACurrentMediaTime();
    if (!page) { _welcomeSince = 0; return; }
    if (page.isBeingPresented || page.isBeingDismissed) return;
    if (!_welcomeSince) _welcomeSince = now;
    if (now - _welcomeSince > 3) { [page.presentingViewController dismissViewControllerAnimated:NO completion:nil]; _welcomeSince = now; return; }
    @try { Do(Obj(page, @"delegate"), @"didSelectContinueAsGuest"); }   // answers once, whatever the number of calls
    @catch (NSException *problem) { NSLog(@"Signal: closing the welcome page failed: %@", problem.reason); }
}

- (id)sheet {
    for (NSString *name in @[@"YTDefaultSheetController", @"YTActionSheetController"]) {
        id sheet = Obj(NSClassFromString(name), [name isEqualToString:@"YTDefaultSheetController"] ? @"displayedSheetController" : @"displayedActionSheetController");
        if (sheet && Yes(sheet, @"isPresented")) return sheet;
    }
    for (UIViewController *vc = self.window.rootViewController; vc; vc = vc.presentedViewController) {
        // YouTube's full screen is a presented controller too; that isn't a menu
        if (vc.presentedViewController && !vc.presentedViewController.isBeingDismissed && !Yes(self.watch, @"isPresentedViewControllerFullscreenController")) return vc.presentedViewController;
    }
    return nil;
}

- (NSDictionary<NSString *, id> *)videoDetails {
    id details = Key(Obj(Obj(self.player, @"contentPlayerResponse"), @"playerData"), @"videoDetails");
    if (!details) return nil;
    NSMutableDictionary *d = [NSMutableDictionary dictionary];
    d[@"title"] = Text(Key(details, @"title"));
    d[@"channel"] = Text(Key(details, @"author"));
    d[@"channelId"] = Text(Key(details, @"channelId"));
    double total = Num(self.player, @"currentVideoTotalMediaTime");
    if (isfinite(total) && total > 0) d[@"duration"] = @(round(total));
    return d;
}

- (NSArray<NSDictionary<NSString *, id> *> *)checks {
    NSMutableArray *out = [NSMutableArray array];
    void (^add)(NSString *, BOOL) = ^(NSString *name, BOOL ok) { [out addObject:@{ @"name": name, @"ok": @(ok) }]; };
    NSDictionary<NSString *, NSArray<NSString *> *> *needs = @{
        @"YTWatchLayerViewController": @[@"playerViewController", @"currentWatchController", @"isWatchExpanded", @"isCollapsed", @"isWatchHidden", @"isWatchFullScreen", @"collapseAndDismissWatchWithCompletion:", @"minibarViewControllerDidRequestWatchExpansion", @"canPresentFullScreen"],
        @"YTPlayerViewController": @[@"contentVideoID", @"currentVideoMediaTime", @"currentVideoTotalMediaTime", @"contentVideoMediaTime", @"playerState", @"isPlayingAd", @"isPlaybackFinished", @"isPictureInPictureActive", @"playerView", @"play", @"pause", @"seekToTime:", @"contentPlayerResponse", @"activeVideo", @"setPlaybackRate:", @"setVideoFormatConstraint:", @"playbackController:didFailWithError:"],
        @"YTMainAppVideoPlayerOverlayViewController": @[@"shouldPauseOnKeyWindowChange", @"handleKeyWindowChangeNotification:"],
        @"YTWatchController": @[@"showSmallScreen"],
        @"YTPlayerView": @[@"renderingView", @"overlayView", PinName, ShiftName], @"MLQuickMenuVideoQualitySettingFormatConstraint": @[@"initWithVideoQualitySetting:formatSelectionReason:qualityLabel:"],
        @"MLHAMQueuePlayer": @[@"didStartPictureInPicture", @"updateActiveTrackRenderers"],
        @"YTMainWindow": @[],
        @"YTSettingsImpl": @[@"isWelcomeDismissed"], @"YTFirstTimeSignInController": @[@"presentFirstTimeSignInViewController", @"didSelectContinueAsGuest"], @"YTICommand": @[], @"YTIWatchEndpoint": @[],
        @"YTAppDelegate": @[@"application:supportedInterfaceOrientationsForWindow:"],
        @"YTCommandResponderEvent": @[@"send"],
    };
    for (NSString *name in [needs.allKeys sortedArrayUsingSelector:@selector(compare:)]) {
        Class cls = NSClassFromString(name);
        add(name, cls != Nil);
        if (cls) for (NSString *method in needs[name]) add([NSString stringWithFormat:@"%@ %@", name, method], [cls instancesRespondToSelector:NSSelectorFromString(method)]);
    }
    add(@"YTCommandResponderEvent eventWithCommand", [NSClassFromString(@"YTCommandResponderEvent") respondsToSelector:NSSelectorFromString(@"eventWithCommand:fromView:displayTitle:firstResponder:")]);
    add(@"YouTube's window", self.window != nil);
    add(@"YTKACE (ad blocking)", NSClassFromString(@"YTKACEOpenLinkTarget") != Nil);
    return out;
}
@end
