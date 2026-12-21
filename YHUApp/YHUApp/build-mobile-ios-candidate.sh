#!/usr/bin/env bash
set -euo pipefail

# Build the same React/CSS as the website. Never modify the web checkout or native app.
[[ "$(uname -s)" == Darwin ]] || { echo "Use a macOS Xcode runner." >&2; exit 1; }
repo="$(git -C "$(dirname "$0")/../.." rev-parse --show-toplevel)"
sha="$(git -C "$repo" rev-parse HEAD)"
stage="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/yhu-mobile.XXXXXXXX")"
git -C "$repo" archive "$sha" -- frontend mobile-src public config scripts/build-mobile-public.js package.json package-lock.json capacitor.config.json assets YHUApp/YHUApp/ios-webkit-compat.js YHUApp/YHUApp/ios-webkit-deps | tar -xf - -C "$stage"
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-mobile-landing.cjs" | node - "$stage"
cd "$stage"

npm ci --ignore-scripts --no-audit --no-fund
npm --prefix frontend ci --include=dev --no-audit --no-fund
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-ipad-header.cjs" | node - "$stage"
npm --prefix YHUApp/YHUApp/ios-webkit-deps ci --ignore-scripts --no-audit --no-fund
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-iphone-academy.cjs" | node - "$stage"
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-mobile-polish.cjs" | node - "$stage"
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-workspace-loading.cjs" | node - "$stage"
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-ios-webkit.cjs" | node - "$stage"
npm run mobile:build

test -s mobile-public/index.html
test -s mobile-public/js/yh-native-runtime.js
test -s mobile-public/js/yh-native-session.js
test -s mobile-public/mobile-build.json
test -s mobile-public/licenses/dialog-polyfill.txt
for route in dashboard academy plaza federation business-chats profile wallet settings; do
  test -s "mobile-public/$route/index.html"
done
test ! -e mobile-public/uploads

npx --no-install cap add ios --packagemanager SPM
npx --no-install cap sync ios

# Capacitor creates a default white/blue launch image. Replace its storyboard
# in the generated iOS project only, with the approved YHU mark on navy.
python3 - <<'PY'
from pathlib import Path
import json, shutil, xml.etree.ElementTree as ET
root = Path('ios/App/App')
mark = root / 'Assets.xcassets/YHULaunchMark.imageset'
mark.mkdir(parents=True, exist_ok=True)
shutil.copyfile('mobile-public/pwa/yhu-gold-192.png', mark / 'mark.png')
(mark / 'Contents.json').write_text(json.dumps({'images':[{'filename':'mark.png','idiom':'universal'}], 'info':{'author':'xcode','version':1}}))
story = root / 'Base.lproj/LaunchScreen.storyboard'
xml = '''<?xml version="1.0" encoding="UTF-8"?>
<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" targetRuntime="iOS.CocoaTouch" useAutolayout="YES" launchScreen="YES" initialViewController="yhu-vc">
  <dependencies><deployment identifier="iOS"/><plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="21762"/></dependencies>
  <scenes><scene sceneID="yhu-scene"><objects>
    <viewController id="yhu-vc" sceneMemberID="viewController">
      <view key="view" contentMode="scaleToFill" id="yhu-root">
        <rect key="frame" x="0" y="0" width="390" height="844"/>
        <autoresizingMask key="autoresizingMask" widthSizable="YES" heightSizable="YES"/>
        <subviews><imageView userInteractionEnabled="NO" contentMode="scaleAspectFit" image="YHULaunchMark" translatesAutoresizingMaskIntoConstraints="NO" id="yhu-mark">
          <rect key="frame" x="155" y="382" width="80" height="80"/>
          <constraints><constraint firstAttribute="width" constant="80" id="yhu-width"/><constraint firstAttribute="height" constant="80" id="yhu-height"/></constraints>
        </imageView></subviews>
        <color key="backgroundColor" red="0.007843137" green="0.023529412" blue="0.090196078" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
        <constraints><constraint firstItem="yhu-mark" firstAttribute="centerX" secondItem="yhu-root" secondAttribute="centerX" id="yhu-x"/><constraint firstItem="yhu-mark" firstAttribute="centerY" secondItem="yhu-root" secondAttribute="centerY" id="yhu-y"/></constraints>
      </view>
    </viewController><placeholder placeholderIdentifier="IBFirstResponder" id="yhu-first" sceneMemberID="firstResponder"/>
  </objects></scene></scenes><resources><image name="YHULaunchMark" width="192" height="192"/></resources>
</document>
'''
ET.fromstring(xml)
story.write_text(xml)
# The Capacitor SplashScreen plugin can also use the default Splash asset.
splash = root / 'Assets.xcassets/Splash.imageset'
# Replace all fallback Splash images as well, using the same source artwork.
import subprocess
for entry in json.loads((splash / 'Contents.json').read_text()).get('images', []):
    if not entry.get('filename'): continue
    dest = splash / entry['filename']
    subprocess.run(['sips', '-z', '320', '320', str(mark / 'mark.png'), '--out', str(dest)], check=True)
    subprocess.run(['sips', '-p', '2732', '2732', '--padColor', '020617', str(dest)], check=True)
