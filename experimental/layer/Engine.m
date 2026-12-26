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

static void (*OldKeyWindow)(id, SEL, id);
static void (*OldFail)(id, SEL, id, id);
static void (*OldWelcome)(id, SEL);
static UIInterfaceOrientationMask (*OldOrientations)(id, SEL, UIApplication *, UIWindow *);

// YouTube pauses when another window takes the keyboard focus. Signal's window does that all the time.
static BOOL NoPause(__unused id self, __unused SEL sel) { return NO; }
static void KeyWindowChanged(id self, SEL sel, id note) {
    UIWindow *layer = SLEngine.shared.layerWindow;
    if (OldKeyWindow && (!layer || layer.hidden)) OldKeyWindow(self, sel, note);
}
static void DidFail(id self, SEL sel, id controller, NSError *error) {
    if (OldFail) OldFail(self, sel, controller, error);
    NSString *said = [error isKindOfClass:NSError.class] ? error.localizedDescription : nil;
    dispatch_async(dispatch_get_main_queue(), ^{ if (SLEngine.shared.onFailure) SLEngine.shared.onFailure(said ?: @"YouTube couldn't play this video."); });
}
// Signal's window says itself which ways it turns (its view controller); YouTube's answer is only about YouTube's window.
static UIInterfaceOrientationMask Orientations(id self, SEL sel, UIApplication *app, UIWindow *window) {
    if (window && window == SLEngine.shared.layerWindow) return UIInterfaceOrientationMaskAll;
    return OldOrientations ? OldOrientations(self, sel, app, window) : UIInterfaceOrientationMaskAllButUpsideDown;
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
    double _welcomeSince;
    __weak UIView *_drawn;             // the drawing view that was measured last, and the window it was in
    __weak UIWindow *_drawnIn;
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

- (CGRect)playerRect {
    UIView *v = self.playerView;
    UIWindow *w = self.window;
    if (!v || !w || w.hidden || v.window != w) return CGRectZero;
    for (UIView *up = v; up && up != w; up = up.superview) if (up.hidden || up.alpha < 0.01) return CGRectZero;
    CGRect r = [v convertRect:v.bounds toView:w];
    return isfinite(r.origin.x) && isfinite(r.origin.y) && r.size.width > 40 && r.size.height > 20 ? r : CGRectZero;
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
// A view that belongs to a view controller can only move together with it, so the controller leaves its parent first.
- (BOOL)holdPicture:(UIView *)place {
    UIView *v = self.playerView;
    UIViewController *owner = [self.player isKindOfClass:UIViewController.class] ? self.player : nil, *parent = owner.parentViewController;
    if (!v) return NO;
    @try {
        if (parent) { [owner willMoveToParentViewController:nil]; [owner removeFromParentViewController]; _heldParent = parent; }
        v.hidden = NO;
        [place addSubview:v];
        v.frame = place.bounds;
        [self freshenPicture];
        return YES;
    } @catch (NSException *problem) {
        NSLog(@"Signal: holding the picture failed: %@", problem.reason);
        [self releasePicture:place];
        return NO;
    }
}
- (void)releasePicture:(UIView *)place {
    UIViewController *owner = [self.player isKindOfClass:UIViewController.class] ? self.player : nil, *parent = _heldParent;
    _heldParent = nil;
    @try {
        for (UIView *v in place.subviews.copy) [v removeFromSuperview];
        if (parent && owner && !owner.parentViewController) { [parent addChildViewController:owner]; [owner didMoveToParentViewController:parent]; }
        [self returnPicture];
    } @catch (NSException *problem) { NSLog(@"Signal: giving the picture back failed: %@", problem.reason); }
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
- (BOOL)pageShows { UIView *place = self.picturePlace; return place && place.window && place.window == self.window; }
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
- (NSString *)armPictureInPicture {
    id keeper = Part(Part(self.player, "_playbackController"), "_playerPIPController"), maker = Part(keeper, "_pipController");
    if (!keeper || !maker) return @"no controller";
    if (!Yes(keeper, @"canEnablePictureInPicture")) return @"YouTube says no";
    AVPictureInPictureController *c = Part(maker, "_pictureInPictureController");
    if (![c isKindOfClass:AVPictureInPictureController.class] || Yes(maker, @"contentSourceNeedsRefresh")) {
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
        @"YTWatchLayerViewController": @[@"playerViewController", @"currentWatchController", @"isWatchExpanded", @"isCollapsed", @"isWatchHidden", @"isWatchFullScreen", @"collapseAndDismissWatchWithCompletion:", @"minibarViewControllerDidRequestWatchExpansion"],
        @"YTPlayerViewController": @[@"contentVideoID", @"currentVideoMediaTime", @"currentVideoTotalMediaTime", @"contentVideoMediaTime", @"playerState", @"isPlayingAd", @"isPlaybackFinished", @"isPictureInPictureActive", @"playerView", @"play", @"pause", @"seekToTime:", @"contentPlayerResponse", @"playbackController:didFailWithError:"],
        @"YTMainAppVideoPlayerOverlayViewController": @[@"shouldPauseOnKeyWindowChange", @"handleKeyWindowChangeNotification:"],
        @"YTWatchController": @[@"showSmallScreen"],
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
