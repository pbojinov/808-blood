# 808 / BLOOD

A browser-based, sample-powered rhythm workstation inspired by classic 808 drum machines. Blood compiles the sequencer logic to WebAssembly and Web Audio schedules the individual drum hits. The interface is an original, responsive step grid.

[Open the workstation](https://pbojinov.github.io/808-blood/)

## Functional and UX requirements

- **Instruments:** all 16 classic voices (bass drum, snare, three toms, three congas, rim, claves, hand clap, maracas, cowbell, cymbal, closed/open hats); one-shot audition and hi-hat choking.
- **Sequencing:** four editable patterns, 16 sixteenth-note steps, selectable 4/8/12/16 step length, accent row, live editing, starter beat, clear and playhead.
- **Transport:** start/stop, 40–240 BPM, swing, audio-clock lookahead scheduling and keyboard transport.
- **Mixing:** independent volume, pitch, mute and solo, master level and output compressor.
- **Persistence:** automatic local storage plus validated JSON export/import.
- **UX:** clearly labeled voices and steps, visible state, keyboard-operable controls, status feedback and horizontal scrolling on small screens.
- **Distribution:** static web application, no backend, no account required, bundled CC0 one-shot samples.

Future extensions could include pattern chaining, per-step velocity, WAV export, MIDI and hardware-style envelopes. The current design uses fixed one-shot recordings with tuning and level controls.

## Build

Compiler: Blood 0.0.27, a supported host (Linux x86_64/arm64 or macOS arm64), Clang, lld, Node.js 22+ and Python 3 for local serving.

```sh
curl -fsSL https://blood-lang.org/install.sh | sh -s -- --version 0.0.27
export PATH="$HOME/.blood/bin:$PATH"
./scripts/build.sh
python3 -m http.server 8080 --directory web
```

Open http://localhost:8080. Click Play or an instrument to unlock audio. The build script also exercises the actual Wasm exports. GitHub Actions builds the same application and publishes the static assets to Pages.

## Architecture

- `src/drum.blood` defines the pattern bitmask operations, hit detection, swing timing, length wrapping and accent gain.
- `web/app.mjs` handles UI/interaction, file persistence, scheduling and native Web Audio sample playback.
- `web/samples/` contains the sixteen original one-shot recordings, plus license and per-file provenance.

## Research and attribution

- [Blood language and WebAssembly](https://blood-lang.org/)
- [Blood compiler documentation](https://github.com/anomalyco/blood/tree/main/docs/guide)
- [TR-808 instrument reference](https://en.wikipedia.org/wiki/Roland_TR-808)
- [Michael Fischer TR-808 sound set, TidalCycles CC0 repackage](https://github.com/tidalcycles/sounds-tr808-fischer/tree/85fbecf1bec32553395625ea659e2a56dfd7c0e1) — see [sample provenance](web/samples/SOURCES.md).
- [Web Audio scheduling](https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API)

Independent project, unaffiliated with Roland.
