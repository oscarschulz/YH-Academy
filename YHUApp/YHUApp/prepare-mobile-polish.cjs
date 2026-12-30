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

// Native success toast fades just before the existing 3.2-second dismissal.
// Each distinct success notification restarts the animation; errors stay readable.
rewrite('app/WorkspaceRoute.jsx', source => {
  source = once(source, '  useEffect,\n  useState,', '  useEffect,\n  useRef,\n  useState,')
  source = once(source, '  const [toast, setToast] =\n    useState(null)', '  const [toast, setToast] =\n    useState(null)\n  const nativeToastSequence = useRef(0)')
  source = once(source, '        message: cleanMessage,\n        type,', '        message: cleanMessage,\n        type,\n        id: ++nativeToastSequence.current,')
  return once(source, '() => setToast(null),\n        3200,', '() => setToast(current => current === toast ? null : current),\n        3200,')
})
rewrite('app/YhuToast.jsx', source => once(source,
  '<div className="yhu-toast-card" data-tone={type} data-yh-toast aria-hidden="true">',
  '<div key={toast?.id ?? 0} className="yhu-toast-card" data-tone={type} data-yh-toast aria-hidden="true">'))
rewrite('app/YhuToast.css', source => source + [
  '',
  '@media (prefers-reduced-motion: no-preference) {',
  '  .yhu-toast-card[data-tone="success"] { animation: yhu-native-toast-dismiss 200ms ease-in 3000ms forwards; }',
  '  @keyframes yhu-native-toast-dismiss { to { opacity: 0; } }',
  '}',
  ''
].join('\n'))

