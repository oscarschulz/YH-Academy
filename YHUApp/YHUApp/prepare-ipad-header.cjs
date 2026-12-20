'use strict'
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')

const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')
const postcss = createRequire(path.join(stage, 'frontend/package.json'))('postcss')
const marker = ':where(html[data-yhu-ipad])'

function rewrite(relative, transform) {
  const file = path.join(stage, relative)
  const original = fs.readFileSync(file, 'utf8')
  const output = transform(original)
  if (original === output) throw new Error('No iPad change applied to ' + relative)
  fs.writeFileSync(file, output)
}

function replaceOnce(source, old, value) {
  if (source.split(old).length !== 2) throw new Error('Unexpected iPad navigation anchor: ' + old)
  return source.replace(old, () => value)
}

// Set before React mounts. MacIntel with touch is iPadOS advertising the desktop
// UA; ordinary web (including iPad Safari) and iPhone never get the marker.
rewrite('mobile-src/js/yh-native-runtime.js', source => [
  ';(() => {',
  '  const { userAgent, platform, maxTouchPoints } = navigator',
  '  const ipad = /\\biPad\\b/i.test(userAgent) || (platform === "MacIntel" && maxTouchPoints > 1)',
  '  if (location.protocol === "capacitor:" && ipad) document.documentElement.dataset.yhuIpad = "true"',
  '})()',
  ';',
  source
].join('\n'))

// Reuse the existing accessible compact menus, but only their header rules.
// Keep the original breakpoint and preserve the tablet workspace/body layout.
function enableDropdown(relative, breakpoint, anchor, include, configure = () => {}) {
  rewrite('frontend/src/features/' + relative, css => {
    const root = postcss.parse(css)
    const media = []
    root.walkAtRules('media', rule => {
      if (rule.params.replace(/\s/g, '') !== '(max-width:' + breakpoint + 'px)') return
      rule.walkRules(candidate => {
        if (candidate.selector === anchor && !media.includes(rule)) media.push(rule)
      })
    })
    if (media.length !== 1) throw new Error('Unexpected compact menu source: ' + relative)
    const extra = media[0].clone({ params: 'not all and (max-width: ' + breakpoint + 'px)' })
    let selected = 0
    extra.walkRules(rule => {
      if (!include(rule.selector)) return rule.remove()
      selected++
      rule.selectors = rule.selectors.map(selector => marker + ' ' + selector)
    })
    configure(extra)
    if (selected < 3) throw new Error('Incomplete compact menu source: ' + relative)
    // Place after the original breakpoint so desktop-only controls remain
    // hidden only where the existing compact rules say they should.
    media[0].after(extra)
    return root.toString()
  })
}

enableDropdown('plaza/PlazaShell.css', 768, '.yhu-plaza-spa-header',
  selector => !selector.includes('.yhu-plaza-spa-main'))
rewrite('frontend/src/features/plaza/PlazaShell.css', source => replaceOnce(source,
  '@media (min-width: 769px) {\n  .yhu-plaza-spa-menu-toggle',
  '@media (min-width: 769px) {\n  :where(html:not([data-yhu-ipad])) .yhu-plaza-spa-menu-toggle'))
enableDropdown('federation/FederationShell.css', 768, '.yhu-fed-spa-header', () => true)
// The base desktop stylesheet hides the back link inside Federation's dropdown.
rewrite('frontend/src/features/federation/FederationShell.css', source => replaceOnce(source,
  '.yhu-fed-spa-mobile-back { display: none; }',
  ':where(html:not([data-yhu-ipad])) .yhu-fed-spa-mobile-back { display: none; }'))
enableDropdown('academy/AcademyShell.css', 1240,
  '.dashboard-layout[data-yh-react-academy-shell="standalone"] > .yhu-academy-native-header > .academy-mobile-nav-drawer-top',
  () => true)
