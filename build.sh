#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
WORKSPACE="$(cd "$ROOT/.." && pwd)"
WEB="$ROOT/web"
APP="$ROOT/build/时迹.app"
DIST="$ROOT/dist"
CONTENTS="$APP/Contents"
VERSION="$(tr -d '\n\r' < "$ROOT/VERSION")"

rm -rf "$APP"
mkdir -p "$CONTENTS/MacOS" "$CONTENTS/Resources/web" "$DIST"

cp "$ROOT/Resources/Info.plist" "$CONTENTS/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $VERSION" "$CONTENTS/Info.plist"
/usr/libexec/PlistBuddy -c "Set :CFBundleVersion $(date +%Y%m%d%H%M)" "$CONTENTS/Info.plist"
cp "$ROOT/Resources/AppIcon.icns" "$CONTENTS/Resources/AppIcon.icns"

# Web 资源（不复制 Demo 截图/文档/构建产物）
cp -R "$WEB/css" "$CONTENTS/Resources/web/"
cp -R "$WEB/js" "$CONTENTS/Resources/web/"
cp -R "$WEB/assets" "$CONTENTS/Resources/web/"
cp "$WEB/native.html" "$CONTENTS/Resources/web/native.html"

export SWIFT_MODULE_CACHE_PATH=/tmp/shiji-swift-module-cache
export CLANG_MODULE_CACHE_PATH=/tmp/shiji-swift-module-cache
mkdir -p "$SWIFT_MODULE_CACHE_PATH"

swiftc -swift-version 5 -O -module-cache-path "$SWIFT_MODULE_CACHE_PATH" \
  -framework Cocoa -framework WebKit -framework CoreGraphics -framework CoreAudio -framework UserNotifications \
  "$ROOT/Sources/main.swift" \
  "$ROOT/Sources/Collector.swift" \
  "$ROOT/Sources/UsageStore.swift" \
  "$ROOT/Sources/AppCatalog.swift" \
  "$ROOT/Sources/MediaDetector.swift" \
  "$ROOT/Sources/LoginItem.swift" \
  "$ROOT/Sources/HealthImporter.swift" \
  "$ROOT/Sources/AudioMonitor.swift" \
  "$ROOT/Sources/PomodoroManager.swift" \
  "$ROOT/Sources/CorrectionMemory.swift" \
  "$ROOT/Sources/AIClient.swift" \
  -o "$CONTENTS/MacOS/Shiji"

chmod +x "$CONTENTS/MacOS/Shiji"
codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
/usr/bin/ditto -c -k --sequesterRsrc --keepParent "$APP" "$DIST/时迹-macOS-${VERSION}.zip"
echo "✓ $APP"
echo "✓ $DIST/时迹-macOS-${VERSION}.zip"