// Native YHA/YHF purchase modal: match the actual Account Settings card height.
// Keep the safe-area cap, independent scrolling and browser checkout unchanged.
rewrite('features/settings/SettingsWorkspace.jsx', source => {
  const nativeFlag = source.includes('const nativeStoreBadge =') ? 'nativeStoreBadge' : 'nativeIosBadge'
  source = once(source, '  useEffect,\n  useMemo,', '  useEffect,\n  useLayoutEffect,\n  useMemo,')
  source = once(source, '  const settingsRequestRef =', [
    '  const nativeSettingsCardRef = useRef(null)',
    '  const [nativeSettingsHeight, setNativeSettingsHeight] = useState(null)',
    '  useLayoutEffect(() => {',
    '    if (!' + nativeFlag + ' || checkoutOnly) { setNativeSettingsHeight(null); return undefined; }',
    '    const settingsCard = nativeSettingsCardRef.current',
    '    if (!settingsCard) return undefined',
    '    const measure = () => {',
    '      const height = Math.round(settingsCard.getBoundingClientRect().height)',
    '      setNativeSettingsHeight(height > 0 ? height : null)',
    '    }',
    '    measure()',
    '    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null',
    '    observer?.observe(settingsCard)',
    '    window.addEventListener("resize", measure)',
    '    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); }',
    '  }, [' + nativeFlag + ', checkoutOnly])',
    '  const settingsRequestRef ='
  ].join('\n'))
  source = once(source, '<div className="yh-dashboard-profile-modal-card yh-dashboard-settings-card">\n            {!checkoutOnly', '<div ref={nativeSettingsCardRef} className="yh-dashboard-profile-modal-card yh-dashboard-settings-card">\n            {!checkoutOnly')
  return once(source,
    'className="yh-badge-avail-modal is-open"\n          role="dialog"',
    'className="yh-badge-avail-modal is-open"\n          data-yhu-native-badge-checkout={' + nativeFlag + ' ? "true" : undefined}\n          style={' + nativeFlag + ' && nativeSettingsHeight ? {"--yhu-native-settings-height": nativeSettingsHeight + "px"} : undefined}\n          role="dialog"')
})
rewrite('features/settings/BadgeCheckoutSelection.css', source => source + [
  '',
  '.yh-badge-avail-modal[data-yhu-native-badge-checkout] {',
  '  box-sizing: border-box; align-items: center;',
  '  padding-block: max(8px, env(safe-area-inset-top, 0px)) max(8px, env(safe-area-inset-bottom, 0px));',
  '  padding-inline: max(8px, env(safe-area-inset-left, 0px)) max(8px, env(safe-area-inset-right, 0px));',
  '}',
  '.yh-badge-avail-modal[data-yhu-native-badge-checkout] > .yh-badge-avail-card {',
  '  box-sizing: border-box; width: min(100%, 520px); height: var(--yhu-native-settings-height, auto); min-height: 0; max-height: 100%;',
  '  overflow-x: hidden; overflow-y: auto; overscroll-behavior: contain;',
  '  scroll-padding-block: 12px; -webkit-overflow-scrolling: touch;',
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

// Tighten the native payment panel itself, not just the badge title.
// Keep every plan, provider disclosure and action readable and reachable.
rewrite('features/settings/BadgeCheckoutSelection.css', source => source + [
  '',
  '@media (max-width: 1600px) {',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] > .yh-badge-avail-card { padding: 12px; border-radius: 16px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout][data-yhu-mobile-badge-layout] .yh-badge-avail-hero { grid-template-columns: 44px minmax(0, 1fr); gap: 6px 10px; margin-bottom: 10px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout][data-yhu-mobile-badge-layout] .yh-badge-avail-icon-wrap { width: 44px; height: 44px; border-radius: 12px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout][data-yhu-mobile-badge-layout] .yh-badge-avail-icon-wrap img { width: 34px; height: 34px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout][data-yhu-mobile-badge-layout] .yh-badge-avail-summary { font-size: .875rem; line-height: 1.4; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-head { margin-bottom: 6px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-head h4 { font-size: .95rem; line-height: 1.3; margin: 0; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-options { gap: 6px; margin-bottom: 10px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-option { box-sizing: border-box; min-height: 48px; grid-template-columns: minmax(0, 1fr) minmax(0, auto); gap: 8px; padding: 8px 10px; border-radius: 12px; text-align: start; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-option-main { gap: 2px; overflow-wrap: anywhere; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-option-main strong { font-size: .91rem; line-height: 1.3; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-option-main small { font-size: .82rem; line-height: 1.35; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-payment-status { justify-self: end; padding: 4px 7px; font-size: .79rem; white-space: normal; max-inline-size: 8em; overflow-wrap: anywhere; text-align: end; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-dashboard-settings-section { display: grid; gap: 5px; margin: 0 0 10px; font-size: .875rem; line-height: 1.4; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-dashboard-settings-section h4, .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-dashboard-settings-section p { margin: 0; overflow-wrap: anywhere; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-avail-actions { grid-template-columns: minmax(0, 1fr) minmax(0, 2fr); gap: 6px; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-avail-actions > button { min-height: 48px; height: auto; padding: 8px; border-radius: 12px; font-size: .9rem; line-height: 1.25; white-space: normal; overflow-wrap: anywhere; }',
  '  .yh-badge-avail-modal[data-yhu-native-badge-checkout] .yh-badge-avail-actions > button:nth-child(3) { grid-column: 1 / -1; }',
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

// YHU_NATIVE_PROFILE_BADGES_V1: one verified identity component for mobile
// profile and the isolated billing QA preview. No public web source is edited.
const nativeProfileName = [
  "import './NativeVerifiedDisplayName.css'",
  "export default function NativeVerifiedDisplayName({ name, divisions = [] }) {",
  "  const active = ['academy', 'federation'].filter(division => divisions.includes(division))",
  "  return <span className=\"yhu-native-verified-name\"><span className=\"yhu-native-verified-name-text\">{name}</span>{active.length > 0 && <span className=\"yhu-native-verified-name-icons\">{active.map(division => {",
  "    const code = division === 'academy' ? 'YHA' : 'YHF'",
  "    return <img key={division} src={'/images/' + code.toLowerCase() + '%20badge.png'} alt={code + ' Verified'} title={code + ' Verified'} width={21} height={21} />",
  "  })}</span>}</span>",
  "}",
  ""
].join('\n')
const nativeProfileStyles = [
  '.yhu-native-verified-name { display:inline-flex; align-items:center; flex-wrap:wrap; gap:5px; max-width:100%; min-width:0; vertical-align:middle; }',
  '.yhu-native-verified-name-text { min-width:0; overflow-wrap:anywhere; }',
  '.yhu-native-verified-name-icons { display:inline-flex; align-items:center; flex:none; gap:4px; }',
  '.yhu-native-verified-name-icons img { display:block; object-fit:contain; width:21px; height:21px; flex:none; }',
  '.yhu-native-qa-profile-preview { margin:6px 0; font-size:.875rem; line-height:1.35; overflow-wrap:anywhere; }',
  '.yhu-native-qa-profile-preview small { display:block; opacity:.8; margin-bottom:3px; }',
  ''
].join('\n')
const qaBadgeProjection = [
  'export function qaVerifiedNameDivisions(snapshot, now = Date.now()) {',
  '  if (snapshot?.qaOnly !== true || !Array.isArray(snapshot.paymentPlans)) return []',
  "  return ['academy','federation'].filter(division => snapshot.paymentPlans.some(item => {",
  "    if (item?.division !== division || item.key !== 'verified_badge' || item.provider !== 'google_play' || item.active !== true || item.status !== 'active') return false",
  "    if (!item.expiresAt) return true",
  '    const expiry = Date.parse(item.expiresAt)',
  '    return Number.isFinite(expiry) && expiry > now',
  '  }))',
  '}',
  ''
].join('\n')
for (const [filename, content] of [
  ['NativeVerifiedDisplayName.jsx', nativeProfileName],
  ['NativeVerifiedDisplayName.css', nativeProfileStyles],
  ['qaVerifiedNameDivisions.mjs', qaBadgeProjection]
]) {
  const target = path.join(stage, 'frontend/src/features/profile', filename)
  if (fs.existsSync(target)) throw new Error('Unexpected existing native identity file: ' + filename)
  fs.writeFileSync(target, content)
}
rewrite('features/profile/ProfileWorkspace.jsx', source => {
  source = once(source, "import './ProfileWorkspace.css'", "import './ProfileWorkspace.css'\nimport NativeVerifiedDisplayName from './NativeVerifiedDisplayName.jsx'")
  const oldName = '                <h2>{profile.displayName}</h2>'
  source = once(source, oldName, '                <h2><NativeVerifiedDisplayName name={profile.displayName} divisions={profile.verificationBadges} /></h2>')
  const oldBadgeBlock = /                \{profile\.verificationBadges\?\.length > 0 && \(\n[\s\S]*?\n                \)\}/
  const old = source.match(oldBadgeBlock)?.[0]
  if (!old || !old.includes('yhu-profile-tags') || !old.includes('profile.verificationBadges.map')) throw new Error('Unexpected existing badge block')
  return once(source, old, '')
})
// Only the dedicated Android billing QA surface displays a labelled preview
// using the server's verified, owned active payment plans. Never fabricate
// paid profile data or write badge grants to production.
rewrite('features/settings/SettingsWorkspace.jsx', source => {
  source = once(source, "import './BadgeCheckoutSelection.css'", "import './BadgeCheckoutSelection.css'\nimport NativeVerifiedDisplayName from '../profile/NativeVerifiedDisplayName.jsx'\nimport { qaVerifiedNameDivisions } from '../profile/qaVerifiedNameDivisions.mjs'")
  const qaOnly = '  const [error, setError] =\n    useState(\'\')'
  // Some native source revisions do not have billingQaOnly yet. Add only
  // the optional default; full native app does not display this QA preview.
  if (!source.includes('billingQaOnly = false,')) {
    source = once(source, '  checkoutOnly = false,', '  checkoutOnly = false,\n  billingQaOnly = false,')
  }
  const heading = '                  Settings\n                </h3>'
  const preview = [
    heading,
    '                {billingQaOnly && <div className="yhu-native-qa-profile-preview">',
    '                  <small>QA profile preview · sandbox only</small>',
    "                  <NativeVerifiedDisplayName name={localStorage.getItem('yh_user_name') || 'QA account'} divisions={error || loading ? [] : qaVerifiedNameDivisions(snapshot)} />",
    '                </div>}',
  ].join('\n')
  return once(source, heading, preview)
})
rewrite('features/profile/profileUtils.js', source => once(source,
  "      return badge?.active === true && clean(badge.status).toLowerCase() === 'active'",
  [
    "      if (badge?.active !== true || clean(badge.status).toLowerCase() !== 'active') return false",
    "      if (!badge.expiresAt) return true",
    "      const expiry = Date.parse(badge.expiresAt)",
    "      return Number.isFinite(expiry) && expiry > Date.now()",
  ].join('\n')
))
// END_YHU_NATIVE_PROFILE_BADGES_V1
