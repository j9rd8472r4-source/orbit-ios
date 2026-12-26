// A stand-in for YouTube's app, for the simulator only: the same class and method names the layer uses, a "player" that is
// a coloured box with a clock, a watch page and a small player. No YouTube code. Driven by tests/run-sim.sh.
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>
#import <QuartzCore/QuartzCore.h>
#import <objc/runtime.h>

@interface YTIWatchEndpoint : NSObject
@property (nonatomic, copy) NSString *videoId; @property (nonatomic) int startTimeSeconds;
@end
@implementation YTIWatchEndpoint
+ (id)message { return [self new]; }
@end
@interface YTICommand : NSObject
@property (nonatomic, strong) YTIWatchEndpoint *watchEndpoint;
@end
@implementation YTICommand
+ (id)message { return [self new]; }
@end

@interface YTMainWindow : UIWindow
@end
@implementation YTMainWindow
@end
// Where the video is drawn, like YouTube's: the picture is measured by the window, and only when the view is laid out
@interface MLHAMSBDLSampleBufferRenderingView : UIView
@property (nonatomic) UIView *picture; @property (nonatomic) CGFloat side;
@end
@implementation MLHAMSBDLSampleBufferRenderingView
- (instancetype)initWithFrame:(CGRect)f { self = [super initWithFrame:f]; self.userInteractionEnabled = NO; self.picture = [UIView new]; self.picture.backgroundColor = UIColor.orangeColor; [self addSubview:self.picture]; return self; }
- (void)layoutSubviews { [super layoutSubviews]; if (self.window) self.side = MAX(self.window.frame.size.width, self.window.frame.size.height); self.picture.frame = CGRectMake(0, 0, self.side ? self.bounds.size.width / 4 : 0, self.side ? 20 : 0); }
@end
@interface YTPlayerView : UIView
@property (nonatomic) MLHAMSBDLSampleBufferRenderingView *renderingView;
@property (nonatomic) UILabel *label; @property (nonatomic) int taps;
@end
@implementation YTPlayerView
- (instancetype)initWithFrame:(CGRect)f {
    self = [super initWithFrame:f];
    self.backgroundColor = [UIColor colorWithRed:0.1 green:0.45 blue:0.9 alpha:1];
    _label = [UILabel new]; _label.textColor = UIColor.whiteColor; _label.numberOfLines = 0; _label.textAlignment = NSTextAlignmentCenter;
    _label.font = [UIFont boldSystemFontOfSize:22]; [self addSubview:_label];
    [self addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(tap)]];
    return self;
}
- (void)tap { self.taps++; NSLog(@"FAKE tapped %d", self.taps); }
- (void)layoutSubviews { [super layoutSubviews]; _label.frame = self.bounds; _renderingView.frame = self.bounds; }
- (void)draw { [_renderingView removeFromSuperview]; _renderingView = [[MLHAMSBDLSampleBufferRenderingView alloc] initWithFrame:self.bounds]; [self insertSubview:_renderingView atIndex:0]; [_renderingView layoutIfNeeded]; }
@end

@interface YTPlayerViewController : UIViewController
@property (nonatomic, copy) NSString *videoID; @property (nonatomic) double t, total; @property (nonatomic) NSInteger st; @property (nonatomic) YTPlayerView *pv; @property (nonatomic) BOOL done;
@end
@implementation YTPlayerViewController
- (void)loadView { self.view = self.pv = [[YTPlayerView alloc] initWithFrame:CGRectZero]; }
- (void)viewDidLoad {
    [super viewDidLoad];
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *x) {
        if (self.st == 3) { self.t += 0.1; if (self.t >= self.total) { self.t = self.total; self.st = 4; self.done = YES; } }
        self.pv.label.text = [NSString stringWithFormat:@"YOUTUBE'S PLAYER\n%@\n%.1f / %.0f", self.videoID, self.t, self.total];
    }];
}
- (void)load:(NSString *)v at:(double)s {
    self.videoID = v; self.t = s; self.total = 600; self.done = NO; self.st = 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 700 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ if ([self.videoID isEqual:v]) { self.st = 3; [self.pv draw]; } });
}
- (NSString *)contentVideoID { return self.videoID; }
- (NSString *)currentVideoID { return self.videoID; }
- (double)currentVideoMediaTime { return self.t; }
- (double)contentVideoMediaTime { return self.t; }
- (double)currentVideoTotalMediaTime { return self.total; }
- (NSInteger)playerState { return self.st; }
- (BOOL)isPlayingAd { return NO; }
- (BOOL)isPlaybackFinished { return self.done; }
- (BOOL)isVideoFinished { return self.done; }
- (BOOL)isPictureInPictureActive { return NO; }
- (YTPlayerView *)playerView { return self.pv; }
- (void)play { self.st = 3; }
- (void)pause { self.st = 2; }
- (void)seekToTime:(double)s { NSLog(@"FAKE moved %@ from %.1f to %.1f", self.videoID, self.t, s); self.t = s; if (s < self.total) self.done = NO; }
- (id)contentPlayerResponse { return nil; }
- (void)playbackController:(id)c didFailWithError:(NSError *)e {}
@end

