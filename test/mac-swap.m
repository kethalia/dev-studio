#define main installerMain
#import "../packages/macos/install-update.m"
#undef main

int main(int argc, char **argv) {
    @autoreleasepool {
        if (argc != 5) return 1;
        NSURL *old = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[1]]];
        NSURL *next = [NSURL fileURLWithPath:[NSString stringWithUTF8String:argv[2]]];
        NSString *first = [NSString stringWithUTF8String:argv[3]];
        NSString *second = [NSString stringWithUTF8String:argv[4]];
        if (swapVerified(old, first, next, first)) return 2;
        if (!swapVerified(old, first, next, second)) return 3;
        if (!swapVerified(old, second, next, first)) return 4;
        if (!verified(old, first) || !verified(next, second)) return 5;
    }
    return 0;
}