assert (mark / 'mark.png').stat().st_size > 0
PY
plist='ios/App/App/Info.plist'
/usr/libexec/PlistBuddy -c 'Add :NSCameraUsageDescription string Share video when you turn on the camera in a YHU call.' "$plist"
/usr/libexec/PlistBuddy -c 'Add :NSMicrophoneUsageDescription string Speak when you unmute in a YHU call.' "$plist"
/usr/libexec/PlistBuddy -c 'Add :NSPhotoLibraryUsageDescription string Select a profile photo for your YHU account.' "$plist"

# Preserve the existing YHU app icon.
iconpath='YHUApp/YHUApp/ios-native/YHUApp.swiftpm/Resources/Assets.xcassets/AppIcon.appiconset'
for file in Contents.json AppIcon-512@2x.png; do
  git -C "$repo" show "$sha:$iconpath/$file" > "ios/App/App/Assets.xcassets/AppIcon.appiconset/$file"
done
/usr/libexec/PlistBuddy -c 'Set :CFBundleDisplayName YHU' "$plist"

if [[ "${1:-}" == --prepare ]]; then
  : "${YHU_IOS_STAGE_FILE:?Set stage output file}"
  printf '%s\n' "$stage" > "$YHU_IOS_STAGE_FILE"
  exit 0
fi

# Simulator mode is unsigned.
xcodebuild -project ios/App/App.xcodeproj -scheme App -configuration Debug \
  -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$stage/DerivedData" \
  PRODUCT_BUNDLE_IDENTIFIER=com.younghustlersuniverse.app TARGETED_DEVICE_FAMILY=1,2 \
  IPHONEOS_DEPLOYMENT_TARGET=15.0 CODE_SIGNING_ALLOWED=NO \
  build | tee "${RUNNER_TEMP:-$stage}/yhu-mobile-xcode.log"

app="$stage/DerivedData/Build/Products/Debug-iphonesimulator/App.app"
test "$(plutil -extract CFBundleIdentifier raw -o - "$app/Info.plist")" = com.younghustlersuniverse.app
test "$(plutil -extract MinimumOSVersion raw -o - "$app/Info.plist")" = 15.0
test "$(plutil -extract UIDeviceFamily.0 raw -o - "$app/Info.plist")" = 1
test "$(plutil -extract UIDeviceFamily.1 raw -o - "$app/Info.plist")" = 2
test -s "$app/public/index.html"
if [[ -n "${GITHUB_OUTPUT:-}" ]]; then printf 'app=%s\n' "$app" >> "$GITHUB_OUTPUT"; fi
printf 'Mobile UI candidate compiled for %s\n' "$sha"
