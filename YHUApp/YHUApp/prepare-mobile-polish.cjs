'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')

function rewrite(file, transform) {
  const target = path.join(stage, 'frontend/src', file)
  const before = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n')
  const after = transform(before)
  if (before === after) throw new Error('No iOS polish applied: ' + file)
  fs.writeFileSync(target, after)
}
function once(source, anchor, next) {
  if (source.split(anchor).length !== 2) throw new Error('Unexpected iOS polish anchor: ' + anchor)
  return source.replace(anchor, () => next)
}
const phone = 'html[data-yhu-iphone]'

// Keep just one safe-area/Coach clearance below the Missions hub. Previously
// the nested content added another 90 pixels underneath the workspace.
rewrite('features/academy/AcademyMissionsWorkspace.jsx', source => {
  const anchor = '  return (\n    <section\n      className="yh-dashboard-react-workspace yh-dashboard-react-academy-workspace"\n      data-yh-dashboard-react-surface="academy-missions"'
  return once(source, anchor, anchor + '\n      data-yhu-missions-hub={mode === "hub" && !recruitmentOpen ? "true" : undefined}')
})
rewrite('features/academy/AcademyShell.jsx', source => {
  const key = 'data-yh-react-academy-shell="standalone" data-yhu-ios-messages={sectionId === "messages" ? "true" : undefined}'
  source = once(source, key, key + ' data-yhu-ios-missions={sectionId === "missions" ? "true" : undefined}')
  source = once(source, 'AcademyCoachLauncher({ onToast, floating = false })', 'AcademyCoachLauncher({ onToast, floating = false, iosMissions = false })')
  source = once(source, "className={floating ? 'yhu-academy-assistant-launcher' : 'academy-react-progress-link'}",
    "className={floating ? 'yhu-academy-assistant-launcher' : 'academy-react-progress-link'}\n      data-yhu-ios-missions-coach={iosMissions ? 'true' : undefined}")
  return once(source, '<AcademyCoachLauncher onToast={onToast} floating />',
    '<AcademyCoachLauncher onToast={onToast} floating iosMissions={sectionId === "missions"} />')
})
rewrite('features/academy/AcademyShell.css', source => source + [
  '',
  '@media (max-width: 768px) {',
  '  ' + phone + ' [data-yh-react-academy-shell="standalone"][data-yhu-ios-missions] > #academy-wrapper > .yh-main-chat {',
  '    padding-block-end: calc(68px + env(safe-area-inset-bottom, 0px));',
  '    scroll-padding-block-end: calc(68px + env(safe-area-inset-bottom, 0px));',
  '  }',
  '  ' + phone + ' [data-yh-react-academy-shell="standalone"][data-yhu-ios-missions] #academy-wrapper',
  '  [data-yh-dashboard-react-surface="academy-missions"][data-yhu-missions-hub] > .academy-lead-missions-scroll {',
  '    padding-block-end: 6px;',
  '  }',
  '  ' + phone + ' body[data-yh-view="academy"] .yhu-academy-assistant-launcher[data-yhu-ios-missions-coach] {',
  '    bottom: calc(16px + env(safe-area-inset-bottom, 0px));',
  '  }',
  '}',
  ''
].join('\n'))

// The marked long company text is a separate row, not a location/category tag.
rewrite('features/federation/FederationDirectoryWorkspace.jsx', source => {
  const original = "member.company && (\n                          <span>"
  return once(source, original, 'member.company && (\n                          <span className="yh-federation-directory-company-block">')
})
rewrite('features/federation/FederationDirectoryWorkspace.css', source => source + [
  '',
  phone + ' .yh-federation-directory-meta > .yh-federation-directory-company-block {',
  '  display: block; box-sizing: border-box; flex: 0 0 100%; min-width: 0;',
  '  border-radius: 8px; padding: 9px 12px; line-height: 1.4; overflow-wrap: anywhere;',
  '}',
  ''
].join('\n'))

// One high-resolution mark for all the existing shared loading variants.
rewrite('app/UniverseLoading.jsx', source => once(source,
  '<img src="/pwa/yhu-gold-64.png" alt="" width={64} height={64} />',
  '<img className="yhu-universe-loading-logo" src="/pwa/yhu-gold-192.png" alt="" width={64} height={64} />'))
rewrite('app/UniverseLoading.css', source => source + [
  '',
  '.yhu-universe-loading > .yhu-universe-loading-logo {',
  '  display: block; box-sizing: border-box; inline-size: 64px; block-size: 64px;',
  '  max-inline-size: 100%; object-fit: contain; object-position: center; flex: 0 0 auto;',
  '}',
  ''
].join('\n'))

