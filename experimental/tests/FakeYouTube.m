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
@property (nonatomic) UILabel *label, *buttons; @property (nonatomic) int taps;
@property (nonatomic) UIView *box; @property (nonatomic) CGRect fixed; @property (nonatomic, copy) void (^onLayout)(void);
@end
@implementation YTPlayerView
- (instancetype)initWithFrame:(CGRect)f {
    self = [super initWithFrame:f];
    self.backgroundColor = UIColor.blackColor;
    _fixed = CGRectNull; _box = [UIView new]; _box.clipsToBounds = YES; [self addSubview:_box];
    _buttons = [UILabel new]; _buttons.text = @"YOUTUBE'S BUTTONS (must never show)"; _buttons.numberOfLines = 0; _buttons.textColor = UIColor.redColor; _buttons.userInteractionEnabled = YES; [self addSubview:_buttons];
    _label = [UILabel new]; _label.textColor = UIColor.whiteColor; _label.numberOfLines = 0; _label.textAlignment = NSTextAlignmentCenter;
    _label.font = [UIFont boldSystemFontOfSize:22];
    [self addGestureRecognizer:[[UITapGestureRecognizer alloc] initWithTarget:self action:@selector(tap)]];
    return self;
}
- (void)tap { self.taps++; NSLog(@"FAKE tapped %d", self.taps); }
- (void)layoutSubviews { [super layoutSubviews]; _buttons.frame = CGRectInset(self.bounds, 20, 20); _box.frame = self.bounds; _renderingView.frame = CGRectIsNull(_fixed) ? _box.bounds : _fixed; if (_onLayout) _onLayout(); }
// Like YouTube's: once its page has set a size for the picture, the picture keeps that, whatever size this view gets
- (void)setRenderingViewCustomFrame:(CGRect)r animated:(BOOL)a duration:(double)d { if (CGRectEqualToRect(r, _fixed)) return; _fixed = r; [self setNeedsLayout]; }
- (void)draw { [_renderingView removeFromSuperview]; _renderingView = [[MLHAMSBDLSampleBufferRenderingView alloc] initWithFrame:self.bounds]; _renderingView.backgroundColor = [UIColor colorWithRed:0.1 green:0.45 blue:0.9 alpha:1];
    _label.frame = _renderingView.bounds; _label.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight; [_renderingView addSubview:_label];
    [_box addSubview:_renderingView]; [self setNeedsLayout]; [_renderingView layoutIfNeeded]; }
- (BOOL)readyForDisplay { return _renderingView != nil; }
@end

@class YTPlayerViewController;
@interface FakeVideo : NSObject
@property (nonatomic) double currentAspectRatio;
@end
@implementation FakeVideo
@end
@interface YTPlayerViewController : UIViewController
@property (nonatomic, copy) NSString *videoID; @property (nonatomic) double t, total; @property (nonatomic) NSInteger st; @property (nonatomic) YTPlayerView *pv; @property (nonatomic) BOOL done, ad, floating, dead; @property (nonatomic) float speed;
@end
// A player that breaks: after every jump (ids that begin with "break"), or also by itself soon after each start
static BOOL Stubborn;
static int Broke;
@implementation YTPlayerViewController
- (void)fail {
    if (self.dead || !self.videoID) return;
    self.dead = YES; self.st = 5; self.t = 0; Broke++;
    NSError *under = [NSError errorWithDomain:@"CoreMediaErrorDomain" code:-12927 userInfo:nil];
    NSLog(@"FAKE broke %@", self.videoID);
    [self playbackController:nil didFailWithError:[NSError errorWithDomain:@"com.youtube.ios.player.ErrorDomain" code:7 userInfo:@{ NSLocalizedDescriptionKey: @"Something went wrong", NSUnderlyingErrorKey: under }]];
}
- (void)failAfter:(double)s { NSString *v = self.videoID; dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(s * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{ if ([self.videoID isEqual:v]) [self fail]; }); }
- (void)loadView { self.view = self.pv = [[YTPlayerView alloc] initWithFrame:CGRectZero]; }
- (void)viewDidLoad {
    [super viewDidLoad];
    [NSTimer scheduledTimerWithTimeInterval:0.1 repeats:YES block:^(NSTimer *x) {
        if (self.st == 3) { self.t += 0.1; if (self.t >= self.total) { self.t = self.total; self.st = 4; self.done = YES; } }
        self.pv.label.text = [NSString stringWithFormat:@"YOUTUBE'S PLAYER\n%@\n%.1f / %.0f", self.videoID, self.t, self.total];
    }];
}
- (void)load:(NSString *)v at:(double)s {
    self.videoID = v; self.t = s; self.total = 600; self.done = NO; self.dead = NO; self.st = 1;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 700 * NSEC_PER_MSEC), dispatch_get_main_queue(), ^{ if ([self.videoID isEqual:v]) { self.st = 3; [self.pv draw]; if (Stubborn) [self failAfter:1.5]; } });
}
- (NSString *)contentVideoID { return self.videoID; }
// the shape is in the id: 4:3, square, upright, very wide
- (FakeVideo *)activeVideo {
    FakeVideo *v = [FakeVideo new]; NSString *n = self.videoID;
    v.currentAspectRatio = [n hasPrefix:@"four"] ? 4.0 / 3 : [n hasPrefix:@"square"] ? 1 : [n hasPrefix:@"upright"] || [n hasPrefix:@"short"] ? 9.0 / 16 : [n hasPrefix:@"wide"] ? 2.4 : 16.0 / 9;
    return v;
}
- (NSString *)currentVideoID { return self.videoID; }
- (double)currentVideoMediaTime { return self.t; }
- (double)contentVideoMediaTime { return self.t; }
- (double)currentVideoTotalMediaTime { return self.total; }
- (NSInteger)playerState { return self.st; }
- (BOOL)isPlayingAd { return self.ad; }
- (BOOL)isPlaybackFinished { return self.done; }
- (BOOL)isVideoFinished { return self.done; }
- (BOOL)isPictureInPictureActive { return self.floating; }
- (YTPlayerView *)playerView { return self.pv; }
- (void)play { if (!self.dead) self.st = 3; }
- (void)pause { if (!self.dead) self.st = 2; }
- (void)seekToTime:(double)s { if (s < 0) s = 0; NSLog(@"FAKE moved %@ from %.1f to %.1f", self.videoID, self.t, s); if (self.dead) return; self.t = s; if (s < self.total) self.done = NO; if ([self.videoID hasPrefix:@"break"]) [self failAfter:0.3]; }
- (id)contentPlayerResponse { return nil; }
- (float)currentPlaybackRate { return self.speed; }
- (void)setPlaybackRate:(float)r { self.speed = r; NSLog(@"FAKE speed %.2f", r); }
- (void)playbackController:(id)c didFailWithError:(NSError *)e {}
@end

