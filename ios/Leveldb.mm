#import "Leveldb.h"
#import <React/RCTBridge.h>
#import <React/RCTUtils.h>
#import "react-native-leveldb.h"

using namespace facebook;

// Whatever React Native injects as `bridge` can hand back the JS runtime:
// RCTCxxBridge on the old architecture, RCTBridgeProxy in bridgeless mode. Both
// answer `runtime`. RCTCxxBridge's declaration is gone from the headers in
// React Native 0.87, so ask by selector instead of casting to that class.
@protocol LeveldbRuntimeProvider <NSObject>
- (void *)runtime;
@end

@implementation Leveldb
@synthesize bridge = _bridge;
@synthesize methodQueue = _methodQueue;

RCT_EXPORT_MODULE(Leveldb)

RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(install)
{
  NSLog(@"Installing Leveldb bindings...");
  // `_bridge` is injected by React Native on both architectures; +[RCTBridge
  // currentBridge] is no longer declared in React Native 0.87.
  id bridge = _bridge;
  if (bridge == nil || ![bridge respondsToSelector:@selector(runtime)]) {
    return @false;
  }
  void *runtime = [(id<LeveldbRuntimeProvider>)bridge runtime];
  if (runtime == nil) {
    return @false;
  }
  NSURL *docPath = [[NSFileManager defaultManager] URLsForDirectory:NSDocumentDirectory inDomains:NSUserDomainMask][0];
  installLeveldb(*(jsi::Runtime *)runtime, std::string([[docPath path] UTF8String]));
  return @true;
}

- (void)invalidate {
  cleanupLeveldb();
}


@end