enableDropdown('dashboard/DashboardHeader.css', 768, '.yhu-nav-primary.is-open',
  selector => /yhu-nav-(?:trigger|primary|link|division|menu|account)|yhu-appearance-toggle/.test(selector)
    && selector !== '.yhu-global-nav, .yhu-header-actions',
  extra => {
    extra.walkRules(rule => {
      if (rule.selector === marker + ' .yhu-nav-trigger') {
        rule.walkDecls(decl => {
          if (decl.prop === 'width') decl.value = '44px'
          if (decl.prop === 'margin') decl.value = '0 0 0 auto'
        })
      }
      if (rule.selector === marker + ' .yhu-nav-primary') {
        rule.walkDecls('inset-block-start', decl => { decl.value = 'calc(100% + 8px)' })
      }
    })
  })
enableDropdown('landing/LandingAuthPage.css', 650, '.yh-l09-menu-toggle',
  selector => /yh-l09-(?:nav-links|menu-toggle|mobile-menu)/.test(selector),
  extra => {
    extra.walkRules(rule => {
      if (rule.selector !== marker + ' .yh-l09-mobile-menu') return
      rule.walkDecls(decl => {
        if (decl.prop === 'top') decl.value = 'calc(100% + 6px)'
        if (decl.prop === 'left') decl.value = 'auto'
      })
      rule.append({ prop: 'width', value: 'min(280px, 100%)' })
    })
  })

rewrite('frontend/src/features/federation/FederationStandaloneShell.jsx', source => {
  const old = '    const mobile = window.matchMedia("(max-width: 768px)")'
  return replaceOnce(source, old, old + '\n    const compactMenu = () => mobile.matches || document.documentElement.hasAttribute("data-yhu-ipad")')
    .replaceAll('mobile.matches &&', 'compactMenu() &&')
    .replaceAll('!mobile.matches', '!compactMenu()')
    .replace('if (!event.matches) setMobileMenuOpen(false)', 'if (!event.matches && !compactMenu()) setMobileMenuOpen(false)')
})

rewrite('frontend/src/features/academy/AcademyShell.css', source => source + [
  '',
  marker + ' .dashboard-layout.yh-academy-react-shell > nav.yhu-academy-native-header {',
  '  grid-template-columns: minmax(0, 1fr) max-content;',
  '}',
  marker + ' .dashboard-layout.yh-academy-react-shell > nav.yhu-academy-native-header :is(.academy-channel-list, .academy-universe-return-actions) { display: none; }',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-header-progress { grid-area: 1 / 2; }',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-mobile-nav-drawer { display: block; position: static; }',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-mobile-nav-toggle {',
  '  display: grid; place-items: center; width: 44px; min-height: 44px;',
  '  border: 1px solid var(--yhu-web-edge); border-radius: 9px; color: var(--yhu-web-text);',
  '  background: var(--yhu-web-surface);',
  '}',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-mobile-nav-menu {',
  '  display: grid; gap: 4px; position: absolute; z-index: 5;',
  '  inset: calc(100% + 6px) auto auto 12px; width: min(248px, calc(100% - 24px));',
  '  max-height: min(65dvh, calc(100dvh - 84px)); overflow: auto; overscroll-behavior: contain;',
  '  padding: 6px; border: 1px solid var(--yhu-web-edge); border-radius: 12px;',
  '  color: var(--yhu-web-text); background: var(--yhu-web-surface); box-shadow: var(--yhu-web-shadow);',
  '}',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-mobile-nav-item {',
  '  display: flex; gap: 8px; align-items: center; min-height: 44px; padding: 7px 10px;',
  '  color: var(--yhu-web-text); background: var(--yhu-web-surface); text-align: start;',
  '  border: 1px solid var(--yhu-web-edge); border-radius: 8px;',
  '}',
  marker + ' .yh-academy-react-shell .yhu-academy-native-header .academy-mobile-nav-item:is(:hover, [aria-current="page"]) { background: var(--yhu-web-hover); }',
  ''
].join('\n'))
