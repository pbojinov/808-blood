# 808 / BLOOD

A browser-based, sample-powered rhythm workstation inspired by classic 808 drum machines. Blood compiles the sequencer logic to WebAssembly and Web Audio schedules the individual drum hits. The interface is an original, responsive step grid.

[Open the workstation](https://808.petarbojinov.com/) · [Project page](https://petarbojinov.com/tr-808/)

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

Open http://localhost:8080. Click Play or an instrument to unlock audio. The build script also exercises the actual Wasm exports. GitHub Actions builds the same application, publishes the static assets to GitHub Pages, and deploys the same build artifact to Cloudflare Workers when the repository deployment credentials are configured.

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

## Native Apple Silicon application

The desktop target uses Blood's GPU-rendered `ui` toolkit and AVFoundation sample playback. It shares `src/core.blood` with the browser build and ships the same 16 CC0 WAV files inside a macOS app bundle. The desktop UI includes the step grid, four patterns, swing, accents, transport, mixer, automatic persistence, and compatible JSON import/export.

On an Apple Silicon Mac running macOS 15 or later with Xcode Command Line Tools 16.3 or newer, install Blood 0.0.27 as above, then run:

```sh
./scripts/build-native.sh
open "dist/808 BLOOD.app"
```

To exercise the bundled sample decoder, JSON compatibility and shared sequencer:

```sh
"dist/808 BLOOD.app/Contents/MacOS/808-blood" --self-test
(cd native && blood test)
"dist/808 BLOOD.app/Contents/MacOS/808-blood" --headless-render "$PWD/dist/native-preview.png" --frames 3
```

The [Native Apple Silicon workflow](https://github.com/pbojinov/808-blood/actions/workflows/native.yml) builds and tests the arm64 executable on a macOS runner, signs the bundle ad hoc, and provides the ZIP and offscreen preview as a build artifact. The bundle is intended for local use and is not Apple-notarized.

## Console edition

The [Console edition](https://pbojinov.github.io/808-blood/hardware.html) is a hardware-inspired instrument panel with three transport dials, a voice selector, per-voice level and tuning, mute/solo and a bank of sixteen illuminated step pads. Select any instrument or the accent track to edit its steps. Its pattern data is shared with the grid edition via local browser storage.

The native app includes the same panel. Click **Console edition** in the grid window or launch directly using:

```sh
"dist/808 BLOOD.app/Contents/MacOS/808-blood" --hardware-panel
```

Both layouts use the same state, pattern files and audio engine. The industrial faceplate is an independent visual design inspired by classic drum hardware.

## Cloudflare deployment

The standalone web application is hosted at [808.petarbojinov.com](https://808.petarbojinov.com/) using the `808-blood` Cloudflare Worker. The grid is at [/grid](https://808.petarbojinov.com/grid). The Astro blog embeds the deployed app from its [project page](https://petarbojinov.com/tr-808/).

`wrangler.jsonc` serves the fingerprinted static output from `dist/web`. To publish manually after building on a supported Blood host:

```sh
./scripts/build.sh
node scripts/stamp-web.mjs
npx wrangler@4.151.1 deploy
```

The existing GitHub workflow produces a verified WebAssembly build and both deployment jobs consume those assets. Set the repository variable `CLOUDFLARE_ACCOUNT_ID` and Actions secret `CLOUDFLARE_API_TOKEN` with a token scoped to this Worker's deployment. The Cloudflare job then runs automatically after successful builds on the main branch. Keep the token in GitHub Secrets.