rewrite('features/resources/ResourcesWorkspace.jsx', source => once(source,
  'className="yh-resource-mini-card"\n    >',
  'className="yh-resource-mini-card"\n      data-yhu-resource={resource.key}\n    >'))
rewrite('app/MemberWorkspaces.css', source => source + [
  '',
  phone + ' body[data-yh-view="hub"][data-yh-page="dashboard"] #yh-resources-inline-view',
  '.yh-resource-mini-card[data-yhu-resource="artificial-empire"] .yh-resource-mini-logo {',
  '  background-color: #000; color: #fff;',
  '}',
  ''
].join('\n'))

// Use the same bundled, transparent 2812 artwork for both Resources cards
// that carry it. This keeps the black backing reliable without a favicon request.
rewrite('features/resources/resourcesData.js', source => once(source,
  'https://www.google.com/s2/favicons?sz=128&domain_url=https://2812enterprises.com/',
  '/images/2812.png?v=20260502-2812-logo-1'))
rewrite('app/MemberWorkspaces.css', source => source + [
  '',
  '#yh-resources-inline-view .yh-resource-mini-card[data-yhu-resource="2812-enterprises"] .yh-resource-mini-logo,',
  '#yh-resources-inline-view .yh-resource-mini-card[data-yhu-resource="quality-method"] .yh-resource-mini-logo {',
  '  background-color: #000; color: #fff;',
  '}',
  ''
].join('\n'))

// Hide the floating Dashboard support launcher only while Edit Profile is open.
rewrite('features/profile/ProfileWorkspace.jsx', source => {
  source = once(source, '  useEffectEvent,\n  useMemo,', '  useEffectEvent,\n  useLayoutEffect,\n  useMemo,')
  const anchor = /  const \[editing, setEditing\] =\s+useState\(false\)/
  const found = source.match(anchor)?.[0]
  if (!found) throw new Error('Missing Edit Profile state')
  return once(source, found, found + [
    '',
    '',
    '  useLayoutEffect(() => {',
    '    if (!editing) return undefined',
    '    const body = document.body',
    '    body.setAttribute("data-yhu-profile-editor-open", "")',
    '    return () => body.removeAttribute("data-yhu-profile-editor-open")',
    '  }, [editing])'
  ].join('\n'))
})
rewrite('features/dashboard/DashboardAssistant.css', source => source + [
  '',
  'body[data-yhu-profile-editor-open] .yh-dashboard-assistant-launcher:not(.is-inline) {',
  '  display: none !important;',
  '}',
  ''
].join('\n'))

// All app toasts use the full available safe-area width. Prefer one readable
// line; very long copy wraps rather than ever hiding content behind an ellipsis.
rewrite('app/YhuToast.jsx', source => {
  source = once(source, "import { createPortal } from 'react-dom'", "import { createPortal } from 'react-dom'\nimport { useLayoutEffect, useRef } from 'react'")
  return once(source, '  const message = toast?.message ? (children ?? toast.message) : null', [
    '  const raw = toast?.message ? (children?.props?.value ?? children ?? toast.message) : null',
    "  const message = typeof raw === 'string' ? raw.trim().replace(/[.]+$/, '') : raw",
    '  const copyRef = useRef(null)',
    '  useLayoutEffect(() => {',
    '    const copy = copyRef.current',
    '    if (!copy) return undefined',
    '    const fit = () => {',
    "      copy.style.whiteSpace = 'nowrap'",
    "      copy.style.overflowWrap = 'normal'",
    "      copy.style.fontSize = '14px'",
    '      for (let size = 14; size > 12 && copy.scrollWidth > copy.clientWidth + 1; size--) {',
    "        copy.style.fontSize = (size - 1) + 'px'",
    '      }',
    '      if (copy.scrollWidth > copy.clientWidth + 1) {',
    "        copy.style.whiteSpace = 'normal'",
    "        copy.style.overflowWrap = 'anywhere'",
    "        copy.style.fontSize = '14px'",
    '      }',
    '    }',
    '    fit()',
    "    window.addEventListener('resize', fit)",
    "    return () => window.removeEventListener('resize', fit)",
    '  }, [message])'
  ].join('\n')).replace('<span className="yhu-toast-copy">', '<span ref={copyRef} className="yhu-toast-copy" title={typeof message === "string" ? message : undefined}>')
})
rewrite('app/YhuToast.css', source => {
  source = once(source, '  display: grid;\n  align-items: end;', '  display: grid;\n  grid-template-columns: minmax(0, 1fr);\n  align-items: end;')
  source = once(source, '  max-inline-size: min(100%, 27rem);', '  inline-size: max-content;\n  max-inline-size: min(100%, 40rem);')
  source = once(source, '  gap: 10px;\n  align-items: center;', '  gap: 8px;\n  align-items: center;')
  source = once(source, '  padding: 11px 15px;', '  padding: 10px 12px;')
  return once(source, '.yhu-toast-copy {\n  min-inline-size: 0;\n  overflow-wrap: anywhere;\n}', '.yhu-toast-copy {\n  flex: 0 1 auto;\n  min-inline-size: 0;\n  white-space: normal;\n  overflow: visible;\n  overflow-wrap: anywhere;\n}')
})