// The part of YouTube's player that decides whether the video is drawn: it only looks when the app goes to the background.
@interface MLHAMQueuePlayer : NSObject
@property int looked;
@end
@implementation MLHAMQueuePlayer
- (void)willStartPictureInPicture {}
- (void)didStartPictureInPicture {}
- (void)updateActiveTrackRenderers { self.looked++; }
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
@property (nonatomic) YTPlayerViewController *pvc; @property (nonatomic) int taken, turned; @property (nonatomic) BOOL small, gone, full, lost; @property (nonatomic) YTWatchController *wc; @property (nonatomic) YTWatchView *page;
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
    self.pvc.view.frame = self.full ? self.view.bounds : self.small ? CGRectMake(w - 190, self.view.bounds.size.height - 200, 180, 101) : CGRectMake(0, top, w, w * 9 / 16);
    self.view.hidden = self.gone;
    [self fixPicture];
}
// YouTube's page says how big the picture is on it: when it is laid out, and when the player's size changed
- (void)fixPicture { CGFloat w = self.view.bounds.size.width; if (w > 1) [self.pvc.pv setRenderingViewCustomFrame:CGRectMake(0, 0, w, w * 9 / 16) animated:NO duration:0]; }
- (void)open:(NSString *)v at:(double)s {
    if (!self.pvc) { self.pvc = [YTPlayerViewController new]; [self addChildViewController:self.pvc]; [self.view addSubview:self.pvc.view]; __weak typeof(self) me = self; self.pvc.pv.onLayout = ^{ [me fixPicture]; }; }
    self.gone = NO; self.small = NO; self.view.hidden = NO; [self.pvc load:v at:s]; [self.view setNeedsLayout];
    // YouTube sometimes plays without its picture on the watch page
    self.lost = [v hasPrefix:@"lost"]; self.page.refuses = [v hasPrefix:@"lostfor"];
    if (self.lost) [self.pvc.view removeFromSuperview]; else [self takeBack];
}
- (void)takeBack {
    self.taken++;
    if (self.pvc.parentViewController != self) [self addChildViewController:self.pvc];
    [self.view addSubview:self.pvc.view]; [self.view setNeedsLayout]; [self.view layoutIfNeeded];
}
// the phone turned: YouTube goes full screen by itself
- (void)viewWillTransitionToSize:(CGSize)size withTransitionCoordinator:(id<UIViewControllerTransitionCoordinator>)c {
    [super viewWillTransitionToSize:size withTransitionCoordinator:c];
    self.turned++; NSLog(@"FAKE turned to %.0fx%.0f", size.width, size.height);
    self.full = size.width > size.height && self.canPresentFullScreen; if (self.pvc) [self takeBack];
}
- (BOOL)canPresentFullScreen { return YES; }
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

