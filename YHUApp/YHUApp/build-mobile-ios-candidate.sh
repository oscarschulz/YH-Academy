#!/usr/bin/env bash
set -euo pipefail

# Build the same React/CSS as the website. Never modify the web checkout or native app.
[[ "$(uname -s)" == Darwin ]] || { echo "Use a macOS Xcode runner." >&2; exit 1; }
repo="$(git -C "$(dirname "$0")/../.." rev-parse --show-toplevel)"
sha="$(git -C "$repo" rev-parse HEAD)"
node --test "$repo/tests/yhu-native-persistent-session.test.cjs" "$repo/tests/yhu-mobile-toast-checkout.test.cjs" "$repo/tests/yhu-badge-eligibility.test.cjs"
stage="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/yhu-mobile.XXXXXXXX")"
git -C "$repo" archive "$sha" -- frontend mobile-src public config scripts/build-mobile-public.js package.json package-lock.json capacitor.config.json assets YHUApp/YHUApp/ios-webkit-compat.js YHUApp/YHUApp/ios-webkit-deps YHUApp/YHUApp/asset/newlogojpg.jpg | tar -xf - -C "$stage"
git -C "$repo" show "$sha:YHUApp/YHUApp/prepare-mobile-landing.cjs" | node - "$stage"
cd "$stage"

npm ci --ignore-scripts --no-audit --no-fund
npm --prefix frontend ci --include=dev --no-audit --no-fund
YHU_STAGE_POSTCSS_ROOT="$stage" node --test "$repo/tests/yhu-ipad-universal-inbox.test.cjs"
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

# Register the app-local Capacitor Keychain session plugin, only in the staged iOS target.
printf '\n' >> ios/App/App/AppDelegate.swift
git -C "$repo" show "$sha:YHUApp/YHUApp/YHUPersistentSession.swift" >> ios/App/App/AppDelegate.swift
python3 - <<'PY'
from pathlib import Path
import re
p = Path('ios/App/App/Base.lproj/Main.storyboard')
s = p.read_text()
pattern = r'customClass="CAPBridgeViewController"\s+customModule="Capacitor"'
s, count = re.subn(pattern, 'customClass="YHUPersistentSessionViewController" customModule="App" customModuleProvider="target"', s)
assert count == 1, 'Unexpected native bridge storyboard'
p.write_text(s)
# Capacitor 8 creates its bridge programmatically in SceneDelegate as well.
scene = Path('ios/App/App/SceneDelegate.swift')
if scene.exists():
    code = scene.read_text()
    assert code.count('CAPBridgeViewController()') == 1, 'Unexpected SceneDelegate bridge'
    scene.write_text(code.replace('CAPBridgeViewController()', 'YHUPersistentSessionViewController()'))
PY

# Keep Capacitor's proven LaunchScreen.storyboard unchanged. Replace only its
# referenced Splash images with the exact approved cosmic YHU gold artwork.
# The source is square and stays square; aspect-fill keeps the logo centered.
python3 - <<'PY'
from pathlib import Path
import json, subprocess, xml.etree.ElementTree as ET
root = Path('ios/App/App')
story = root / 'Base.lproj/LaunchScreen.storyboard'
original = story.read_bytes()
assert any(e.get('image') == 'Splash' for e in ET.fromstring(original).iter()), 'Unexpected Capacitor launch asset'
source = Path('YHUApp/YHUApp/asset/newlogojpg.jpg')
assert source.is_file(), 'Approved YHU startup artwork missing'
splash = root / 'Assets.xcassets/Splash.imageset'
entries = [e['filename'] for e in json.loads((splash / 'Contents.json').read_text())['images'] if e.get('filename')]
assert entries, 'Missing generated splash images'
for name in entries:
    dest = splash / name
    assert dest.parent == splash and dest.suffix == '.png'
    subprocess.run(['sips', '-s', 'format', 'png', '-z', '2732', '2732', str(source), '--out', str(dest)], check=True)
    assert dest.stat().st_size > 0
assert story.read_bytes() == original, 'Launch storyboard changed unexpectedly'
print('YHU branded Splash images ready; generated storyboard unchanged')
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
