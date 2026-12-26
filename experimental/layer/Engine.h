// Engine: everything Experimental asks of YouTube's own app. YouTube's classes are found by name while running (there is
// no public API), each call is checked first, and what is missing shows up in Settings › Player checks instead of crashing.
// Names were read from YouTube 21.51.1 (tools/objcdump.py lists them for any version).
#import <UIKit/UIKit.h>
#import <WebKit/WebKit.h>

NS_ASSUME_NONNULL_BEGIN

@interface SLState : NSObject
@property (nonatomic, copy, nullable) NSString *videoID;   // the video on YouTube's watch page (never an ad's)
@property (nonatomic) double time, total;
@property (nonatomic) NSInteger playerState;               // YouTube's own number; 3 is playing
@property (nonatomic) BOOL hasPlayer, ad, finished, pip, expanded, collapsed, hiddenWatch, fullscreen;
@end

@interface SLEngine : NSObject
@property (class, readonly) SLEngine *shared;
@property (nonatomic, copy, nullable) void (^onFailure)(NSString *message, NSString *detail);   // YouTube's player gave up on a video; detail: the error's kind and number
@property (nonatomic, weak, nullable) UIWindow *layerWindow;                   // Signal's window, left alone by everything here
@property (nonatomic, readonly, nullable) UIWindow *window;                    // YouTube's
@property (nonatomic, readonly, nullable) UIView *playerView;
@property (nonatomic, readonly, copy) NSString *youtubeVersion;

- (SLState *)state;
// Signal's place for YouTube's picture. While it is set, YouTube's player view is there and nowhere else, at that place's size,
// without YouTube's own controls. nil gives it back.
@property (nonatomic, weak, nullable) UIView *place;
- (void)keepPicture;                    // puts it back if YouTube took it
- (void)lendPicture:(BOOL)on;           // YouTube has it for a while (you are in its app)
@property (nonatomic) BOOL showsOwnControls;     // YouTube's own buttons on the picture (an ad's Skip)
@property (nonatomic) BOOL landscape;            // Signal's full screen may turn the phone's screen
@property (nonatomic, readonly) BOOL pictureReady;       // there is a frame to see
@property (nonatomic, readonly) CGSize pictureSize;      // the video's own width and height; zero when not known
- (void)setSpeed:(float)rate;
- (NSArray<NSNumber *> *)qualities;              // the heights this video comes in, best first
- (void)setQuality:(NSInteger)height;            // 0: YouTube decides
@property (nonatomic, readonly) double playingHeight;
- (nullable NSDictionary<NSString *, id> *)videoExtras;  // storyboard and caption tracks, in the shape YouTube's web answers have
- (NSString *)pictureStory;
- (BOOL)open:(NSString *)videoID start:(double)seconds;        // as if you tapped it in YouTube
- (BOOL)openByLink:(NSString *)videoID start:(double)seconds;  // the second way, if the first did nothing
- (void)play;
// so iOS keeps the video in a floating window when you leave; says how things stand. YouTube's controller is made anew at most
// once for each video, unless you are leaving right now.
- (NSString *)armPictureInPicture:(BOOL)leaving NS_SWIFT_NAME(armPictureInPicture(_:));
- (void)pause;
- (void)seek:(double)seconds;
- (void)closeWatch;        // stop, and put YouTube's watch page away
- (void)expandWatch;
- (void)leaveFullscreen;
- (nullable id)sheet;      // the YouTube menu, dialog or page that is open over its app
- (void)closeWelcome;      // answers YouTube's "Welcome to YouTube" page with "signed out", if it is open
- (NSString *)drawingStory;
- (nullable NSDictionary<NSString *, id> *)videoDetails;       // title, channel, channelId, duration of the current video
- (NSArray<NSDictionary<NSString *, id> *> *)checks;           // [{ name, ok }]
@end

NS_ASSUME_NONNULL_END
