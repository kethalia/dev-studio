// Runs as the current user. The app supplies only a private sibling directory name
// and the code hash it measured immediately after authenticating the release ZIP.
#import <AppKit/AppKit.h>
#import <Security/Security.h>
#include <mach-o/dyld.h>
#include <limits.h>
#include <stdio.h>
#include <sys/stat.h>
#include <unistd.h>

static BOOL verified(NSURL *url, NSString *hash) {
    SecStaticCodeRef code = NULL;
    SecRequirementRef requirement = NULL;
    NSString *rule = [NSString stringWithFormat:@"identifier \"com.kethalia.devstudio\" and cdhash H\"%@\"", hash];
    BOOL valid = SecStaticCodeCreateWithPath((__bridge CFURLRef)url, 0, &code) == errSecSuccess &&
        SecRequirementCreateWithString((__bridge CFStringRef)rule, 0, &requirement) == errSecSuccess &&
        SecStaticCodeCheckValidity(code, kSecCSCheckNestedCode | kSecCSStrictValidate, requirement) == errSecSuccess;
    if (requirement) CFRelease(requirement);
    if (code) CFRelease(code);
    return valid;
}

static BOOL managed(void) {
    return CFPreferencesGetAppBooleanValue(CFSTR("DisableSelfUpdates"), CFSTR("com.kethalia.devstudio"), NULL);
}

static BOOL swapVerified(NSURL *app, NSString *original, NSURL *next, NSString *hash) {
    return verified(app, original) && verified(next, hash) &&
        renamex_np(app.fileSystemRepresentation, next.fileSystemRepresentation, RENAME_SWAP) == 0;
}

static void launch(NSURL *app, BOOL recovered, void (^completion)(BOOL)) {
    NSWorkspaceOpenConfiguration *config = NSWorkspaceOpenConfiguration.configuration;
    config.createsNewApplicationInstance = YES;
    if (recovered) config.arguments = @[@"--dev-studio-update-failed"];
    [NSWorkspace.sharedWorkspace openApplicationAtURL:app configuration:config
        completionHandler:^(NSRunningApplication *running, NSError *error) {
            completion(running != nil && error == nil);
        }];
}

static void recover(NSURL *app) {
    launch(app, YES, ^(BOOL ok) { exit(1); });
}

static BOOL ownedDirectory(NSURL *directory) {
    struct stat info;
    return lstat(directory.fileSystemRepresentation, &info) == 0 &&
        S_ISDIR(info.st_mode) && info.st_uid == geteuid();
}

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 4 || geteuid() == 0) return 1;
        char executable[PATH_MAX];
        uint32_t size = sizeof(executable);
        if (_NSGetExecutablePath(executable, &size) != 0) return 1;
        NSURL *exe = [NSURL fileURLWithFileSystemRepresentation:executable isDirectory:NO relativeToURL:nil];
        NSURL *app = exe.URLByDeletingLastPathComponent.URLByDeletingLastPathComponent.URLByDeletingLastPathComponent;
        NSString *name = [NSString stringWithUTF8String:argv[1]];
        NSString *hash = [NSString stringWithUTF8String:argv[2]];
        NSString *original = [NSString stringWithUTF8String:argv[3]];
        if (![app.pathExtension isEqualToString:@"app"] ||
            ![name hasPrefix:@".dev-studio-update-"] || [name containsString:@"/"] ||
            hash.length != 40 || original.length != 40 ||
            [[hash stringByAppendingString:original] rangeOfCharacterFromSet:
                [NSCharacterSet characterSetWithCharactersInString:@"0123456789abcdef"].invertedSet].location != NSNotFound)
            return 1;
        NSURL *stage = [app.URLByDeletingLastPathComponent URLByAppendingPathComponent:name];
        NSURL *expanded = [stage URLByAppendingPathComponent:@"expanded"];
        NSURL *next = [expanded URLByAppendingPathComponent:@"Dev Studio.app"];
        pid_t parent = getppid();
        if (parent <= 1 || managed() || !ownedDirectory(app) || !ownedDirectory(stage) ||
            !ownedDirectory(expanded) || !ownedDirectory(next)) return 1;

        // Signal that we can wait for an orderly quit. Never force-quit the app.
        puts("ready");
        fflush(stdout);
        for (int i = 0; i < 600 && getppid() == parent; i++) usleep(100000);
        if (getppid() == parent) return 1;
        if (managed() || !swapVerified(app, original, next, hash)) {
            recover(app);
        } else {
            launch(app, NO, ^(BOOL ok) {
                if (!ok) {
                    if (renamex_np(app.fileSystemRepresentation, next.fileSystemRepresentation, RENAME_SWAP) == 0)
                        recover(app);
                    else exit(1); // Preserve both copies for recovery.
                    return;
                }
                // The old bundle remains recoverable from Trash after a successful launch.
                [NSFileManager.defaultManager trashItemAtURL:next resultingItemURL:NULL error:NULL];
                rmdir(expanded.fileSystemRepresentation);
                rmdir(stage.fileSystemRepresentation);
                exit(0);
            });
        }
        dispatch_main();
    }
}
