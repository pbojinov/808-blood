---
trigger: always_on
description: Enforce strict visual, feature, and shortcut parity between the native macOS Blood app and the WebAssembly browser app in 808-blood.
---

# Native ↔ Web Parity Rule (`808-blood`)

Every change to UI styling, layout, assets (`title.png`), interactive controls, animations, keyboard shortcuts, presets, or workflow features MUST be applied to **both**:
1. **Native macOS** (`native/src/console.blood`, `native/src/main.blood`, `native/host/audio.m`, `native/assets/`)
2. **Web** (`web/index.html`, `web/grid.html`, `web/hardware.html`, `web/hardware.css`, `web/style.css`, `web/app.mjs`, `web/title.png`, `scripts/stamp-web.mjs`)

Additional invariants:
- **Console edition is the default everywhere** (native default launch and web `index.html`; Grid edition via `--grid-panel`, `grid.html`, or `⌘G` / `Ctrl+G`).
- **Header geometry stays pixel-identical** between Console and Grid editions (zero jump on toggle), with `34pt` top titlebar clearance on native macOS.
- **Shared core & compatible JSON**: keep sequencer math in `src/core.blood` and preserve backwards-compatible JSON import/export across both targets.
- **Deploy to BOTH GitHub Pages and Cloudflare (`808.petarbojinov.com`)**: pushing to `main` deploys GitHub Pages automatically via `Build and publish`; if CI's `deploy-cloudflare` job is skipped, immediately download the `web-static-assets` artifact (`rm -rf dist/web && gh run download <RUN_ID> -n web-static-assets -D dist/web`) and run `npx --yes wrangler@4.151.1 deploy` (or build locally + `wrangler deploy`), then verify `https://808.petarbojinov.com/` and `https://808.petarbojinov.com/grid`.
- **Verify both targets** (build, tests, JS syntax checks, and visual inspection of both Console and Grid views) before pushing or finishing.
