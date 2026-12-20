'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')
const page = path.join(stage, 'frontend/src/features/landing/LandingAuthPage.jsx')
const source = fs.readFileSync(page, 'utf8')
const old = /(<div className="yh-l09-hero-actions">\s*)<Link to=\{joinPath\} className="yh-l09-primary"><YHUText value="Join YHU" \/><\/Link>\s*<a href="#divisions"><YHUText value=\{"\u25B7 Explore divisions"\} \/><\/a>/
if ((source.match(new RegExp(old.source, 'g')) || []).length !== 1) throw new Error('Unexpected live landing actions; review the iOS-only change')
fs.writeFileSync(page, source.replace(old, '$1<Link to={signInPath} className="yh-l09-primary"><YHUText value="Sign in" /></Link>\n                  <Link to={joinPath}><YHUText value="Join YHU" /></Link>'))