@interface YTWatchController : NSObject
@property (nonatomic, weak) id watch;
@end
@interface YTWatchView : UIView
@property (nonatomic) BOOL refuses;
@end
@implementation YTWatchView
- (YTWatchView *)watchView { return self; }
- (void)setPlayerView:(UIView *)v { NSLog(@"FAKE picture handed back%@", self.refuses ? @", ignored" : @""); if (!self.refuses) [self addSubview:v]; }
@end
@interface YTWatchLayerViewController : UIViewController
@property (nonatomic) YTPlayerViewController *pvc; @property (nonatomic) BOOL small, gone, full, lost; @property (nonatomic) YTWatchController *wc; @property (nonatomic) YTWatchView *page;
@end
@implementation YTWatchController
- (void)showSmallScreen { [self.watch setFull:NO]; [[self.watch view] setNeedsLayout]; }
@end
@implementation YTWatchLayerViewController
- (void)loadView { self.view = self.page = [YTWatchView new]; }
- (void)viewDidLoad {
    [super viewDidLoad];
    self.gone = YES; self.wc = [YTWatchController new]; self.wc.watch = self;
    self.view.backgroundColor = UIColor.whiteColor;
    UILabel *l = [[UILabel alloc] initWithFrame:CGRectMake(20, 420, 350, 200)];
    l.text = @"YOUTUBE'S WATCH PAGE (must never show inside Signal)"; l.numberOfLines = 0; l.textColor = UIColor.redColor; [self.view addSubview:l];
}
- (YTPlayerViewController *)playerViewController { return self.pvc; }
- (YTWatchController *)currentWatchController { return self.wc; }
- (YTWatchView *)currentWatchViewController { return self.page; }   // answers watchView, all that is asked of it
- (void)viewDidLayoutSubviews {
    [super viewDidLayoutSubviews];
    CGFloat w = self.view.bounds.size.width, top = self.view.safeAreaInsets.top;
    if (self.pvc.view.superview == self.view) self.pvc.view.frame = self.full ? self.view.bounds : self.small ? CGRectMake(w - 190, self.view.bounds.size.height - 200, 180, 101) : CGRectMake(0, top, w, w * 9 / 16);
    self.view.hidden = self.gone;
}
- (void)open:(NSString *)v at:(double)s {
    if (!self.pvc) { self.pvc = [YTPlayerViewController new]; [self addChildViewController:self.pvc]; [self.view addSubview:self.pvc.view]; }
    self.gone = NO; self.small = NO; self.view.hidden = NO; [self.pvc load:v at:s]; [self.view setNeedsLayout];
    // YouTube sometimes plays without its picture on the watch page
    self.lost = [v hasPrefix:@"lost"]; self.page.refuses = [v hasPrefix:@"lostfor"];
    if (self.lost) [self.pvc.view removeFromSuperview];
    else if (!self.pvc.view.superview) [self.view addSubview:self.pvc.view];
}
- (BOOL)isWatchExpanded { return !self.gone && !self.small; }
- (BOOL)isCollapsed { return !self.gone && self.small; }
- (BOOL)isWatchHidden { return self.gone; }
- (BOOL)isWatchFullScreen { return self.full; }
- (BOOL)isPresentedViewControllerFullscreenController { return NO; }
- (void)collapseAndDismissWatchWithCompletion:(void (^)(void))d { self.gone = YES; self.pvc.st = 0; self.pvc.videoID = nil; [self.view setNeedsLayout]; NSLog(@"FAKE dismissed"); if (d) d(); }
- (void)minibarViewControllerDidRequestWatchExpansion { self.small = NO; [self.view setNeedsLayout]; NSLog(@"FAKE expanded"); }
@end

