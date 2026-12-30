#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
blood build drum.root -o web/drum.wasm --emit cdylib --target wasm32-unknown-unknown --opt z
node scripts/check.mjs
