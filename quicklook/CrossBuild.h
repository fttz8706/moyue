// ABI declarations only for the two supported 64-bit targets when building outside Xcode.
// A macOS build always uses the installed Apple platform headers and frameworks.
#define nil ((id)0)
#define NULL ((void *)0)
#define NSUTF8StringEncoding 4
typedef unsigned long NSUInteger;
typedef struct CGSize { double width, height; } CGSize;
@class NSString, NSNumber, NSError, NSArray, NSData, NSURL, JSValue, UTType, QLPreviewReply;
extern int NSExtensionMain(int, const char **);
extern NSString *const NSURLFileSizeKey;
extern UTType *const UTTypeHTML;
__attribute__((objc_root_class)) @interface NSObject
+ (instancetype)alloc;
- (instancetype)init;
@end
@interface NSString : NSObject
+ (instancetype)stringWithContentsOfURL:(NSURL *)url usedEncoding:(NSUInteger *)enc error:(NSError **)error;
+ (instancetype)stringWithContentsOfURL:(NSURL *)url encoding:(NSUInteger)enc error:(NSError **)error;
- (NSData *)dataUsingEncoding:(NSUInteger)enc;
- (NSUInteger)length;
@end
@interface NSURL : NSObject
- (signed char)getResourceValue:(out id *)value forKey:(NSString *)key error:(NSError **)error;
@end
@interface NSNumber : NSObject
- (unsigned long long)unsignedLongLongValue;
@end
@interface NSBundle : NSObject
+ (NSBundle *)mainBundle;
- (NSString *)localizedStringForKey:(NSString *)key value:(NSString *)fallback table:(NSString *)table;
- (NSURL *)URLForResource:(NSString *)name withExtension:(NSString *)ext;
@end
@interface NSError : NSObject
+ (instancetype)errorWithDomain:(NSString *)domain code:(long)code userInfo:(id)info;
@end
@interface QLFilePreviewRequest : NSObject
@property(readonly) NSURL *fileURL;
@end
@protocol QLPreviewingController
- (void)providePreviewForFileRequest:(QLFilePreviewRequest *)request completionHandler:(void (^)(QLPreviewReply *, NSError *))handler;
@end
@interface QLPreviewProvider : NSObject
@end
@interface QLPreviewReply : NSObject
- (instancetype)initWithDataOfContentType:(UTType *)type contentSize:(CGSize)size dataCreationBlock:(NSData *(^)(QLPreviewReply *, NSError **))block;
@end
@interface JSContext : NSObject
- (void)setObject:(id)object forKeyedSubscript:(id)key;
- (JSValue *)evaluateScript:(NSString *)script;
@property(readonly) JSValue *exception;
@end
@interface JSValue : NSObject
- (NSString *)toString;
@end
