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
