'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')

function rewrite(relative, transform) {
  const file = path.join(stage, relative)
  const before = fs.readFileSync(file, 'utf8')
  const after = transform(before)
  if (before === after) throw new Error('iOS WebKit patch did not apply: ' + relative)
  fs.writeFileSync(file, after)
}

function replaceOnce(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw new Error('Unexpected iOS WebKit layout: ' + anchor)
  return source.replace(anchor, () => replacement)
}

// Vite's default Safari target is newer than the app's 15.0 deployment target.
// This modifies the isolated archive only; it never modifies the site's config.
rewrite('frontend/vite.config.js', source => replaceOnce(source, 'build: { copyPublicDir: false }',
  "build: { copyPublicDir: false, target: ['safari15', 'ios15'], cssTarget: ['safari15', 'ios15'] }"))

const compat = path.join(stage, 'YHUApp/YHUApp')
const dep = path.join(compat, 'ios-webkit-deps/node_modules/dialog-polyfill/dist')
const shim = fs.readFileSync(path.join(compat, 'ios-webkit-compat.js'), 'utf8')
const dialogs = fs.readFileSync(path.join(dep, 'dialog-polyfill.js'), 'utf8')
fs.mkdirSync(path.join(stage, 'mobile-src/licenses'), { recursive: true })
fs.copyFileSync(path.join(dep, '../LICENSE'), path.join(stage, 'mobile-src/licenses/dialog-polyfill.txt'))
const nativeDialogCheck = '!(window.HTMLDialogElement && typeof window.HTMLDialogElement.prototype.showModal === "function")'
rewrite('mobile-src/js/yh-native-runtime.js', source =>
  'if (' + nativeDialogCheck + ') {\ndocument.documentElement.setAttribute("data-yhu-ios-dialog-compat", "");\n' + dialogs + '\n}\n' + shim + '\n;\n' + source)
const postcss = require('node:module').createRequire(path.join(stage, 'frontend/package.json'))('postcss')
const dialogCss = postcss.parse(fs.readFileSync(path.join(dep, 'dialog-polyfill.css'), 'utf8'))
dialogCss.walkRules(rule => { rule.selectors = rule.selectors.map(selector => ':where(html[data-yhu-ios-dialog-compat]) ' + selector) })
fs.writeFileSync(path.join(stage, 'frontend/src/yhu-ios-dialog-polyfill.css'), dialogCss.toString())
rewrite('frontend/src/main.jsx', source => "import './yhu-ios-dialog-polyfill.css'\n" + source)

// Register each dialog synchronously on first use (including React effects),
// not via a mutation observer racing the first click.
let replacements = 0
function patchDialogs(relative) {
  for (const entry of fs.readdirSync(path.join(stage, relative), { withFileTypes: true })) {
    const name = path.join(relative, entry.name)
    if (entry.isDirectory()) patchDialogs(name)
    if (!entry.isFile() || !/\.[cm]?jsx?$/.test(name)) continue
    const file = path.join(stage, name)
    const before = fs.readFileSync(file, 'utf8')
    const after = before.replace(/(?<![\w$.])([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)(?:\?\.|\.)showModal\(\)/g, (_, receiver) => {
      replacements++
      return 'window.YHShowAppDialog(' + receiver + ')'
    })
    if (before !== after) fs.writeFileSync(file, after)
  }
}
patchDialogs('frontend/src')
if (replacements < 10) throw new Error('Missing dialog call sites in app source')

function modernCssFallbacks(root, { AtRule }) {
  const dynamicUnits = /(\d)(?:[dsl])(vh|vw|vmin|vmax)\b/gi
  const fallbackValue = value => value.replace(dynamicUnits, '$1$2')
  const original = []
  root.walkRules(rule => { original.push(rule) })
  for (const rule of original) {
    let custom
    rule.walkDecls(decl => {
      const value = fallbackValue(decl.value)
      if (value === decl.value || decl.parent !== rule) return
      if (decl.prop.startsWith('--')) {
        if (!custom) custom = rule.clone({ nodes: [] })
        custom.append(decl.clone({ value }))
      } else {
        decl.cloneBefore({ value })
      }
    })
    if (custom) {
      const supports = new AtRule({ name: 'supports', params: 'not (height: 1dvh)' })
      supports.append(custom)
      rule.after(supports)
    }
    const backdrop = rule.selectors.filter(selector => selector.includes('::backdrop'))
    if (backdrop.length) {
      rule.cloneAfter({ selector: backdrop.map(selector =>
        selector.replace(/::backdrop/g, '[data-yhu-dialog-polyfill] + .backdrop')).join(', ') })
    }
  }
}

rewrite('frontend/postcss.config.cjs', source => replaceOnce(source, 'plugins: {}',
  "plugins: [{ postcssPlugin: 'yhu-ios15-fallbacks', Once: " + modernCssFallbacks.toString() + ' }]'))
