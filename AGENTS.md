# Project Agent Rules — 808 / BLOOD

## 1. Strict Native ↔ Web Feature & Visual Parity (Mandatory)
This project ships **two synchronized targets** from one shared sequencer core (`src/core.blood`):
- **Native macOS Apple Silicon app**: `native/src/console.blood`, `native/src/main.blood`, `native/host/audio.m`, `native/assets/`
- **Browser WebAssembly app**: `web/index.html`, `web/grid.html`, `web/hardware.html`, `web/hardware.css`, `web/style.css`, `web/app.mjs`, `web/title.png`, `scripts/stamp-web.mjs`

**Whenever you modify UI visuals, layout, branding assets, controls, animations, keyboard shortcuts, presets, or workflow features in one target, you MUST reflect the exact matching change in the other target in the same task/commit.** Never leave one edition or platform behind.

Specifically:
- **Default View**: Console edition is the default on both native (default launch; `--grid-panel` for Grid) and web (`index.html` opens Console; `grid.html` opens Grid; `⌘G` / `Ctrl+G` toggles seamlessly).
- **Locked Header Geometry**: Console and Grid editions must share pixel-identical header dimensions (same `332×49` `title.png` nameplate, same burnt-orange datum rule with corner screws, same status LED, fixed-width mode toggle button) so switching views never jumps. Native macOS keeps `34pt` top titlebar clearance for the traffic lights.
- **Shared Core & JSON Compatibility**: Keep sequencer logic in `src/core.blood`. JSON pattern export/import must remain compatible across native and web (treat any new optional fields like `accentLevel` with sensible defaults when importing older files).
- **Synced Assets**: Keep `native/assets/title.png` and `web/title.png` identical, and ensure `scripts/stamp-web.mjs` fingerprints all active web pages and assets.

## 2. Dual Web Deployment (GitHub Pages + Cloudflare Worker — Mandatory)
Whenever web changes are pushed to `main`, **deploy to BOTH hosting targets**:
1. **GitHub Pages** (`https://pbojinov.github.io/808-blood/`): deploys automatically via `.github/workflows/build.yml` on push to `main`.
2. **Cloudflare Worker (`808-blood` → `https://808.petarbojinov.com/`)**:
   - If `CLOUDFLARE_ACCOUNT_ID` / `CLOUDFLARE_API_TOKEN` are configured in GitHub Actions, `deploy-cloudflare` runs automatically.
   - Otherwise (if `deploy-cloudflare` is skipped in CI), deploy manually right after the `Build and publish` run succeeds:
     ```sh
     rm -rf dist/web && gh run download <RUN_ID> -n web-static-assets -D dist/web
     npx --yes wrangler@4.151.1 deploy
     ```
     *(Or if local `wasm32` Clang/LLD is installed, run `./scripts/build.sh && node scripts/stamp-web.mjs && npx --yes wrangler@4.151.1 deploy`.)*
   - Verify both `https://808.petarbojinov.com/` and `https://808.petarbojinov.com/grid` return HTTP 200 with the latest assets.

## 3. Verification Before Finishing
- **Native**: `./scripts/build-native.sh`, `(cd native && blood check && blood test)`, `"dist/808 BLOOD.app/Contents/MacOS/808-blood" --self-test`, and inspect headless previews (`--headless-render` and `--grid-panel --headless-render`).
- **Web**: `node --check web/app.mjs`, `node --check scripts/stamp-web.mjs`, test locally or via CI (`./scripts/build.sh` when `wasm32` Clang/LLD is available), and visually verify both Console and Grid views.
