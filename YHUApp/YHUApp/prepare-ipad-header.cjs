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
  const original = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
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
  () => {})

rewrite('frontend/src/features/dashboard/DashboardHeader.css', css => css + [
  '',
  // Keep the existing nav and search controls, but share one row at all iPad widths.
  'html[data-yhu-ipad] .yhu-dashboard-global-header {',
  '  --yhu-ipad-header-inset: max(10px, env(safe-area-inset-left), env(safe-area-inset-right));',
  '  --yhu-mobile-trigger-size: 44px;',
  '  --yhu-mobile-header-gap: 8px;',
  '  display: grid; grid-template-columns: auto 36px minmax(0, 1fr) 38px 38px 44px;',
  '  grid-template-rows: minmax(44px, auto);',
  '  align-items: center; gap: 8px; padding: 8px var(--yhu-ipad-header-inset);',
  '}',
  'html[data-yhu-ipad] .yhu-dashboard-global-header > :is(.yhu-global-nav, .yhu-header-actions) { display: contents; }',
  'html[data-yhu-ipad] .yhu-global-nav > .yhu-nav-brand { grid-area: 1 / 1; justify-self: start; }',
  'html[data-yhu-ipad] .yhu-global-nav > .yhu-appearance-toggle--header { grid-area: 1 / 2; }',
  'html[data-yhu-ipad] .yhu-header-actions > #yh-dashboard-top-search-form {',
  '  grid-area: 1 / 3; justify-self: end; display: flex; width: 100%; max-width: 380px; min-width: 0; margin: 0;',
  '}',
  'html[data-yhu-ipad] .yhu-header-actions #yh-dashboard-top-search-input { flex: 1 1 0%; min-width: 0; width: 100%; text-overflow: ellipsis; }',
  'html[data-yhu-ipad] .yhu-header-actions > .yhu-header-profile { grid-area: 1 / 4; }',
  'html[data-yhu-ipad] .yhu-header-actions > #notif-bell { grid-area: 1 / 5; }',
  'html[data-yhu-ipad] .yhu-global-nav > .yhu-nav-trigger { grid-area: 1 / 6; min-height: 44px; margin: 0; }',
  'html[data-yhu-ipad] .yhu-global-nav > .yhu-nav-primary {',
  '  grid-area: auto; inset-block-start: calc(100% + 6px); inset-inline-end: var(--yhu-ipad-header-inset);',
  '  width: min(248px, calc(100% - var(--yhu-ipad-header-inset) * 2));',
  '}',
  '@media (max-width: 640px) {',
  '  html[data-yhu-ipad] .yhu-dashboard-global-header #yh-dashboard-top-search-btn { display: none; }',
  '}',
  '@media (max-width: 430px) {',
  '  html[data-yhu-ipad] .yhu-dashboard-global-header .yhu-nav-brand > span {',
  '    position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%);',
  '  }',
  '}',
  ''
].join('\n'))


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

const academy = '[data-yh-dashboard-react-surface="academy-messages"]'
const plaza = '[data-yh-dashboard-react-surface="plazas-conversations"]'
const inbox = '#yh-dashboard-messages-workspace'
const business = '[data-yh-dashboard-react-surface="business-chats"][data-business-view="conversations"]'

function scopedLayout(relative, rules) {
  rewrite('frontend/src/features/' + relative, css => {
    const root = postcss.parse(css)
    const layout = postcss.parse(rules)
    layout.walkRules(rule => {
      rule.selectors = rule.selectors.map(selector => selector.startsWith('html:')
        ? selector.replace(/^html/, 'html[data-yhu-ipad]')
        : 'html[data-yhu-ipad] ' + selector)
    })
    root.append(layout)
    return root.toString()
  })
}

// Reuse the room state and existing Back actions. Each workspace has a single
// visible pane; the list/history scrolls inside it rather than moving the composer.
rewrite('frontend/src/features/academy/AcademyShell.jsx', source => replaceOnce(source,
  'data-yh-react-academy-shell="standalone" data-yhu-live-section=',
  'data-yh-react-academy-shell="standalone" data-yhu-ios-messages={sectionId === "messages" ? "true" : undefined} data-yhu-live-section='))
