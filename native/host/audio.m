#import <Foundation/Foundation.h>
#import <AVFoundation/AVFoundation.h>
#include <stdint.h>
#include <stdio.h>

#define VOICES 16
#define POLYPHONY 4

static NSArray<NSString *> *names(void) {
    return @[@"kick", @"snare", @"clap", @"closed-hat", @"open-hat",
             @"low-tom", @"mid-tom", @"high-tom", @"low-conga",
             @"mid-conga", @"high-conga", @"rim", @"clave", @"maraca",
             @"cowbell", @"cymbal"];
}

static AVAudioPlayer *players[VOICES][POLYPHONY];
static unsigned cursor[VOICES];

static NSURL *sampleURL(NSString *name) {
    NSURL *url = [[NSBundle mainBundle] URLForResource:name withExtension:@"wav" subdirectory:@"samples"];
    if (url) return url;
    NSString *path = [NSString stringWithFormat:@"web/samples/%@.wav", name];
    return [NSURL fileURLWithPath:path];
}

// A test checks the same bundled files through AVFoundation's PCM decoder.
// No audio output device is required for this part of the test.
uint32_t blood808_validate(void) {
    @autoreleasepool {
        uint32_t count = 0;
        for (NSString *name in names()) {
            NSError *error = nil;
            AVAudioFile *file = [[AVAudioFile alloc] initForReading:sampleURL(name) error:&error];
            if (!file || file.length <= 0) {
                fprintf(stderr, "Cannot decode %s: %s\n", name.UTF8String, error.localizedDescription.UTF8String);
                continue;
            }
            AVAudioFrameCount frames = (AVAudioFrameCount)file.length;
            AVAudioPCMBuffer *buffer = [[AVAudioPCMBuffer alloc] initWithPCMFormat:file.processingFormat frameCapacity:frames];
            if ([file readIntoBuffer:buffer error:&error] && buffer.frameLength == frames) count++;
        }
        return count;
    }
}

uint32_t blood808_mode(void) {
    NSArray *args = NSProcessInfo.processInfo.arguments;
    if ([args containsObject:@"--self-test"]) return 1;
    if ([args containsObject:@"--headless-render"]) return 2;
    return 0;
}

uint32_t blood808_panel(void) {
    NSArray<NSString *> *args = NSProcessInfo.processInfo.arguments;
    if ([args containsObject:@"--grid-panel"] || [args containsObject:@"--grid"]) return 0;
    return 1;
}

uint32_t blood808_open(void) {
    @autoreleasepool {
        NSArray *files = names();
        for (unsigned i = 0; i < VOICES; i++) {
            for (unsigned j = 0; j < POLYPHONY; j++) {
                NSError *error = nil;
                AVAudioPlayer *p = [[AVAudioPlayer alloc] initWithContentsOfURL:sampleURL(files[i]) error:&error];
                if (!p) {
                    fprintf(stderr, "Could not load %s: %s\n", [files[i] UTF8String], error.localizedDescription.UTF8String);
                    return 0;
                }
                p.enableRate = YES;
                [p prepareToPlay];
                players[i][j] = p;
            }
        }
        return 1;
    }
}

static void stopVoice(unsigned i) {
    for (unsigned j = 0; j < POLYPHONY; j++) {
        [players[i][j] stop];
        players[i][j].currentTime = 0;
    }
}

void blood808_stop(void) {
    for (unsigned i = 0; i < VOICES; i++) stopVoice(i);
}

uint32_t blood808_hit(uint32_t voice, double level, double semitones) {
    if (voice >= VOICES) return 0;
    if (voice == 3 || voice == 4) {
        stopVoice(3);
        stopVoice(4);
    }
    unsigned slot = cursor[voice]++ % POLYPHONY;
    AVAudioPlayer *player = players[voice][slot];
    [player stop];
    player.currentTime = 0;
    player.volume = (float)fmin(1.0, fmax(0.0, level));
    player.rate = (float)pow(2.0, semitones / 12.0);
    return [player play] ? 1 : 0;
}

// Shared browser/native JSON schema, carried across the Blood ABI as 140
// unsigned words. Pitch is encoded as semitones + 12.
#import <AppKit/AppKit.h>
#include <string.h>
#define STATE_WORDS 140
static NSString *const StateKey = @"808-blood-patterns-v1";

