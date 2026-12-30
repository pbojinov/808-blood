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
