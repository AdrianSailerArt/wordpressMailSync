#!/bin/sh
# Baut die macOS-App build/Bühnenpost.app (braucht Bun und Xcode bzw. die Command Line Tools).
#   bun run mac:app             # bauen
#   bun run mac:app --install   # bauen und nach /Applications kopieren
set -eu

cd "$(dirname "$0")/.."
PROJECT="$PWD"
APP="$PROJECT/build/Bühnenpost.app"
INSTALLED="/Applications/Bühnenpost.app"
VERSION="$(bun -p 'require("./package.json").version')"
ARCH="$(uname -m)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

if [ "${1:-}" = "--install" ] && pgrep -f "$INSTALLED/Contents/MacOS/" >/dev/null; then
  echo "Bühnenpost läuft gerade – bitte zuerst beenden."; exit 1
fi

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources/server/web" "$APP/Contents/Resources/server/kalender" "$TMP/icon.iconset"

echo "Dashboard …"
# eigener Zielordner: web/dist gehört dem Server im Projektordner
bunx --bun vite build web --outDir "$APP/Contents/Resources/server/web/dist" --emptyOutDir --logLevel warn
cp -R stil "$APP/Contents/Resources/server/"
cp kalender/quellen.json "$APP/Contents/Resources/server/kalender/"

echo "Server …"
bun build --compile --minify-syntax --no-compile-autoload-dotenv --no-compile-autoload-bunfig \
  server/mac.ts --outfile "$APP/Contents/MacOS/buehnenpost-server" >/dev/null

echo "App …"
xcrun swiftc -O -swift-version 5 -target "$ARCH-apple-macos14.0" macos/main.swift -o "$APP/Contents/MacOS/Buehnenpost"
xcrun swift macos/icon.swift web/public/icon.svg "$TMP/icon.iconset"
iconutil -c icns "$TMP/icon.iconset" -o "$APP/Contents/Resources/AppIcon.icns"

PLIST="$APP/Contents/Info.plist"
cat > "$PLIST" <<PLISTEND
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleIdentifier</key><string>de.adriansailerart.buehnenpost</string>
  <key>CFBundleName</key><string>Bühnenpost</string>
  <key>CFBundleDisplayName</key><string>Bühnenpost</string>
  <key>CFBundleExecutable</key><string>Buehnenpost</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleDevelopmentRegion</key><string>de</string>
  <key>CFBundleShortVersionString</key><string>$VERSION</string>
  <key>CFBundleVersion</key><string>$VERSION</string>
  <key>LSMinimumSystemVersion</key><string>14.0</string>
  <key>LSApplicationCategoryType</key><string>public.app-category.productivity</string>
  <key>NSHighResolutionCapable</key><true/>
  <key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
</dict>
</plist>
PLISTEND
# Woher die Daten beim ersten Start übernommen werden können
plutil -insert BPProjectDir -string "$PROJECT" "$PLIST"

# Lokale Signatur ohne Entwicklerkonto – gilt auf diesem Mac
codesign --force --sign - "$APP/Contents/MacOS/buehnenpost-server"
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"

if [ "${1:-}" = "--install" ]; then
  rm -rf "$INSTALLED"
  ditto "$APP" "$INSTALLED"
  echo "Installiert: $INSTALLED"
else
  echo "Fertig: $APP"
fi