static NSDictionary *encodeState(const uint32_t *words) {
    NSMutableArray *banks = [NSMutableArray arrayWithCapacity:4];
    for (unsigned i = 0; i < 4; i++) {
        NSMutableArray *rows = [NSMutableArray arrayWithCapacity:17];
        for (unsigned j = 0; j < 17; j++) [rows addObject:@(words[i * 18 + j])];
        [banks addObject:@{@"rows": rows, @"length": @(words[i * 18 + 17])}];
    }
    NSMutableArray *levels = [NSMutableArray arrayWithCapacity:16];
    NSMutableArray *pitch = [NSMutableArray arrayWithCapacity:16];
    NSMutableArray *muted = [NSMutableArray arrayWithCapacity:16];
    NSMutableArray *solo = [NSMutableArray arrayWithCapacity:16];
    for (unsigned i = 0; i < 16; i++) {
        [levels addObject:@(words[76 + i])];
        [pitch addObject:@((int)words[92 + i] - 12)];
        [muted addObject:@((BOOL)(words[108 + i] != 0))];
        [solo addObject:@((BOOL)(words[124 + i] != 0))];
    }
    return @{@"banks": banks, @"bank": @(words[72]), @"bpm": @(words[73]),
             @"swing": @(words[74]), @"master": @(words[75]), @"levels": levels,
             @"pitch": pitch, @"muted": muted, @"solo": solo};
}

static BOOL integerIn(id value, int min, int max, uint32_t *out, int offset) {
    if (![value isKindOfClass:NSNumber.class] ||
        CFGetTypeID((__bridge CFTypeRef)value) == CFBooleanGetTypeID()) return NO;
    double n = [value doubleValue];
    if (!isfinite(n) || n != floor(n) || n < min || n > max) return NO;
    *out = (uint32_t)(n + offset);
    return YES;
}

static BOOL arrayOfCount(id value, NSUInteger count) {
    return [value isKindOfClass:NSArray.class] && [value count] == count;
}

static BOOL decodeState(id value, uint32_t *words) {
    if (![value isKindOfClass:NSDictionary.class]) return NO;
    NSDictionary *data = value;
    uint32_t state[STATE_WORDS] = {0};
    NSArray *banks = data[@"banks"];
    if (!arrayOfCount(banks, 4)) return NO;
    for (unsigned i = 0; i < 4; i++) {
        NSDictionary *bank = banks[i];
        if (![bank isKindOfClass:NSDictionary.class]) return NO;
        NSArray *rows = bank[@"rows"];
        if (!arrayOfCount(rows, 17)) return NO;
        for (unsigned j = 0; j < 17; j++)
            if (!integerIn(rows[j], 0, 65535, &state[i * 18 + j], 0)) return NO;
        if (!integerIn(bank[@"length"], 4, 16, &state[i * 18 + 17], 0) ||
            state[i * 18 + 17] % 4 != 0) return NO;
    }
    if (!integerIn(data[@"bank"], 0, 3, &state[72], 0) ||
        !integerIn(data[@"bpm"], 40, 240, &state[73], 0) ||
        !integerIn(data[@"swing"], 0, 75, &state[74], 0) ||
        !integerIn(data[@"master"], 0, 100, &state[75], 0)) return NO;
    NSArray *levels = data[@"levels"], *pitch = data[@"pitch"];
    NSArray *muted = data[@"muted"], *solo = data[@"solo"];
    if (!arrayOfCount(levels, 16) || !arrayOfCount(pitch, 16) ||
        !arrayOfCount(muted, 16) || !arrayOfCount(solo, 16)) return NO;
    for (unsigned i = 0; i < 16; i++) {
        if (!integerIn(levels[i], 0, 100, &state[76 + i], 0) ||
            !integerIn(pitch[i], -12, 12, &state[92 + i], 12) ||
            CFGetTypeID((__bridge CFTypeRef)muted[i]) != CFBooleanGetTypeID() ||
            CFGetTypeID((__bridge CFTypeRef)solo[i]) != CFBooleanGetTypeID()) return NO;
        state[108 + i] = [muted[i] boolValue];
        state[124 + i] = [solo[i] boolValue];
    }
    memcpy(words, state, sizeof state);
    return YES;
}

