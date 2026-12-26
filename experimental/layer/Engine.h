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
@property (nonatomic, copy, nullable) void (^onFailure)(NSString *message);   // YouTube's player gave up on a video
@property (nonatomic, weak, nullable) UIWindow *layerWindow;                   // Signal's window, left alone by everything here
@property (nonatomic, readonly, nullable) UIWindow *window;                    // YouTube's
@property (nonatomic, readonly, nullable) UIView *playerView;
@property (nonatomic, readonly, copy) NSString *youtubeVersion;

- (SLState *)state;
- (CGRect)playerRect;      // the player in YouTube's window, before any scaling; empty when it can't be seen there
- (void)returnPicture;    // puts the player back on YouTube's own watch page
- (BOOL)holdPicture:(UIView *)place;      // shows the player inside `place`, a view of Signal's
- (void)releasePicture:(UIView *)place;   // and gives it back
- (NSString *)pictureStory;
- (BOOL)open:(NSString *)videoID start:(double)seconds;        // as if you tapped it in YouTube
- (BOOL)openByLink:(NSString *)videoID start:(double)seconds;  // the second way, if the first did nothing
- (void)play;
- (NSString *)armPictureInPicture;    // so iOS keeps the video in a floating window when you leave; says how things stand
- (void)pause;
- (void)seek:(double)seconds;
- (void)closeWatch;        // stop, and put YouTube's watch page away
- (void)expandWatch;
- (void)leaveFullscreen;
- (nullable id)sheet;      // the YouTube menu, dialog or page that is open over its app
- (void)closeWelcome;      // answers YouTube's "Welcome to YouTube" page with "signed out", if it is open
- (void)freshenPicture;    // has YouTube measure its picture again when it got a new view or window
- (NSString *)drawingStory;
- (BOOL)pageShows;         // YouTube's watch page is really in its window, not taken away by a full-screen page
- (nullable NSDictionary<NSString *, id> *)videoDetails;       // title, channel, channelId, duration of the current video
- (NSArray<NSDictionary<NSString *, id> *> *)checks;           // [{ name, ok }]
@end

NS_ASSUME_NONNULL_END