rewrite('frontend/src/features/plaza/PlazaStandaloneShell.jsx', source => replaceOnce(source,
  '<main className="yhu-plaza-spa-main">\n        <section className="yh-plaza-workspace-card">',
  '<main className="yhu-plaza-spa-main" data-yhu-ios-messages={sectionId === "conversations" ? "true" : undefined}>\n        <section className="yh-plaza-workspace-card">'))

scopedLayout('academy/AcademyShell.css', `
  .yhu-academy-p1[data-yhu-ios-messages] #academy-wrapper { padding: 0; min-height: 0; }
  .yhu-academy-p1[data-yhu-ios-messages] #academy-wrapper > .yh-main-chat {
    display: flex; flex-direction: column; min-height: 0;
    padding: 0; overflow: hidden;
  }
  .yhu-academy-p1 ${academy} {
    box-sizing: border-box; flex: 1 1 0; min-height: 0;
    padding: 10px 10px 0;
  }
  .yhu-academy-p1 ${academy} .academy-messages-react-shell {
    flex: 1 1 0; grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr); display: grid;
    height: auto; min-height: 0;
  }
  .yhu-academy-p1 ${academy} .academy-messages-react-inbox { border-inline-end: 0; }
  .yhu-academy-p1 ${academy} :is(.academy-messages-react-inbox.has-active-room, .academy-messages-react-thread:not(.is-open)) {
    display: none;
  }
  .yhu-academy-p1 ${academy} .academy-messages-react-thread.is-open { display: flex; height: 100%; }
  .yhu-academy-p1 ${academy} .academy-messages-mobile-back {
    display: inline-flex; align-items: center; justify-content: center; min-height: 44px;
  }
  .yhu-academy-p1 ${academy} .academy-messages-thread-head {
    justify-content: flex-start;
  }
  .yhu-academy-p1 ${academy} .academy-messages-thread-composer {
    padding-block-end: max(10px, env(safe-area-inset-bottom, 0px));
  }
`)

// Universal Inbox uses the universal-inbox workspace key but the layout's shared
// communication frame expects messages. Only the staged iPad app gets this
// marker; the web and iPhone keep their existing workspace markup.
rewrite('frontend/src/features/dashboard/DashboardPage.jsx', source => replaceOnce(source,
  "activeWorkspace?.key === 'business-chats'\n          ? activeWorkspace.key\n          : undefined",
  "activeWorkspace?.key === 'business-chats'\n          ? activeWorkspace.key\n          : activeWorkspace?.key === 'universal-inbox' && document.documentElement.hasAttribute('data-yhu-ipad')\n            ? 'messages'\n            : undefined"))

scopedLayout('messages/UniversalInboxAcademyStyle.css', `
  .yhu-dashboard-header-layout > main.yh-dashboard-react-main[data-yhu-communication-workspace="messages"] {
    box-sizing: border-box; display: flex; flex-direction: column; flex: 1 1 0;
    width: 100%; height: auto; min-height: 0; min-width: 0; overflow: hidden;
    padding: 10px 10px max(8px, env(safe-area-inset-bottom, 0px));
  }
  ${inbox}, ${inbox} > .yh-dashboard-system-workspace-content,
  ${inbox} .yh-dashboard-dm-shell {
    box-sizing: border-box; display: flex; flex-direction: column;
    flex: 1 1 0; width: 100%; height: auto; min-height: 0; min-width: 0;
    padding: 0; margin-block: 0; overflow: hidden;
  }
  body[data-yh-unified-workspace="messages"] ${inbox} .yh-dashboard-dm-layout {
    display: grid; flex: 1 1 0;
    grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr);
    height: auto; min-height: 0;
  }
  body[data-yh-view="hub"][data-yh-page="dashboard"][data-yh-unified-workspace="messages"]
  ${inbox}[data-yh-dm-thread-open] .yh-dashboard-dm-layout {
    grid-template-columns: minmax(0, 1fr);
    height: auto;
  }
  body[data-yh-view="hub"][data-yh-page="dashboard"][data-yh-unified-workspace="messages"]
  ${inbox}[data-yh-dm-thread-open="true"] .yh-dashboard-dm-inbox,
  ${inbox}[data-yh-dm-thread-open="false"] .yh-dashboard-dm-thread {
    display: none;
  }
  ${inbox} .yh-dashboard-dm-inbox { border-inline-end: 0; }
  ${inbox}[data-yh-dm-thread-open="true"] .yh-dashboard-dm-thread {
    display: flex; padding: 0; min-height: 0; overflow: hidden;
  }
  ${inbox} .yh-dashboard-dm-active {
    flex: 1 1 0; display: grid; grid-template-rows: auto minmax(0, 1fr) auto;
    height: auto; min-height: 0; width: 100%;
  }
  ${inbox} .yh-dashboard-dm-thread-head { display: flex; align-items: center; }
  ${inbox} .yh-dashboard-dm-thread-person { flex: 1 1 auto; min-width: 0; }
  body[data-yh-view="hub"][data-yh-page="dashboard"] ${inbox} .yh-dashboard-dm-mobile-back {
    display: inline-grid; flex: none; place-items: center; min-width: 44px; min-height: 44px;
  }
  ${inbox} .yh-dashboard-dm-message-list { min-height: 0; overflow-y: auto; }
  ${inbox} .yh-dashboard-dm-composer { padding-block-end: max(8px, env(safe-area-inset-bottom, 0px)); }
`)