// Native YHA/YHF purchase modal: use the available safe-area height while
// preserving the existing independently scrolling content and every action.
rewrite('features/settings/SettingsWorkspace.jsx', source => once(source,
  'className="yh-badge-avail-modal is-open"\n          role="dialog"',
  'className="yh-badge-avail-modal is-open"\n          data-yhu-native-badge-checkout={nativeIosBadge ? "true" : undefined}\n          role="dialog"'))
rewrite('features/settings/BadgeCheckoutSelection.css', source => source + [
  '',
  '.yh-badge-avail-modal[data-yhu-native-badge-checkout] {',
  '  box-sizing: border-box; align-items: stretch;',
  '  padding-block: env(safe-area-inset-top, 0px) env(safe-area-inset-bottom, 0px);',
  '  padding-inline: max(12px, env(safe-area-inset-left, 0px)) max(12px, env(safe-area-inset-right, 0px));',
  '}',
  '.yh-badge-avail-modal[data-yhu-native-badge-checkout] > .yh-badge-avail-card {',
  '  box-sizing: border-box; width: min(100%, 520px); height: 100%; min-height: 0; max-height: none;',
  '  overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain;',
  '  scroll-padding-block: 16px; -webkit-overflow-scrolling: touch;',
  '}',
  ''
].join('\n'))

// Phone and tablet badge checkout: keep the icon next to the title only.
// The full summary takes the entire available card width; do not change copy or payment logic.
rewrite('features/settings/SettingsWorkspace.jsx', source => {
  source = once(source, 'className="yh-badge-avail-modal is-open"',
    'className="yh-badge-avail-modal is-open"\n          data-yhu-mobile-badge-layout="compact"')
  source = once(source, '              <div>\n                <p className="yh-badge-avail-kicker">',
    '              <div className="yh-badge-avail-title">\n                <p className="yh-badge-avail-kicker">')
  return once(source, '                <p>\n                  {\n                    badgePlan.summary\n                  }\n                </p>\n              </div>',
    '              </div>\n              <p className="yh-badge-avail-summary">\n                {badgePlan.summary}\n              </p>')
})
rewrite('features/settings/BadgeCheckoutSelection.css', source => source + [
  '',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-hero {',
  '  display: grid; grid-template-columns: 52px minmax(0, 1fr);',
  '  align-items: center; gap: 8px 12px; padding-right: 0; margin-bottom: 14px;',
  '}',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-title { min-width: 0; }',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-icon-wrap {',
  '  width: 52px; height: 52px; border-radius: 16px;',
  '}',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-icon-wrap img { width: 40px; height: 40px; }',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-kicker {',
  '  font-size: .78rem; line-height: 1.3; letter-spacing: .06em; margin: 0 0 4px;',
  '}',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-title h3 {',
  '  margin: 0; line-height: 1.24; overflow-wrap: anywhere;',
  '}',
  '.yh-badge-avail-modal[data-yhu-mobile-badge-layout] .yh-badge-avail-summary {',
  '  grid-column: 1 / -1; min-width: 0; margin: 0; font-size: 1rem;',
  '  line-height: 1.45; overflow-wrap: anywhere;',
  '}',
  ''
].join('\n'))

// iPhone Support modal uses the available safe-area height, with its chat scrollable.
rewrite('features/dashboard/DashboardAssistant.css', source => source + [
  '',
  '@media (max-width: 768px) {',
  '  ' + phone + ' .yh-dashboard-assistant-backdrop {',
  '    align-items: flex-end; box-sizing: border-box;',
  '    padding: max(10px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-right, 0px)) max(8px, env(safe-area-inset-bottom, 0px)) max(8px, env(safe-area-inset-left, 0px));',
  '  }',
  '  ' + phone + ' .yh-dashboard-assistant-panel { height: 100%; max-height: 100%; min-height: 0; box-sizing: border-box; width: 100%; }',
  '  ' + phone + ' .yh-dashboard-assistant-header, ' + phone + ' .yh-dashboard-assistant-intake, ' + phone + ' .yh-dashboard-assistant-form { flex-shrink: 0; }',
  '  ' + phone + ' .yh-dashboard-assistant-messages { flex: 1 1 0; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; }',
  '}',
  ''
].join('\n'))
