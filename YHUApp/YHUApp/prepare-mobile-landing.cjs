'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')
const page = path.join(stage, 'frontend/src/features/landing/LandingAuthPage.jsx')
const source = fs.readFileSync(page, 'utf8')
const old = /(<div className="yh-l09-hero-actions">\s*)<Link to=\{joinPath\} className="yh-l09-primary"><YHUText value="Join YHU" \/><\/Link>\s*<a href="#divisions"><YHUText value=\{"\u25B7 Explore divisions"\} \/><\/a>/
if ((source.match(new RegExp(old.source, 'g')) || []).length !== 1) throw new Error('Unexpected live landing actions; review the iOS-only change')
const headerToggle = '<WebAppearanceToggle inHeader />'
if (source.split(headerToggle).length !== 2) throw new Error('Unexpected landing theme toggle; review the iOS-only change')
fs.writeFileSync(page, source.replace(headerToggle, '{landingVisible && <WebAppearanceToggle inHeader />}').replace(old, '$1<Link to={signInPath} className="yh-l09-primary"><YHUText value="Sign in" /></Link>\n                  <Link to={joinPath}><YHUText value="Join YHU" /></Link>'))

const appPath = path.join(stage, 'frontend/src/App.jsx')
const app = fs.readFileSync(appPath, 'utf8')
const floatingToggle = "{pathname !== '/' && <WebAppearanceToggle />}"
if (app.split(floatingToggle).length !== 2) throw new Error('Unexpected floating theme toggle; review the iOS-only change')
fs.writeFileSync(appPath, app.replace(floatingToggle,
  "{pathname !== '/' && !/^\\/(?:login|register)\\/?$/i.test(pathname) && <WebAppearanceToggle />}"))

// Keep the existing card's border. The extra metallic ::after is inside the
// scroll container, so on iOS its bottom edge travels over the form.
const trimPath = path.join(stage, 'public/css/yhu-metallic-lining.css')
const trim = fs.readFileSync(trimPath, 'utf8')
const registrationTrimSelector = /^[ \t]*\.yh-l10-signup-card,\r?\n/gm
if ((trim.match(registrationTrimSelector) || []).length !== 3) throw new Error('Unexpected registration trim selectors; review the iOS-only change')
fs.writeFileSync(trimPath, trim.replace(registrationTrimSelector, ''))

// iOS startup only: use the built React route and bound session restore.
// The native splash also needs a fallback if JavaScript never starts.
const sessionPath = path.join(stage, "mobile-src/js/yh-native-session.js")
let session = fs.readFileSync(sessionPath, "utf8").replace(/\r\n/g, "\n")
const rewriteSession = (anchor, replacement) => {
  if (session.split(anchor).length !== 2) throw new Error("Unexpected iOS session code; review the startup fix")
  session = session.replace(anchor, replacement)
}
rewriteSession("Use the actual bundled HTML file directly.", "Use the bundled React dashboard route.")
rewriteSession("'/dashboard.html'", "'/dashboard'")
rewriteSession("        const result =\n            await validateStoredSession(\n                token\n            );", [
  "        let timer;",
  "        const result = await Promise.race([",
  "            validateStoredSession(token),",
  "            new Promise(resolve => {",
  "                timer = setTimeout(() => resolve({ valid: false, transient: true, reason: 'startup-timeout' }), 5000);",
  "            })",
  "        ]).finally(() => clearTimeout(timer));"
].join("\n"))
rewriteSession("    function boot() {\n        void restoreNativeSession();\n    }", [
  "    function boot() {",
  "        if (isNativeApp() && !isAuthEntryPage()) {",
  "            void releaseNativeSplash('app-route-ready');",
  "            return;",
  "        }",
  "        void restoreNativeSession();",
  "    }"
].join("\n"))
rewriteSession("    function clearInvalidNativeAuth() {", "    function clearInvalidNativeAuth() {\n        void window.YHUPersistentSession?.forget?.();")
fs.writeFileSync(sessionPath, session)

// Invalidate the native refresh credential whenever shared React clears auth.
const apiClientPath=path.join(stage,"frontend/src/services/api/apiClient.js")
const apiClient=fs.readFileSync(apiClientPath,"utf8")
const clearAnchor="function clearInvalidSessionState() {"
if(apiClient.split(clearAnchor).length!==2) throw new Error("Unexpected shared auth clear function")
fs.writeFileSync(apiClientPath,apiClient.replace(clearAnchor,clearAnchor+"\n  void window.YHUPersistentSession?.forget?.()"))

const capacitorPath = path.join(stage, "capacitor.config.json")
const capacitor = JSON.parse(fs.readFileSync(capacitorPath, "utf8"))
if (capacitor.plugins?.SplashScreen?.launchAutoHide !== false) throw new Error("Unexpected iOS splash configuration")
capacitor.plugins.SplashScreen.launchAutoHide = true
capacitor.plugins.SplashScreen.launchShowDuration = 6500
fs.writeFileSync(capacitorPath, JSON.stringify(capacitor, null, 2) + "\n")
