#if __has_include(<Quartz/Quartz.h>)
#import <Foundation/Foundation.h>
#import <Quartz/Quartz.h>
#import <UniformTypeIdentifiers/UniformTypeIdentifiers.h>
#import <JavaScriptCore/JavaScriptCore.h>
#else
#import "CrossBuild.h"
#endif

@interface MoyuePreview : QLPreviewProvider <QLPreviewingController>
@end

@implementation MoyuePreview
- (void)providePreviewForFileRequest:(QLFilePreviewRequest *)request
                  completionHandler:(void (^)(QLPreviewReply *, NSError *))handler {
    NSError *error = nil;
    NSURL *url = request.fileURL;
    NSNumber *size = nil;
    if (![url getResourceValue:&size forKey:NSURLFileSizeKey error:&error]) {
        handler(nil, error);
        return;
    }
    if ([size unsignedLongLongValue] > 12 * 1024 * 1024) {
        handler(nil, [NSError errorWithDomain:@"app.moyue.preview" code:1 userInfo:nil]);
        return;
    }
    NSString *source = [NSString stringWithContentsOfURL:url usedEncoding:NULL error:&error];
    if (!source) { handler(nil, error); return; }
    NSURL *scriptURL = [[NSBundle mainBundle] URLForResource:@"preview" withExtension:@"js"];
    if (!scriptURL) {
        handler(nil, [NSError errorWithDomain:@"app.moyue.preview" code:2 userInfo:nil]);
        return;
    }
    NSString *script = [NSString stringWithContentsOfURL:scriptURL encoding:NSUTF8StringEncoding error:&error];
    if (!script) { handler(nil, error); return; }
    QLPreviewReply *reply = [[QLPreviewReply alloc] initWithDataOfContentType:UTTypeHTML
        contentSize:(CGSize){840, 960}
        dataCreationBlock:^NSData *(QLPreviewReply *r, NSError **outError) {
            JSContext *context = [[JSContext alloc] init];
            [context setObject:source forKeyedSubscript:@"markdownText"];
            NSString *imageName = [[NSBundle mainBundle] localizedStringForKey:@"image" value:@"Image" table:nil];
            [context setObject:imageName forKeyedSubscript:@"imageLabel"];
            NSString *html = [[context evaluateScript:script] toString];
            if (context.exception || !html || [html length] < 32) {
                if (outError) *outError = [NSError errorWithDomain:@"app.moyue.preview" code:3 userInfo:nil];
                return nil;
            }
            return [html dataUsingEncoding:NSUTF8StringEncoding];
        }];
    handler(reply, nil);
}
@end

int main(int argc, char *argv[]) {
    return NSExtensionMain(argc, (const char **)argv);
}