// "Welcome to YouTube": opens over the whole app at every start until it was answered, and takes everything under it off the screen
@interface YTSettingsImpl : NSObject
@end
@implementation YTSettingsImpl
- (BOOL)isWelcomeDismissed { return NO; }
@end
@interface YTFirstTimeSignInViewController : UIViewController
@property (nonatomic, weak) id delegate;
@end
@implementation YTFirstTimeSignInViewController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = UIColor.darkGrayColor;
    UILabel *l = [[UILabel alloc] initWithFrame:CGRectMake(20, 300, 350, 100)]; l.text = @"WELCOME TO YOUTUBE (must never show)"; l.numberOfLines = 0; l.textColor = UIColor.whiteColor; [self.view addSubview:l];
}
@end
@interface YTFirstTimeSignInController : NSObject
@property (nonatomic) UIViewController *root, *page; @property (nonatomic) int guest, opened; @property (nonatomic) BOOL deaf;
@end
@implementation YTFirstTimeSignInController
- (void)open {
    YTFirstTimeSignInViewController *p = [YTFirstTimeSignInViewController new];
    p.delegate = self; p.modalPresentationStyle = UIModalPresentationFullScreen; self.page = p; self.opened++;
    [self.root presentViewController:p animated:YES completion:nil];
}
- (void)presentFirstTimeSignInViewController { [self open]; }
- (void)didSelectContinueAsGuest { if (self.deaf) return; self.guest++; NSLog(@"FAKE signed out chosen"); [self.page.presentingViewController dismissViewControllerAnimated:YES completion:nil]; self.page = nil; }
@end
static YTFirstTimeSignInController *SignIn;

@interface YTAppViewController : UIViewController
@property (nonatomic) YTWatchLayerViewController *watch;
@end
@implementation YTAppViewController
- (void)viewDidLoad {
    [super viewDidLoad];
    self.view.backgroundColor = [UIColor colorWithRed:0.8 green:0 blue:0 alpha:1];
    UILabel *l = [[UILabel alloc] initWithFrame:CGRectMake(20, 200, 350, 100)]; l.text = @"YOUTUBE'S HOME"; l.textColor = UIColor.whiteColor; l.font = [UIFont boldSystemFontOfSize:30]; [self.view addSubview:l];
    self.watch = [YTWatchLayerViewController new]; [self addChildViewController:self.watch]; self.watch.view.frame = self.view.bounds;
    self.watch.view.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight; [self.view addSubview:self.watch.view];
    SignIn = [YTFirstTimeSignInController new]; SignIn.root = self;
    if (![YTSettingsImpl new].isWelcomeDismissed) dispatch_async(dispatch_get_main_queue(), ^{ [SignIn open]; });
}
- (void)dismissViewControllerAnimated:(BOOL)a completion:(void (^)(void))d { if (!SignIn.deaf) [super dismissViewControllerAnimated:a completion:d]; }
@end

@interface YTCommandResponderEvent : NSObject
@property (nonatomic) YTICommand *command;
@end
static YTAppViewController *App;
@implementation YTCommandResponderEvent
+ (id)eventWithCommand:(YTICommand *)c fromView:(UIView *)v displayTitle:(NSString *)t firstResponder:(id)r { YTCommandResponderEvent *e = [self new]; e.command = c; return e; }
- (void)send {
    YTIWatchEndpoint *w = self.command.watchEndpoint;
    NSLog(@"FAKE open %@ at %d, watch page %@, main thread %d", w.videoId, w.startTimeSeconds, App.watch, NSThread.isMainThread);
    @try { [App.watch open:w.videoId at:w.startTimeSeconds]; }
    @catch (NSException *e) { NSLog(@"FAKE xception %@ %@\n%@", e.name, e.reason, [e.callStackSymbols subarrayWithRange:NSMakeRange(0, MIN(14, e.callStackSymbols.count))]); @throw; }
    NSLog(@"FAKE opened: %@ state %ld", App.watch.pvc.videoID, (long)App.watch.pvc.st);
}
@end

