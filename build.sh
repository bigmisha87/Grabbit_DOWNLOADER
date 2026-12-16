#!/usr/bin/env bash
# Build Grabbit for Windows and macOS (and Linux) from any machine.
# Needs: node + the Neutralino CLI (npm i -g @neutralinojs/neu), zip,
#        and rcodesign (https://github.com/indygreg/apple-platform-rs) for the Mac app signature.
# Output: release/Grabbit-Windows.zip, release/Grabbit-Mac.zip, release/Grabbit-Linux.tar.gz
set -euo pipefail
cd "$(dirname "$0")"

VERSION=$(node -p "require('./neutralino.config.json').version")
echo "Grabbit $VERSION"

# The app's runtime (Neutralinojs) binaries live in bin/. Fetch them if missing.
if [ ! -f bin/neutralino-win_x64.exe ]; then
  mkdir -p bin
  curl -sL -o bin/nl.zip "https://github.com/neutralinojs/neutralinojs/releases/download/v6.11.0/neutralinojs-v6.11.0.zip"
  (cd bin && unzip -q -o nl.zip && rm nl.zip)
fi

cp CREDITS.txt resources/CREDITS.txt
rm -rf dist release
neu build --embed-resources >/dev/null
mkdir -p release
D=dist/Grabbit

# ---------- Windows: one portable Grabbit.exe ----------
W=release/Grabbit-Windows
mkdir -p "$W"
cp "$D/Grabbit-win_x64.exe" "$W/Grabbit.exe"
cp CREDITS.txt "$W/CREDITS.txt"
cp packaging/README-Windows.txt "$W/README.txt"
(cd release && zip -q -r -9 Grabbit-Windows.zip Grabbit-Windows)

# ---------- macOS: Grabbit.app (Apple Silicon + Intel), ad-hoc signed ----------
M=release/Grabbit-Mac
APP="$M/Grabbit.app"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
cp "$D/Grabbit-mac_universal" "$APP/Contents/MacOS/Grabbit"
chmod +x "$APP/Contents/MacOS/Grabbit"
node -e "
const p2i=require(require('child_process').execSync('npm root -g').toString().trim()+'/@neutralinojs/neu/node_modules/png2icons');
const fs=require('fs');
fs.writeFileSync('$APP/Contents/Resources/Grabbit.icns', p2i.createICNS(fs.readFileSync('design/icon-1024.png'), p2i.BICUBIC, 0));
"
sed "s/__VERSION__/$VERSION/g" packaging/Info.plist > "$APP/Contents/Info.plist"
printf 'APPL????' > "$APP/Contents/PkgInfo"
rcodesign sign "$APP" >/dev/null
cp CREDITS.txt "$M/CREDITS.txt"
cp packaging/README-Mac.txt "$M/README.txt"
(cd release && zip -q -r -y -9 Grabbit-Mac.zip Grabbit-Mac)

# ---------- Linux (bonus) ----------
L=release/Grabbit-Linux
mkdir -p "$L"
cp "$D/Grabbit-linux_x64" "$L/Grabbit"
chmod +x "$L/Grabbit"
cp CREDITS.txt "$L/CREDITS.txt"
(cd release && tar czf Grabbit-Linux.tar.gz Grabbit-Linux)

ls -la release