// YouTube's own start screen: over its page from the first moment, and a second one in a window above everything. Each frame of
// the first seconds, the window in front has to be Signal's.
@interface YTStartupWindow : UIWindow
@end
@implementation YTStartupWindow
@end
static BOOL CoveredAtOnce;
static int StartFrames, StartSeen;
static UIWindow *Front(UIWindowScene *scene) {
    UIWindow *front = nil;
    for (UIWindow *w in scene.windows) if (!w.hidden && (!front || w.windowLevel >= front.windowLevel)) front = w;
    return front;
}
static BOOL IsSignals(UIWindow *w) { return [NSStringFromClass(w.class) hasSuffix:@"LayerWindow"]; }

@interface YTSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property (nonatomic) UIWindow *window, *startup;
@property (nonatomic) CADisplayLink *eye;
@end
@implementation YTSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)s options:(UISceneConnectionOptions *)o {
    self.window = [[YTMainWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
    self.window.rootViewController = App = [YTAppViewController new];
    [self.window makeKeyAndVisible];
    CoveredAtOnce = IsSignals(Front((UIWindowScene *)scene));
    self.eye = [CADisplayLink displayLinkWithTarget:self selector:@selector(frame:)];
    [self.eye addToRunLoop:NSRunLoop.mainRunLoop forMode:NSRunLoopCommonModes];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, NSEC_PER_SEC / 2), dispatch_get_main_queue(), ^{
        self.startup = [[YTStartupWindow alloc] initWithWindowScene:(UIWindowScene *)scene];
        self.startup.windowLevel = UIWindowLevelAlert;
        self.startup.backgroundColor = UIColor.redColor;
        self.startup.hidden = NO;
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 2 * NSEC_PER_SEC), dispatch_get_main_queue(), ^{ self.startup.hidden = YES; self.startup = nil; [self.eye invalidate]; });
    });
}
- (void)frame:(__unused CADisplayLink *)l { StartFrames++; if (!IsSignals(Front(self.window.windowScene))) StartSeen++; }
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
static UIView *Named(UIView *v, NSString *end) {
    if ([NSStringFromClass(v.class) hasSuffix:end]) return v;
    for (UIView *x in v.subviews) { UIView *c = Named(x, end); if (c) return c; }
    return nil;
}
static UIButton *Button(UIView *v, NSString *label) {
    if ([v isKindOfClass:UIButton.class] && [v.accessibilityLabel isEqual:label]) return (UIButton *)v;
    for (UIView *x in v.subviews) { UIButton *b = Button(x, label); if (b) return b; }
    return nil;
}
// The way the phone is held; a simulator has no hand to turn it
static UIDeviceOrientation Way = UIDeviceOrientationPortrait;
static UIDeviceOrientation HeldWay(__unused id self, __unused SEL sel) { return Way; }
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
    WKWebView *web = (WKWebView *)Named(Find(@"LayerWindow"), @"PageView");   // the effects on the player are a web view too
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
    // Signal's player, and where the video really is on the screen: the drawing view inside every view and scale around it
    UIView *(^player)(void) = ^{ return Named(layer, @"VideoView"); };
    CGRect (^onScreen)(UIView *) = ^(UIView *v) { return v.window ? [v.window convertRect:[v convertRect:v.bounds toView:nil] toCoordinateSpace:v.window.screen.coordinateSpace] : CGRectNull; };
    CGRect (^video)(void) = ^{ return onScreen(App.watch.pvc.pv.renderingView); };
    CGRect (^slot)(void) = ^{ CGFloat w = layer.bounds.size.width; return CGRectMake(0, layer.safeAreaInsets.top, w, w * 9 / 16); };
    BOOL (^seen)(void) = ^BOOL { UIView *v = App.watch.pvc.pv.renderingView; if (v.window != layer) return NO; for (UIView *up = v; up; up = up.superview) if (up.hidden || up.alpha < 0.5 || up.layer.mask) return NO; return YES; };
    BOOL (^bare)(void) = ^BOOL { return App.watch.pvc.pv.buttons.layer.mask != nil; };
    // Signal owns it all: the picture is seen in this place, nothing of YouTube around it, and YouTube's window was never touched
    void (^whole)(NSString *, CGRect) = ^(NSString *what, CGRect place) {
        CGRect r = video();
        Check([NSString stringWithFormat:@"%@: the picture is exactly there (%@)", what, NSStringFromCGRect(r)], seen() && Near(r, place) && fabs(r.size.height - place.size.height) < 2);
        Check([what stringByAppendingString:@": none of YouTube's buttons, YouTube's window untouched"], bare() && CGAffineTransformIsIdentity(under.transform) && !layer.hidden && [layer hitTest:CGPointMake(200, 200) withEvent:nil]);
    };
    BOOL (^inBox)(void) = ^BOOL { return seen() && Near(video(), slot()); };
    BOOL (^isMini)(void) = ^BOOL { UIView *p = player(); return !p.hidden && p.frame.size.width < 260 && seen() && fabs(video().size.width - p.frame.size.width) < 2; };
    void (^plays)(NSString *) = ^(NSString *v) { until(40, [v stringByAppendingString:@" to play"], ^BOOL { return [App.watch.pvc.videoID isEqual:v] && App.watch.pvc.t > 3; }); };
    void (^press)(double, NSString *) = ^(double wait, NSString *label) { step(wait, ^{ UIButton *b = Button(player(), label); if (!b) Check([@"there is a button " stringByAppendingString:label], NO); [b sendActionsForControlEvents:UIControlEventTouchUpInside]; }); };

    step(1, ^{ layer = Find(@"LayerWindow"); under = Find(@"YTMainWindow"); Check(@"Signal's window is there and has the keyboard focus", layer && !layer.hidden && layer.isKeyWindow); });
    step(1, ^{ [self js:@"[typeof playVideo, window.SIGNAL_LAYER, NATIVE, APP_INFO.version].join()" then:^(NSString *r) { Check([@"Signal's page runs: " stringByAppendingString:r], [r hasPrefix:@"function,true,true"]); }]; });
    step(0, ^{ Check(@"at the start Signal's window is there with YouTube's, before anything is drawn", CoveredAtOnce); });
    step(0, ^{ Check([NSString stringWithFormat:@"YouTube's start screens are never in front (%d of %d frames)", StartSeen, StartFrames], StartFrames > 5 && !StartSeen); });
    step(5, ^{ Check(@"afterwards Signal's window is back at its own height", layer.windowLevel == UIWindowLevelNormal + 1); });
    step(1, ^{ Check(@"YouTube's welcome page doesn't open at the start", SignIn && !SignIn.opened); });
    shot(@"1-home");
    run(0.3, @"playVideo({ id: 'aaaaaaaaaaa', title: 'First video', channel: 'Channel', art: null, duration: 600 }, { queue: [{ id: 'bbbbbbbbbbb', title: 'Second video', channel: 'Channel', art: null, duration: 600 }] })");
    until(20, @"Signal's player", ^BOOL { return player() && !player().hidden; });
    step(1, ^{ Check(@"the player is there before the video is, in its box", Near(player().frame, slot())); });
    plays(@"aaaaaaaaaaa");
    until(20, @"the picture", inBox);
    __block NSString *said = @"";
    void (^page)(NSString *, NSString *, NSString *) = ^(NSString *what, NSString *code, NSString *want) {
        until(20, what, ^BOOL { [self js:code then:^(NSString *r) { said = r; }]; return [said isEqual:want]; });
        step(0, ^{ Check([NSString stringWithFormat:@"%@: %@", what, said], [said isEqual:want]); said = @""; });
    };
    step(1, ^{
        Check([NSString stringWithFormat:@"YouTube plays it (%@, state %ld)", App.watch.pvc.videoID, (long)App.watch.pvc.st], [App.watch.pvc.videoID isEqual:@"aaaaaaaaaaa"] && App.watch.pvc.st == 3);
        whole(@"watch page", slot());
        UIView *hit = [layer hitTest:CGPointMake(120, CGRectGetMidY(slot())) withEvent:nil];
        Check([@"touches on the video are Signal's: " stringByAppendingString:NSStringFromClass(hit.class)], [hit isDescendantOfView:player()] && ![hit isDescendantOfView:App.watch.pvc.pv]);
    });
    page(@"the page knows it started", @"[VS.v.id, VS.started, VS.playing].join()", @"aaaaaaaaaaa,true,true");
    shot(@"2-watch");
    // YouTube lays out its own page again, takes its picture back, shrinks and hides it: nothing of that may show
    step(0.1, ^{ [App.watch takeBack]; App.watch.pvc.view.frame = CGRectMake(150, 500, 100, 50); App.watch.pvc.view.transform = CGAffineTransformMakeScale(0.4, 0.4); });
    step(1, ^{ App.watch.pvc.view.frame = CGRectMake(150, 500, 100, 50); App.watch.pvc.view.alpha = 0; App.watch.pvc.view.hidden = YES; whole(@"YouTube took its picture back", slot()); });
    press(2, @"Play or pause");
    step(1, ^{ Check([NSString stringWithFormat:@"Signal's pause button pauses it (state %ld)", (long)App.watch.pvc.st], App.watch.pvc.st == 2); });
    shot(@"2-paused");
    press(2, @"Play or pause");
    step(1, ^{ Check(@"and plays it again", App.watch.pvc.st == 3); });

    // full screen: Signal's own, on its side, and back into the box
    press(1, @"Full screen");
    until(20, @"full screen", ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return r.size.width > r.size.height && player().bounds.size.width > 700; });
    step(2, ^{ });
    step(1, ^{
        CGRect b = layer.windowScene.coordinateSpace.bounds; CGFloat w = b.size.height * 16 / 9;
        whole(@"full screen", CGRectMake((b.size.width - w) / 2, 0, w, b.size.height));
        Check([NSString stringWithFormat:@"YouTube's page stayed upright (turned %d times, window %@)", App.watch.turned, NSStringFromCGRect(under.bounds)], under.bounds.size.height > under.bounds.size.width);
        Check(@"and may not go full screen itself", !App.watch.canPresentFullScreen && !App.watch.full);
    });
    shot(@"3-full-screen");
    press(0, @"Full screen");
    until(20, @"upright again", ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return r.size.width < r.size.height && inBox(); });
    step(1, ^{ whole(@"back from full screen", slot()); });
    shot(@"3-back");

    // the phone turned, again and again: the picture fills its place each time, also after it came to rest
    void (^turn)(double, UIDeviceOrientation) = ^(double wait, UIDeviceOrientation way) { step(wait, ^{
        Way = way;
        [NSNotificationCenter.defaultCenter postNotificationName:UIDeviceOrientationDidChangeNotification object:UIDevice.currentDevice];
        UIInterfaceOrientationMask side = way == UIDeviceOrientationLandscapeLeft ? UIInterfaceOrientationMaskLandscapeRight : way == UIDeviceOrientationLandscapeRight ? UIInterfaceOrientationMaskLandscapeLeft : UIInterfaceOrientationMaskPortrait;
        [layer.windowScene requestGeometryUpdateWithPreferences:[[UIWindowSceneGeometryPreferencesIOS alloc] initWithInterfaceOrientations:side] errorHandler:^(__unused NSError *e) {}];
    }); };
    void (^rests)(NSString *, BOOL) = ^(NSString *what, BOOL sideways) {
        until(10, what, ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return (r.size.width > r.size.height) == sideways && player().bounds.size.width > 700 == sideways; });
        step(1.5, ^{ });   // YouTube's view gets its real size 0.6 s after the last movement
        step(0, ^{
            CGRect b = layer.windowScene.coordinateSpace.bounds; CGFloat w = b.size.height * 16 / 9;
            whole(what, sideways ? CGRectMake((b.size.width - w) / 2, 0, w, b.size.height) : slot());
        });
    };
    UIDeviceOrientation left = UIDeviceOrientationLandscapeLeft, right = UIDeviceOrientationLandscapeRight, up = UIDeviceOrientationPortrait;
    step(0, ^{ class_replaceMethod(UIDevice.class, @selector(orientation), (IMP)HeldWay, "q@:"); });
    for (int i = 1; i <= 3; i++) {
        turn(0, i % 2 ? left : right); rests([NSString stringWithFormat:@"turned sideways, time %d", i], YES);
        turn(0, up); rests([NSString stringWithFormat:@"turned upright, time %d", i], NO);
    }
    for (NSNumber *gap in @[@0.15, @0.4, @0.8]) {
        for (int i = 0; i < 3; i++) { turn(gap.doubleValue, i % 2 ? right : left); turn(gap.doubleValue, up); }
        rests([NSString stringWithFormat:@"turned six times, %@ s apart, ending upright", gap], NO);
        turn(gap.doubleValue, left); turn(gap.doubleValue, up); turn(0, right);
        rests([NSString stringWithFormat:@"turned three times, %@ s apart, ending sideways", gap], YES);
        turn(0, up); rests(@"and upright", NO);
    }

    // the small player
    run(0, @"orbitVideo({ event: 'minimise' })");
    until(40, @"the small player", isMini);
    __block FakePan *pan; __block CGRect home;
    step(1, ^{ home = player().frame; whole(@"small player", home); Check(@"still playing", App.watch.pvc.st == 3); });
    shot(@"4-small");
    void (^move)(UIGestureRecognizerState, CGPoint, CGPoint) = ^(UIGestureRecognizerState st, CGPoint by, CGPoint speed) {
        pan.now = st; pan.by = by; pan.speed = speed;
        [player() performSelector:NSSelectorFromString(@"drag:") withObject:pan];
    };
    step(1, ^{
        pan = [FakePan new];
        move(UIGestureRecognizerStateBegan, CGPointZero, CGPointZero);
        move(UIGestureRecognizerStateChanged, CGPointMake(-90, -210), CGPointZero);
        whole(@"it follows the finger at once, picture and all", CGRectOffset(home, -90, -210));
        move(UIGestureRecognizerStateEnded, CGPointMake(-90, -210), CGPointMake(-900, -2400));
    });
    step(1, ^{ CGRect f = player().frame; Check([NSString stringWithFormat:@"a flick up and left puts it in that corner (%@)", NSStringFromCGRect(f)], f.origin.x < 20 && f.origin.y < 120 && f.origin.y > 20 && Near(video(), f)); });
    shot(@"4-small-moved");
    step(0, ^{ App.watch.small = YES; [App.watch.view setNeedsLayout]; });
    until(20, @"YouTube's own shrinking to be undone", ^BOOL { return !App.watch.small; });
    step(1, ^{ Check(@"YouTube shrinking its page changes nothing here", isMini() && player().frame.origin.y < 120); });
    // a tap on the small player: it opens at once, the page follows and agrees
    step(0.9, ^{ [player() performSelector:NSSelectorFromString(@"singleTap:") withObject:[UITapGestureRecognizer new]]; Check(@"a tap opens the small player without waiting for the page", Near(player().frame, slot())); });
    until(40, @"full size", inBox);
    step(1.5, ^{ whole(@"opened again", slot()); });

    // an ad that gets through has YouTube's own buttons, which can be pressed; after it everything is Signal's again
    step(1, ^{ App.watch.pvc.ad = YES; });
    step(1, ^{
        UIView *hit = [layer hitTest:CGPointMake(120, CGRectGetMidY(slot())) withEvent:nil];
        Check([@"an ad shows YouTube's own buttons, and they can be pressed: " stringByAppendingString:NSStringFromClass(hit.class)], !bare() && [hit isDescendantOfView:App.watch.pvc.pv]);
        App.watch.pvc.ad = NO;
    });
    step(1, ^{ whole(@"after the ad", slot()); });
    // the floating window, and back
    step(2, ^{ App.watch.pvc.floating = YES; });
    step(0, ^{ MLHAMQueuePlayer *p = [MLHAMQueuePlayer new]; [p willStartPictureInPicture]; [p didStartPictureInPicture]; Check(@"the small window opening makes YouTube draw the video again", p.looked == 2); });
    shot(@"4-floating");
    step(1, ^{ Check(@"the box stays on the page while the video floats", !player().hidden && Near(player().frame, slot())); App.watch.pvc.floating = NO; });
    step(1, ^{ whole(@"back from the floating window", slot()); });

    // the next videos: by itself, and one YouTube chose
    step(1, ^{ [App.watch.pvc seekToTime:App.watch.pvc.total - 2]; });
    until(30, @"the next video", ^BOOL { return [App.watch.pvc.videoID isEqual:@"bbbbbbbbbbb"] && App.watch.pvc.st == 3 && App.watch.pvc.t > 3; });
    step(3, ^{ });
    step(6, ^{ whole(@"the next in the list started by itself", slot()); [App.watch open:@"ccccccccccc" at:0]; });
    plays(@"ccccccccccc");
    until(20, @"the picture", inBox);
    step(1, ^{ Check(@"a video YouTube chose isn't started again", App.watch.pvc.t > 3); whole(@"and it shows", slot()); [self js:@"[VS.v.id, VS.started].join()" then:^(NSString *r) { Check([@"and the page follows it: " stringByAppendingString:r], [r isEqual:@"ccccccccccc,true"]); }]; });
    run(1, @"playVideo({ id: 'lostforgood', title: 'Lost', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"lostforgood");
    until(20, @"the picture", inBox);
    step(1, ^{ whole(@"a picture YouTube has nowhere on its page", slot()); });

    // videos of other shapes: the box takes theirs, the page starts under it, and beside the picture is black, never the thumbnail
    void (^shaped)(NSString *, double, double) = ^(NSString *v, double box, double shape) {
        run(1, [NSString stringWithFormat:@"playVideo({ id: '%@', title: 'Shape', channel: 'Channel', art: null, duration: 600 }, { queue: [] })", v]);
        plays(v);
        CGRect (^frame)(void) = ^{ CGRect r = slot(); r.size.height = r.size.width * box; return r; };
        until(20, @"its shape", ^BOOL { return Near(player().frame, frame()) && fabs(player().frame.size.height - frame().size.height) < 2; });
        step(1, ^{
            CGRect b = frame(), r = video(); CGFloat w = MIN(b.size.width, b.size.height * shape), h = MIN(b.size.height, b.size.width / shape);
            Check([NSString stringWithFormat:@"%@: the box is %@, the picture %@", v, NSStringFromCGRect(player().frame), NSStringFromCGRect(r)],
                  fabs(player().frame.size.height - b.size.height) < 2 && fabs(r.size.width - w) < 2 && fabs(r.size.height - h) < 2 && fabs(CGRectGetMidX(r) - CGRectGetMidX(b)) < 2 && fabs(CGRectGetMidY(r) - CGRectGetMidY(b)) < 2);
            UIView *surface = Named(player(), @"PlayerSurface");
            Check(@"black beside the picture", [surface.backgroundColor isEqual:UIColor.blackColor] && surface.alpha > 0.99);
            [self js:@"Math.round($('.screen:not([hidden]) .whead').getBoundingClientRect().top - $('#vwatch-slot').getBoundingClientRect().bottom)" then:^(NSString *said) { Check([@"the title is right under it: " stringByAppendingString:said], said.intValue >= 0 && said.intValue < 30); }];
        });
        shot([@"7-" stringByAppendingString:[v substringToIndex:4]]);
    };
    shaped(@"fourthree01", 0.75, 4.0 / 3);
    press(1, @"Full screen");
    until(20, @"full screen", ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return r.size.width > r.size.height && player().bounds.size.width > 700; });
    step(3, ^{ });
    step(1, ^{
        CGRect b = layer.windowScene.coordinateSpace.bounds; CGFloat w = b.size.height * 4 / 3;
        whole(@"4:3 in full screen", CGRectMake((b.size.width - w) / 2, 0, w, b.size.height));
        UIView *surface = Named(player(), @"PlayerSurface");
        Check(@"black on both sides, over the thumbnail", [surface.backgroundColor isEqual:UIColor.blackColor] && surface.alpha > 0.99 && surface.bounds.size.width > w + 50);
    });
    shot(@"7-four-full");
    press(0, @"Full screen");
    until(20, @"upright again", ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return r.size.width < r.size.height && fabs(player().frame.size.height - layer.bounds.size.width * 0.75) < 2; });
    run(1, @"orbitVideo({ event: 'minimise' })");
    until(20, @"the small player", ^BOOL { UIView *p = player(); return p.frame.size.width < 260; });
    run(1, @"orbitVideo({ event: 'expand' })");
    until(20, @"full size", ^BOOL { return fabs(player().frame.size.height - layer.bounds.size.width * 0.75) < 2; });
    step(1, ^{ Check(@"4:3 again after the small player", fabs(player().frame.size.height - layer.bounds.size.width * 0.75) < 2); });
    shaped(@"square00001", 1, 1);
    shaped(@"upright0001", 1.25, 9.0 / 16);
    shaped(@"wide0000001", 9.0 / 16, 2.4);

    // YouTube's player breaks after a jump: the video comes back by itself at that spot, without an error
    run(1, @"playVideo({ id: 'breakskip01', title: 'Breaks', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"breakskip01");
    run(0, @"send('videoSeek', { seconds: 300 })");
    until(20, @"the video to come back after a jump", ^BOOL { return Broke == 1 && !App.watch.pvc.dead && App.watch.pvc.st == 3 && App.watch.pvc.t > 301; });
    step(1, ^{ Check([NSString stringWithFormat:@"it plays on from where you jumped to (%.1f, broke %d time)", App.watch.pvc.t, Broke], Broke == 1 && App.watch.pvc.t > 300 && App.watch.pvc.t < 312); whole(@"and it shows", slot()); });
    page(@"the page heard of no error", @"[VS.v.id, !!VS.failed, VS.playing].join()", @"breakskip01,false,true");
    // the error of another player (a preview on YouTube's own page) is none of this video's business
    step(2, ^{ YTPlayerViewController *other = [YTPlayerViewController new]; other.videoID = @"otherplayer"; Broke = 0; [other fail]; });
    page(@"another player breaking changes nothing", @"[!!VS.failed, VS.playing].join()", @"false,true");
    step(0, ^{ Check(@"and the video simply plays on", Broke == 1 && !App.watch.pvc.dead && App.watch.pvc.st == 3); });
    // paused: it waits for you
    press(2, @"Play or pause");
    run(3, @"send('videoSeek', { seconds: 100 })");
    step(0, ^{ Check([NSString stringWithFormat:@"broken while paused, it stays quiet (state %ld)", (long)App.watch.pvc.st], Broke == 2 && App.watch.pvc.st != 3); });
    press(0, @"Play or pause");
    until(20, @"it to play again", ^BOOL { return App.watch.pvc.st == 3 && App.watch.pvc.t > 101; });
    step(1, ^{ Check([NSString stringWithFormat:@"play brings it back at the new spot (%.1f)", App.watch.pvc.t], App.watch.pvc.t > 100 && App.watch.pvc.t < 112); });
    // a player that keeps breaking: one try, then it says so, with the error's numbers; Try again really opens it again
    step(0, ^{ Broke = 0; Stubborn = YES; });
    run(0, @"send('videoSeek', { seconds: 200 })");
    page(@"a player that keeps breaking ends in an error", @"!!VS.failed", @"true");
    step(1, ^{ Check([NSString stringWithFormat:@"after one try (broke %d times)", Broke], Broke == 2); Stubborn = NO; });
    page(@"Details has the error's numbers", @"VS.diag && String(VS.diag.raw).split(';')[0]", @"Something went wrong (com.youtube.ios.player.ErrorDomain 7 < CoreMediaErrorDomain -12927");
    shot(@"8-error");
    run(1, @"playVideo(VS.v, { replace: true, queue: [] })");
    until(20, @"Try again to play it", ^BOOL { return [App.watch.pvc.videoID isEqual:@"breakskip01"] && App.watch.pvc.st == 3 && inBox(); });
    step(1, ^{ whole(@"Try again brings it back", slot()); });

    // the welcome page opens anyway, and a video is chosen while it is there
    step(2, ^{ [SignIn presentFirstTimeSignInViewController]; });
    step(1, ^{ Check(@"when YouTube wants to open its welcome page, signed out is chosen instead", !SignIn.opened && SignIn.guest == 1); SignIn.deaf = YES; [SignIn open]; });
    until(20, @"the welcome page", ^BOOL { return App.presentedViewController && !App.view.window; });
    run(2, @"playVideo({ id: 'welcome0001', title: 'Welcome', channel: 'Channel', art: null, duration: 600 }, { queue: [] })");
    plays(@"welcome0001");
    until(20, @"the picture", inBox);
    step(1, ^{ whole(@"under a welcome page that is open", slot()); Check(@"and it is really drawn, not 0x0", App.watch.pvc.pv.renderingView.picture.frame.size.width > 90); SignIn.deaf = NO; });
    until(20, @"the welcome page to go", ^BOOL { return !App.presentedViewController; });
    step(1, ^{ whole(@"after it closed", slot()); });

    // YouTube's app by hand, and back
    run(3, @"send('showYouTube')");
    shot(@"5-youtube-by-hand");
    until(40, @"YouTube's app", ^BOOL { return layer.hidden && Find(@"BackWindow") && App.watch.pvc.view.window == under; });
    step(1, ^{
        Check(@"YouTube has its picture and its buttons back", App.watch.pvc.view.window == under && App.watch.pvc.parentViewController == App.watch && !bare());
        UIButton *b = Below(Find(@"BackWindow"), UIButton.class);
        Check(@"Back to Signal is there, Signal is not", b && layer.hidden);
        [b sendActionsForControlEvents:UIControlEventTouchUpInside];
    });
    until(40, @"Signal again", ^BOOL { CGRect r = layer.windowScene.coordinateSpace.bounds; return !layer.hidden && r.size.width < r.size.height && inBox(); });
    step(1, ^{ whole(@"back to Signal", slot()); Check(@"and upright", layer.bounds.size.width < layer.bounds.size.height); });
    // a Short: upright, behind the page, which is see-through there
    run(0, @"vNoShorts = true, openShorts([{ id: 'short000001', title: 'A Short', channel: 'Channel', art: null, duration: 20 }], 0)");
    plays(@"short000001");
    until(20, @"the picture", ^BOOL { return seen() && video().size.height > 500; });
    step(1, ^{
        CGRect r = video();
        Check([NSString stringWithFormat:@"a Short fills the screen (%@)", NSStringFromCGRect(r)], seen() && bare() && r.size.height > 500 && r.size.width >= layer.bounds.size.width - 2);
        Check(@"and lies behind the page", ![player().superview isKindOfClass:WKWebView.class]);
    });
    shot(@"5-short");
    step(1, ^{ [App.watch.pvc seekToTime:App.watch.pvc.total - 1]; });
    step(4, ^{ });
    step(0, ^{ Check([NSString stringWithFormat:@"it starts over at its end (%.1f)", App.watch.pvc.t], [App.watch.pvc.videoID isEqual:@"short000001"] && App.watch.pvc.t < 30 && App.watch.pvc.st == 3); });
    run(1, @"switchTab('video')");
    until(20, @"the Short to stop", ^BOOL { return App.watch.gone; });
    step(0, ^{ Check(@"leaving Shorts stops it", App.watch.gone && player().hidden); });
    run(3, @"closeWatch(), VS = null, videoLayout(), send('videoClose'), go('vexp')");
    until(40, @"YouTube's watch page to go", ^BOOL { return App.watch.gone; });
    step(1, ^{
        Check(@"closing puts YouTube's watch page away, and the player", App.watch.gone && player().hidden && CGAffineTransformIsIdentity(under.transform));
        [self js:@"JSON.stringify(layerReport)" then:^(NSString *r) { Note([@"     report " stringByAppendingString:r]); Check(@"all twelve videos in the checks, each with a start time", [r componentsSeparatedByString:@"\"startMs\""].count == 13); }];
    });
    shot(@"6-checks");
    // a tapped thumbnail grows into the player (no such video: only the opening itself)
    run(0, @"send('videoPreparing', { video: { id: 'growgrow001', title: 'Grows', channel: 'Channel', art: null }, generation: 9999, from: { x: 16, y: 420, w: 160, h: 90, r: 12 } })");
    __block BOOL between = NO;
    until(10, @"the player to grow", ^BOOL { CGRect f = player().layer.presentationLayer.frame; if (!player().hidden && f.size.width > 162 && f.size.width < slot().size.width - 2) between = YES; return !player().hidden && Near(player().frame, slot()); });
    step(0.8, ^{
        for (int i = 0; i < 40 && !between; i++) { [NSRunLoop.mainRunLoop runUntilDate:[NSDate dateWithTimeIntervalSinceNow:0.008]]; CGRect f = player().layer.presentationLayer.frame; if (f.size.width > 162 && f.size.width < slot().size.width - 2) between = YES; }
        Check(@"it was seen on its way from the thumbnail", between);
    });
    step(1, ^{ Check(@"and arrives in its box", Near(player().layer.presentationLayer.frame, slot())); });
    shot(@"7-grown");
    run(1, @"send('videoClose')");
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