@interface YTMainAppVideoPlayerOverlayViewController : UIViewController
@end
@implementation YTMainAppVideoPlayerOverlayViewController
- (BOOL)shouldPauseOnKeyWindowChange { return YES; }
- (void)handleKeyWindowChangeNotification:(id)n {}
@end

@interface YTSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic) UIWindow *window;
@end
@implementation YTSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)s options:(UISceneConnectionOptions *)o {
    self.window = [[YTMainWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = App = [YTAppViewController new];
    [self.window makeKeyAndVisible];
}
@end
@interface YTAppDelegate : UIResponder <UIApplicationDelegate>
@end
// A finger on the small player: the card's own pan handler, with the numbers a real one would give.
@interface FakePan : UIPanGestureRecognizer
@property (nonatomic) UIGestureRecognizerState now; @property (nonatomic) CGPoint by, speed;
@end
@implementation FakePan
- (UIGestureRecognizerState)state { return self.now; }
- (CGPoint)translationInView:(UIView *)v { return self.by; }
- (CGPoint)velocityInView:(UIView *)v { return self.speed; }
@end
static UIView *Card(UIView *v) {
    if ([NSStringFromClass(v.class) hasSuffix:@"MiniCard"]) return v;
    for (UIView *x in v.subviews) { UIView *c = Card(x); if (c) return c; }
    return nil;
}
// where a view of YouTube's window ends up on the screen once that window is moved and scaled
static CGRect OnScreen(UIView *v, UIWindow *w) {
    CGRect r = [v convertRect:v.bounds toView:w]; CGAffineTransform t = w.transform; CGPoint c = CGPointMake(CGRectGetMidX(w.bounds), CGRectGetMidY(w.bounds));
    return CGRectMake(c.x + t.tx + t.a * (r.origin.x - c.x), c.y + t.ty + t.a * (r.origin.y - c.y), r.size.width * t.a, r.size.height * t.a);
}
static BOOL Near(CGRect a, CGRect b) { return fabs(a.origin.x - b.origin.x) < 2 && fabs(a.origin.y - b.origin.y) < 2 && fabs(a.size.width - b.size.width) < 2; }
@implementation YTAppDelegate
- (UIInterfaceOrientationMask)application:(UIApplication *)a supportedInterfaceOrientationsForWindow:(UIWindow *)w { return UIInterfaceOrientationMaskAllButUpsideDown; }
- (BOOL)application:(UIApplication *)a didFinishLaunchingWithOptions:(NSDictionary *)o { [self performSelector:@selector(script) withObject:nil afterDelay:6]; return YES; }

// ---- the test: uses Signal's page like a person would and writes down what is really on the screen
static UIWindow *Find(NSString *cls) {
    for (UIScene *sc in UIApplication.sharedApplication.connectedScenes) for (UIWindow *w in ((UIWindowScene *)sc).windows) if ([NSStringFromClass(w.class) hasSuffix:cls]) return w;
    return nil;
}
static id Below(UIView *v, Class c) {
    if ([v isKindOfClass:c]) return v;
    for (UIView *x in v.subviews) { id r = Below(x, c); if (r) return r; }
    return nil;
}
static int Failed;
static double Began;
static void Note(NSString *s) {
    NSString *f = [NSTemporaryDirectory() stringByAppendingPathComponent:@"result.txt"];
    NSString *old = [NSString stringWithContentsOfFile:f encoding:4 error:nil] ?: @"";
    [[old stringByAppendingFormat:@"%@\n", [s hasPrefix:@"SHOT"] || [s hasPrefix:@"DONE"] ? s : [NSString stringWithFormat:@"%@   (%.1f s)", s, CACurrentMediaTime() - Began]] writeToFile:f atomically:YES encoding:4 error:nil];
}
static void Check(NSString *what, BOOL ok) { if (!ok) Failed++; Note([NSString stringWithFormat:@"%@ %@", ok ? @"ok  " : @"FAIL", what]); }

- (void)js:(NSString *)code then:(void (^)(NSString *))then {
    WKWebView *web = Below(Find(@"LayerWindow"), WKWebView.class);
    if (!web) { then(@"(no page)"); return; }
    [web evaluateJavaScript:[NSString stringWithFormat:@"(() => { try { return String(%@) } catch (e) { return 'ERROR ' + e.message } })()", code]
          completionHandler:^(id v, NSError *e) { then(v ?: e.localizedDescription ?: @"(nothing)"); }];
}
- (void)steps:(NSMutableArray *)all {
    if (!all.count) { Note(Failed ? [NSString stringWithFormat:@"DONE %d failed", Failed] : @"DONE all passed"); return; }
    NSArray *one = all.firstObject;
    if (one.count == 3) {   // a wait: the next step comes when this is so, or after so many seconds
        static double since; double now = CACurrentMediaTime();
        if (!since) since = now;
        if (!((BOOL (^)(void))one[2])() && now - since < [one[0] doubleValue]) {
            dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 250 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ [self steps:all]; });
            return;
        }
        Note([NSString stringWithFormat:@"     waited %.1f s for %@", now - since, one[1]]);
        since = 0; [all removeObjectAtIndex:0]; [self steps:all];
        return;
    }
    [all removeObjectAtIndex:0];
    ((void (^)(void))one[1])();
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)([one[0] doubleValue] * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ [self steps:all]; });
}
- (void)script {
    Began = CACurrentMediaTime();
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{   // says when the app stops answering
        while (YES) {
            dispatch_semaphore_t back = dispatch_semaphore_create(0);
            double at = CACurrentMediaTime();
            dispatch_async(dispatch_get_main_queue(), ^{ dispatch_semaphore_signal(back); });
            if (dispatch_semaphore_wait(back, dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC))) {
                [@"" writeToFile:[NSTemporaryDirectory() stringByAppendingPathComponent:@"stuck"] atomically:YES encoding:4 error:nil];
                dispatch_semaphore_wait(back, DISPATCH_TIME_FOREVER);
                NSLog(@"FAKE didn't answer for %.1f s, until %.1f s", CACurrentMediaTime() - at, CACurrentMediaTime() - Began);
            }
            [NSThread sleepForTimeInterval:0.25];
        }
    });
    NSMutableArray *all = [NSMutableArray array];
    __block UIWindow *layer, *under;
    void (^step)(double, void (^)(void)) = ^(double wait, void (^what)(void)) { [all addObject:@[@(wait), [what copy]]]; };
    // A cloud Mac's page can be many seconds behind (busy taking pictures): wait for the thing itself, not for a fixed time.
    void (^until)(double, NSString *, BOOL (^)(void)) = ^(double most, NSString *what, BOOL (^so)(void)) { [all addObject:@[@(most), what, [so copy]]]; };
    // The picture is taken from outside (run-sim.sh), which says when it has it. Going on before that shows a later step.
    void (^shot)(NSString *) = ^(NSString *name) {
        NSString *taken = [NSTemporaryDirectory() stringByAppendingPathComponent:[@"taken-" stringByAppendingString:name]];
        step(1, ^{ Note([@"SHOT " stringByAppendingString:name]); });
        until(60, [@"the picture " stringByAppendingString:name], ^BOOL { return [NSFileManager.defaultManager fileExistsAtPath:taken]; });
    };
    void (^run)(double, NSString *) = ^(double wait, NSString *code) { step(wait, ^{ double asked = CACurrentMediaTime(); [self js:[NSString stringWithFormat:@"(%@, 1)", code] then:^(NSString *r) { if (CACurrentMediaTime() - asked > 1) Note([NSString stringWithFormat:@"     the page took %.1f s to answer", CACurrentMediaTime() - asked]); if (![r isEqual:@"1"]) Check([@"page code: " stringByAppendingString:r], NO); }]; }); };
    CGPoint (^slot)(void) = ^{ CGFloat w = layer.bounds.size.width; return CGPointMake(w / 2, layer.safeAreaInsets.top + w * 9 / 32); };

    step(1, ^{ layer = Find(@"LayerWindow"); under = Find(@"YTMainWindow"); Check(@"Signal's window is there and has the keyboard focus", layer && !layer.hidden && layer.isKeyWindow); });
    step(1, ^{ [self js:@"[typeof playVideo, window.SIGNAL_LAYER, NATIVE, APP_INFO.version].join()" then:^(NSString *r) { Check([@"Signal's page runs: " stringByAppendingString:r], [r hasPrefix:@"function,true,true"]); }]; });
    step(1, ^{ Check(@"YouTube's welcome page doesn't open at the start", SignIn && !SignIn.opened); });
    shot(@"1-home");
    run(8, @"playVideo({ id: 'aaaaaaaaaaa', title: 'First video', channel: 'Channel', art: null, duration: 600 }, { queue: [{ id: 'bbbbbbbbbbb', title: 'Second video', channel: 'Channel', art: null, duration: 600 }] })");
    void (^plays)(NSString *) = ^(NSString *v) { until(40, [v stringByAppendingString:@" to play"], ^BOOL { return [App.watch.pvc.videoID isEqual:v] && App.watch.pvc.t > 3; }); };
    plays(@"aaaaaaaaaaa");
    step(1, ^{
        Check([NSString stringWithFormat:@"YouTube plays it (%@, state %ld)", App.watch.pvc.videoID, (long)App.watch.pvc.st], [App.watch.pvc.videoID isEqual:@"aaaaaaaaaaa"] && App.watch.pvc.st == 3);
        Check(@"touches in the video box go to YouTube", [layer hitTest:slot() withEvent:nil] == nil && [[under hitTest:[under convertPoint:slot() fromWindow:nil] withEvent:nil] isKindOfClass:YTPlayerView.class]);
        Check(@"touches below it go to Signal", [layer hitTest:CGPointMake(100, 600) withEvent:nil] != nil);
        [self js:@"[VS.v.id, VS.started, VS.playing].join()" then:^(NSString *r) { Check([@"the page knows it started: " stringByAppendingString:r], [r isEqual:@"aaaaaaaaaaa,true,true"]); }];
    });
    shot(@"2-watch");
    run(3, @"orbitVideo({ event: 'minimise' })");
    until(40, @"the small player", ^BOOL { UIView *c = Card(layer); return c && !c.hidden && c.frame.size.width > 100; });
    step(1, ^{ });
    step(1, ^{ CGFloat k = under.transform.a; Check([NSString stringWithFormat:@"small player: scaled to %.2f, still playing", k], k > 0.3 && k < 0.7 && App.watch.pvc.st == 3); });
    shot(@"3-small");
    __block FakePan *pan; __block UIView *card; __block CGRect home;
    void (^move)(UIGestureRecognizerState, CGPoint, CGPoint) = ^(UIGestureRecognizerState st, CGPoint by, CGPoint speed) {
        pan.now = st; pan.by = by; pan.speed = speed;
        [card performSelector:NSSelectorFromString(@"pan:") withObject:pan];
    };
    step(2, ^{
        pan = [FakePan new]; card = Card(layer); home = card.frame;
        move(UIGestureRecognizerStateBegan, CGPointZero, CGPointZero);
        move(UIGestureRecognizerStateChanged, CGPointMake(-90, -210), CGPointZero);
        CGRect f = card.frame, p = OnScreen(App.watch.pvc.view, under);
        Check([NSString stringWithFormat:@"the small player follows the finger at once (%@)", NSStringFromCGRect(f)], Near(f, CGRectOffset(home, -90, -210)));
        Check([NSString stringWithFormat:@"and the picture with it (%@)", NSStringFromCGRect(p)], Near(p, f));
        move(UIGestureRecognizerStateEnded, CGPointMake(-90, -210), CGPointMake(-900, -2400));
    });
    step(1, ^{ CGRect f = card.frame; Check([NSString stringWithFormat:@"a flick up and left puts it in that corner (%@)", NSStringFromCGRect(f)], f.origin.x < 20 && f.origin.y < 120 && f.origin.y > 20 && Near(OnScreen(App.watch.pvc.view, under), f)); });
    shot(@"3-small-moved");
    step(2, ^{ move(UIGestureRecognizerStateBegan, CGPointZero, CGPointZero); move(UIGestureRecognizerStateChanged, CGPointMake(15, 12), CGPointZero); move(UIGestureRecognizerStateEnded, CGPointMake(15, 12), CGPointZero); });
    step(1, ^{ CGRect f = card.frame; Check(@"a small nudge goes back to its corner", f.size.width > 100 && f.origin.x < 20 && f.origin.y < 120); });
    run(3, @"orbitVideo({ event: 'expand' })");
    until(40, @"full size", ^BOOL { return Card(layer).hidden && fabs(under.transform.a - 1) < 0.02; });
    step(4, ^{ Check(@"opened again at full size", fabs(under.transform.a - 1) < 0.02); App.watch.small = YES; [App.watch.view setNeedsLayout]; });
    until(40, @"the small player instead of YouTube's", ^BOOL { return !App.watch.small && !Card(layer).hidden; });
    step(1, ^{ Check(@"YouTube's own shrinking is undone", !App.watch.small); [self js:@"document.documentElement.classList.contains('vmini-on')" then:^(NSString *r) { Check(@"and Signal's small player shows instead", [r isEqual:@"true"]); }]; });
    run(3, @"orbitVideo({ event: 'expand' })");
    step(2, ^{ App.watch.full = YES; [App.watch.view setNeedsLayout]; });
    until(40, @"Signal to step aside", ^BOOL { return layer.hidden; });
    step(1, ^{ Check(@"full screen: Signal steps aside", layer.hidden && CGAffineTransformIsIdentity(under.transform)); });
    shot(@"4-full-screen");
    step(2, ^{ App.watch.full = NO; [App.watch.view setNeedsLayout]; });
    until(40, @"Signal to come back", ^BOOL { return !layer.hidden; });
    step(1, ^{ Check(@"and comes back", !layer.hidden && layer.isKeyWindow); });
    step(1, ^{ Check([@"still the first video: " stringByAppendingString:App.watch.pvc.videoID ?: @"none"], [App.watch.pvc.videoID isEqual:@"aaaaaaaaaaa"]); [App.watch.pvc seekToTime:App.watch.pvc.total - 2]; });
    until(30, @"the next video", ^BOOL { return [App.watch.pvc.videoID isEqual:@"bbbbbbbbbbb"] && App.watch.pvc.st == 3 && App.watch.pvc.t > 3; });
    step(8, ^{ Check([@"the next in the list started by itself: " stringByAppendingString:App.watch.pvc.videoID ?: @"none"], [App.watch.pvc.videoID isEqual:@"bbbbbbbbbbb"] && App.watch.pvc.st == 3); [App.watch open:@"ccccccccccc" at:0]; });
    plays(@"ccccccccccc");
    step(1, ^{ Check(@"a video YouTube chose isn't started again", App.watch.pvc.t > 4); [self js:@"[VS.v.id, VS.started].join()" then:^(NSString *r) { Check([@"and the page follows it: " stringByAppendingString:r], [r isEqual:@"ccccccccccc,true"]); }]; });
    run(6, @"playVideo({ id: 'lostonce123', title: 'Put back', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"lostonce123");
    until(20, @"the picture to be back", ^BOOL { return App.watch.pvc.view.superview == App.watch.page && [layer hitTest:slot() withEvent:nil] == nil; });
    step(1, ^{ UIView *v = App.watch.pvc.view; Check(@"a picture that was nowhere is put back on YouTube's page", v.superview == App.watch.page && [layer hitTest:slot() withEvent:nil] == nil); });
    run(8, @"playVideo({ id: 'lostforgood', title: 'Held', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"lostforgood");
    until(40, @"Signal to hold the picture", ^BOOL { return App.watch.pvc.view.window == layer; });
    step(1, ^{
        UIView *v = App.watch.pvc.view; CGRect r = [v convertRect:v.bounds toView:nil];
        Check([NSString stringWithFormat:@"or Signal shows it itself, in the box (%@)", NSStringFromCGRect(r)], v.window == layer && fabs(r.size.width - layer.bounds.size.width) < 1 && CGRectContainsPoint(r, slot()));
        Check(@"and touches there still reach the player", [layer hitTest:slot() withEvent:nil] == v);
    });
    shot(@"5-held");
    run(3, @"orbitVideo({ event: 'minimise' })");
    until(40, @"the small player", ^BOOL { UIView *c = Card(layer); return c && !c.hidden && c.frame.size.width > 100; });
    step(1, ^{ });
    step(1, ^{ UIView *v = App.watch.pvc.view; CGRect r = [v convertRect:v.bounds toView:nil]; Check([NSString stringWithFormat:@"small too (%@)", NSStringFromCGRect(r)], v.window == layer && r.size.width < 230 && r.size.width > 100); });
    shot(@"5-held-small");
    run(3, @"orbitVideo({ event: 'expand' })");
    // the welcome page opens anyway, and a video is chosen while it is there
    step(2, ^{ [SignIn presentFirstTimeSignInViewController]; });
    step(1, ^{ Check(@"when YouTube wants to open its welcome page, signed out is chosen instead", !SignIn.opened && SignIn.guest == 1); SignIn.deaf = YES; [SignIn open]; });
    BOOL (^drawn)(void) = ^BOOL { return App.watch.pvc.pv.renderingView.picture.frame.size.width > 90; };
    until(20, @"the welcome page", ^BOOL { return App.presentedViewController && !App.view.window; });
    run(2, @"playVideo({ id: 'welcome0001', title: 'Welcome', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"welcome0001");
    until(20, @"Signal to hold the picture", ^BOOL { [layer hitTest:slot() withEvent:nil]; return App.watch.pvc.view.window == layer; });
    step(1, ^{ Check(@"under a welcome page that is open Signal shows the picture itself", App.watch.pvc.view.window == layer && App.watch.pvc.view.bounds.size.width > 300); Check(@"and it is really drawn, not 0x0", drawn()); [layer hitTest:slot() withEvent:nil]; });
    step(1, ^{ Check(@"and touching the video doesn't bring that page up", !layer.hidden); SignIn.deaf = NO; });
    until(20, @"the welcome page to go", ^BOOL { return !App.presentedViewController && App.watch.pvc.view.window == under; });
    step(1, ^{ Check(@"the welcome page is closed and YouTube has its picture back", !App.presentedViewController && App.watch.pvc.view.window == under && !layer.hidden && [layer hitTest:slot() withEvent:nil] == nil); Check(@"drawn there too", drawn()); });
    step(6, ^{ [App.watch open:@"ccccccccccc" at:0]; });
    run(3, @"send('showYouTube')");
    shot(@"5-youtube-by-hand");
    until(40, @"Back to Signal", ^BOOL { return layer.hidden && Find(@"BackWindow") && App.watch.pvc.view.window == under; });
    step(1, ^{
        UIButton *b = Below(Find(@"BackWindow"), UIButton.class);
        Check(@"Back to Signal is there, Signal is not", b && layer.hidden);
        Check(@"YouTube has its picture back", App.watch.pvc.view.window == under && App.watch.pvc.parentViewController == App.watch);
        [b sendActionsForControlEvents:UIControlEventTouchUpInside];
    });
    until(40, @"Signal again", ^BOOL { return !layer.hidden; });
    step(1, ^{ Check(@"Back to Signal works", !layer.hidden); });
    run(3, @"closeWatch(), VS = null, videoLayout(), send('videoClose'), go('vexp')");
    until(40, @"YouTube's watch page to go", ^BOOL { return App.watch.gone; });
    step(1, ^{
        Check(@"closing puts YouTube's watch page away", App.watch.gone && CGAffineTransformIsIdentity(under.transform));
        Check(@"nothing shows through any more", [layer hitTest:slot() withEvent:nil] != nil);
        [self js:@"JSON.stringify(layerReport)" then:^(NSString *r) { Note([@"     report " stringByAppendingString:r]); Check(@"all seven videos in the checks, each with a start time", [r componentsSeparatedByString:@"\"startMs\""].count == 8); }];
    });
    shot(@"6-checks");
    [self whenReady:^{ [self steps:all]; } tries:120];
}
// a cold simulator can take a minute to show its first page
- (void)whenReady:(void (^)(void))go tries:(int)left {
    [self js:@"document.readyState + typeof playVideo" then:^(NSString *r) {
        BOOL ready = [r isEqual:@"completefunction"];
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (ready ? 4 : 1) * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ if (ready || !left) go(); else [self whenReady:go tries:left - 1]; });
    }];
}
@end

int main(int c, char **v) { @autoreleasepool { return UIApplicationMain(c, v, nil, @"YTAppDelegate"); } }
