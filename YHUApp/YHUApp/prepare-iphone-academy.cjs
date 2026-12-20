'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')

function rewrite(relative, transform) {
  const file = path.join(stage, relative)
  const before = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n')
  const after = transform(before)
  if (before === after) throw new Error('iPhone Academy Messages patch did not apply: ' + relative)
  fs.writeFileSync(file, after)
}
function once(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw new Error('Unexpected Academy Messages source: ' + anchor)
  return source.replace(anchor, () => replacement)
}

rewrite('mobile-src/js/yh-native-runtime.js', source => [
  ';(() => {',
  '  if (location.protocol === "capacitor:" && /\\biPhone\\b/i.test(navigator.userAgent)) {',
  '    document.documentElement.dataset.yhuIphone = "true"',
  '  }',
  '})()',
  ';',
  source
].join('\n'))

rewrite('frontend/src/features/academy/AcademyMessagesWorkspace.jsx', source => {
  const anchor = '  return (\n    <section\n      className="yh-dashboard-react-workspace yh-dashboard-react-academy-workspace"\n      data-yh-dashboard-react-surface="academy-messages"'
  return once(source, anchor, [
    '  useEffect(() => {',
    '    if (!document.documentElement.hasAttribute("data-yhu-iphone")) return',
    '    if (!document.querySelector(\'[data-yh-react-academy-shell="standalone"][data-yhu-ios-messages]\')) return',
    '    document.body.setAttribute("data-yhu-iphone-academy-thread", activeRoom ? "thread" : "inbox")',
    '    return () => document.body.removeAttribute("data-yhu-iphone-academy-thread")',
    '  }, [activeRoom])',
    '',
    anchor
  ].join('\n'))
})

const scope = 'html[data-yhu-iphone] body[data-yh-view="academy"] .yhu-academy-p1[data-yh-react-academy-shell="standalone"][data-yhu-ios-messages]'
const messages = scope + ' [data-yh-dashboard-react-surface="academy-messages"]'
rewrite('frontend/src/features/academy/AcademyShell.css', source => source + [
  '',
  '/* One frame height for inbox and thread, with the safe area outside the gold outline. */',
  scope + ' {',
  '  --yhu-phone-safe-bottom: env(safe-area-inset-bottom, 0px);',
  '  --yhu-phone-chat-inset: max(8px, calc(var(--yhu-phone-safe-bottom) + 4px));',
  '}',
  scope + ' > #academy-wrapper { padding: 0; min-height: 0; }',
  scope + ' > #academy-wrapper > main.yh-main-chat {',
  '  display: flex; flex-direction: column; width: 100%; min-height: 0; padding: 0;',
  '  overflow: hidden; scroll-padding-block-end: 0;',
  '}',
  messages + ' {',
  '  box-sizing: border-box; flex: 1 1 0; min-height: 0; padding: 8px;',
  '  padding-block-end: var(--yhu-phone-chat-inset);',
  '}',
  messages + ' .academy-messages-react-shell {',
  '  display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr);',
  '  flex: 1 1 0; height: auto; min-height: 0; border-radius: 14px;',
  '}',
  messages + ' :is(.academy-messages-react-inbox, .academy-messages-react-thread) { height: 100%; min-height: 0; border-inline-end: 0; }',
  messages + ' :is(.academy-messages-react-inbox.has-active-room, .academy-messages-react-thread:not(.is-open)) { display: none; }',
  messages + ' .academy-messages-react-thread.is-open { display: flex; }',
  messages + ' .academy-messages-mobile-back { display: inline-flex; min-height: 40px; }',
  messages + ' .academy-messages-thread-composer { padding-block-end: 10px; }',
  messages + ' .academy-messages-inbox-list { min-height: 0; overflow-y: auto; padding-block-end: 64px; scroll-padding-block-end: 64px; }',
  'html[data-yhu-iphone] body[data-yh-view="academy"][data-yhu-iphone-academy-thread] .yhu-academy-assistant-launcher {',
  '  bottom: calc(16px + env(safe-area-inset-bottom, 0px)); right: calc(14px + env(safe-area-inset-right, 0px));',
  '}',
  'html[data-yhu-iphone] body[data-yhu-iphone-academy-thread="thread"] .yhu-academy-assistant-launcher { display: none; }',
  ''
].join('\n'))
