#!/usr/bin/env sh
set -eu
cd "$(dirname "$0")/.."
if [ "$(uname -s)" != Darwin ] || [ "$(uname -m)" != arm64 ]; then
  echo "Native build requires an Apple Silicon Mac." >&2
  exit 1
fi
build_dir="$PWD/dist"
app="$build_dir/808 BLOOD.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources/samples"
cp src/core.blood native/src/shared_core.blood
(cd native && blood pkg lock && blood build studio.main -o "$app/Contents/MacOS/808-blood")
cp web/samples/*.wav web/samples/LICENSE web/samples/SOURCES.md "$app/Contents/Resources/samples/"
cp native/assets/title.png "$app/Contents/Resources/title.png"
cp native/assets/AppIcon.icns "$app/Contents/Resources/AppIcon.icns"
cp native/Info.plist "$app/Contents/Info.plist"
codesign --force --sign - "$app"
touch "$app"