uint32_t blood808_restore(uint32_t *words, size_t count) {
    if (count != STATE_WORDS) return 0;
    @autoreleasepool {
        NSData *saved = [NSUserDefaults.standardUserDefaults dataForKey:StateKey];
        if (!saved) return 0;
        id json = [NSJSONSerialization JSONObjectWithData:saved options:0 error:nil];
        return decodeState(json, words);
    }
}

void blood808_persist(const uint32_t *words, size_t count) {
    if (count != STATE_WORDS) return;
    @autoreleasepool {
        NSData *data = [NSJSONSerialization dataWithJSONObject:encodeState(words) options:0 error:nil];
        if (data) [NSUserDefaults.standardUserDefaults setObject:data forKey:StateKey];
    }
}

uint32_t blood808_export(const uint32_t *words, size_t count) {
    if (count != STATE_WORDS) return 0;
    @autoreleasepool {
        NSSavePanel *panel = [NSSavePanel savePanel];
        panel.nameFieldStringValue = @"808-patterns.json";
        if ([panel runModal] != NSModalResponseOK) return 0;
        NSData *data = [NSJSONSerialization dataWithJSONObject:encodeState(words) options:NSJSONWritingPrettyPrinted error:nil];
        if (data && [data writeToURL:panel.URL options:NSDataWritingAtomic error:nil]) return 1;
        return 2;
    }
}

uint32_t blood808_import(uint32_t *words, size_t count) {
    if (count != STATE_WORDS) return 2;
    @autoreleasepool {
        NSOpenPanel *panel = [NSOpenPanel openPanel];
        panel.canChooseDirectories = NO;
        panel.allowsMultipleSelection = NO;
        if ([panel runModal] != NSModalResponseOK) return 0;
        NSData *data = [NSData dataWithContentsOfURL:panel.URL];
        if (!data || data.length > 1024 * 1024) return 2;
        id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        return decodeState(json, words) ? 1 : 2;
    }
}

uint32_t blood808_roundtrip(const uint32_t *words, size_t count) {
    if (count != STATE_WORDS) return 0;
    @autoreleasepool {
        NSData *data = [NSJSONSerialization dataWithJSONObject:encodeState(words) options:0 error:nil];
        if (!data) return 0;
        uint32_t result[STATE_WORDS] = {0};
        id json = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
        return decodeState(json, result) && memcmp(words, result, sizeof result) == 0;
    }
}

uint32_t blood808_title_rgba(uint8_t *pixels, size_t count, uint32_t width, uint32_t height) {
    size_t needed = (size_t)width * (size_t)height * 4;
    if (count < needed) return 0;
    @autoreleasepool {
        // Ensure Command-Tab & Dock show the custom 808 icon immediately (even when launched directly)
        if (NSApp) {
            NSURL *iconURL = [[NSBundle mainBundle] URLForResource:@"AppIcon" withExtension:@"icns"];
            if (!iconURL) iconURL = [NSURL fileURLWithPath:@"native/assets/AppIcon.icns"];
            NSImage *appIcon = iconURL ? [[NSImage alloc] initWithContentsOfURL:iconURL] : nil;
            if (appIcon) [NSApp setApplicationIconImage:appIcon];
        }
        NSURL *url = [[NSBundle mainBundle] URLForResource:@"title" withExtension:@"png"];
        if (!url) url = [NSURL fileURLWithPath:@"native/assets/title.png"];
        NSImage *img = [[NSImage alloc] initWithContentsOfURL:url];
        if (!img) return 0;
        CGImageRef cg = [img CGImageForProposedRect:NULL context:NULL hints:nil];
        if (!cg) return 0;
        CGColorSpaceRef cs = CGColorSpaceCreateWithName(kCGColorSpaceSRGB);
        if (!cs) cs = CGColorSpaceCreateDeviceRGB();
        memset(pixels, 0, needed);
        CGContextRef ctx = CGBitmapContextCreate(
            pixels, width, height, 8, (size_t)width * 4, cs,
            kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big
        );
        CGColorSpaceRelease(cs);
        if (!ctx) return 0;
        CGContextSetInterpolationQuality(ctx, kCGInterpolationHigh);
        CGContextDrawImage(ctx, CGRectMake(0, 0, width, height), cg);
        CGContextRelease(ctx);
        return 1;
    }
}