scopedLayout('plaza/PlazaConversationsWorkspace.css', `
  .yhu-plaza-spa-main[data-yhu-ios-messages] {
    display: flex; flex-direction: column; min-height: 0; overflow: hidden;
  }
  .yhu-plaza-spa-main[data-yhu-ios-messages] > .yh-plaza-workspace-card {
    display: flex; flex-direction: column; flex: 1 1 0; min-height: 0; padding: 0;
  }
  ${plaza} { flex: 1 1 0; padding: 10px 10px 0; }
  ${plaza} .yh-plaza-conversations-shell {
    flex: 1 1 0; height: auto; min-height: 0;
    grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr);
  }
  ${plaza} .yh-plaza-conversation-list-pane { border-inline-end: 0; }
  ${plaza} .yh-plaza-conversation-thread-pane { height: auto; }
  ${plaza} .yh-plaza-conversations-shell[data-thread-open="true"] .yh-plaza-conversation-list-pane,
  ${plaza} .yh-plaza-conversations-shell[data-thread-open="false"] .yh-plaza-conversation-thread-pane {
    display: none;
  }
  ${plaza} .yh-plaza-inbox-back { display: grid; min-width: 44px; min-height: 44px; }
  ${plaza} .yh-plaza-conversation-reply-form { padding-block-end: max(8px, env(safe-area-inset-bottom, 0px)); }
`)

// Business Chats already has a focused, keyboard-aware full-screen thread.
// Opt iPad into that exact state machine instead of making a second composer.
rewrite('frontend/src/features/business-chats/BusinessChatsWorkspace.jsx', source => {
  const ipad = 'document.documentElement.hasAttribute("data-yhu-ipad")'
  return replaceOnce(replaceOnce(source,
    "useState(() => window.matchMedia('(max-width: 768px)').matches)",
    "useState(() => " + ipad + " || window.matchMedia('(max-width: 768px)').matches)"),
    'setIsMobileChatLayout(query.matches)', 'setIsMobileChatLayout(' + ipad + ' || query.matches)')
})
rewrite('frontend/src/features/business-chats/BusinessChatsWorkspace.css', css => {
  const root = postcss.parse(css)
  const mobileRules = []
  root.walkAtRules('media', media => {
    if (media.params !== '(max-width: 768px)') return
    media.walkRules(rule => {
      if (rule.selector === '.yh-business-chat-thread.is-mobile-screen') mobileRules.push(media)
    })
  })
  if (mobileRules.length !== 1) throw new Error('Business chat full-screen rules missing')
  const copy = mobileRules[0].clone({params: 'not all and (max-width: 768px)'})
  copy.walkRules(rule => {
    rule.selectors = rule.selectors.map(selector => selector.startsWith('html:')
      ? selector.replace(/^html/, 'html[data-yhu-ipad]')
      : 'html[data-yhu-ipad] ' + selector)
  })
  root.append(copy)
  return root.toString()
})
scopedLayout('business-chats/BusinessChatsWorkspace.css', `
  ${business} .yh-business-chats-shell { padding-block-end: 0; }
  ${business} .yh-business-chat-conversation-layout {
    display: grid; grid-template-columns: minmax(0, 1fr); height: auto; min-height: 0;
  }
  ${business} .yh-business-chat-thread-list {
    width: 100%; max-height: none;
  }
`)
