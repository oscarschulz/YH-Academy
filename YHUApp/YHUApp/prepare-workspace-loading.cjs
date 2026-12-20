'use strict'
const fs = require('node:fs')
const path = require('node:path')
const stage = process.argv[2]
if (!stage || !path.basename(stage).startsWith('yhu-mobile.')) throw new Error('Expected isolated iOS build directory')

function once(source, anchor, replacement) {
  if (source.split(anchor).length !== 2) throw new Error('Unexpected iOS loading anchor: ' + anchor)
  return source.replace(anchor, () => replacement)
}
function rewrite(file, transform) {
  const target = path.join(stage, 'frontend', file)
  const source = fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n')
  const next = transform(source)
  if (next === source) throw new Error('No iOS loading update: ' + file)
  fs.writeFileSync(target, next)
}

// This transparent asset is already used by the brand; do not change PWA icons or the AE tile.
rewrite('index.html', source => once(source,
  '<img src="/pwa/yhu-gold-64.png" width="64" height="64" alt="" />',
  '<img src="/images/logo.png" width="64" height="64" alt="" style="object-fit:contain" />'))
rewrite('src/app/UniverseLoading.jsx', source => {
  source = 'import { useLayoutEffect, useRef, useState } from "react"\nimport { createPortal } from "react-dom"\n' + source
  source = once(source, 'export default function UniverseLoading(', 'function LoadingMark(')
  source = once(source, 'error = false, action })', 'error = false, action, workspaceStage = false })')
  source = once(source, '+ variantClass} role=', '+ variantClass + (workspaceStage ? " yhu-universe-loading--workspace" : "")} role=')
  source = once(source, 'src="/pwa/yhu-gold-192.png"', 'src="/images/logo.png"')
  return source + [
    '',
    '// Suppress the tab content without unmounting the component doing the fetch.',
    'const workspaceHosts = "[data-yh-react-academy-shell=standalone] #academy-wrapper > main, [data-yh-react-plaza-shell=standalone] > main"',
    'const hostLoads = new WeakMap()',
    'let visibleWorkspaceLoads = 0',
    'function WorkspaceLoading({ embedded: ignored, ...props }) {',
    '  const anchor = useRef(null)',
    '  const [host, setHost] = useState(null)',
    '  useLayoutEffect(() => {',
    '    const root = anchor.current?.closest(workspaceHosts)',
    '    if (!root) return undefined',
    '    setHost(root)',
    '    if (!hostLoads.get(root)) root.scrollTop = 0',
    '    hostLoads.set(root, (hostLoads.get(root) || 0) + 1)',
    '    root.setAttribute("data-yhu-workspace-loading", "")',
    '    visibleWorkspaceLoads += 1',
    '    document.body.setAttribute("data-yhu-workspace-loading", "")',
    '    return () => {',
    '      const remaining = (hostLoads.get(root) || 1) - 1',
    '      if (remaining) hostLoads.set(root, remaining)',
    '      else { hostLoads.delete(root); root.removeAttribute("data-yhu-workspace-loading") }',
    '      visibleWorkspaceLoads -= 1',
    '      if (!visibleWorkspaceLoads) document.body.removeAttribute("data-yhu-workspace-loading")',
    '    }',
    '  }, [])',
    '  return <>',
    '    <span ref={anchor} hidden />',
    '    {host ? createPortal(<LoadingMark {...props} variant="stage" workspaceStage />, host) : <LoadingMark {...props} />}',
    '  </>',
    '}',
    'export default function UniverseLoading({ workspace = false, ...props }) {',
    '  return workspace && !props.error ? <WorkspaceLoading {...props} /> : <LoadingMark {...props} />',
    '}',
    ''
  ].join('\n')
})
rewrite('src/app/UniverseLoading.css', source => source + [
  '',
  'main[data-yhu-workspace-loading] > :not(.yhu-universe-loading--workspace),',
  'main[data-yhu-workspace-loading] > .yhu-universe-loading--workspace ~ .yhu-universe-loading--workspace,',
  'body[data-yhu-workspace-loading] .yhu-academy-assistant-launcher { display: none !important; }',
  '.yhu-universe-loading.yhu-universe-loading--workspace {',
  '  min-height: max(320px, calc(100vh - 112px));',
  '  min-height: max(320px, calc(100dvh - 112px));',
  '  padding-block: 20px calc(24px + env(safe-area-inset-bottom, 0px));',
  '}',
  ''
].join('\n'))

const existingLoaders = [
  ['academy/AcademyNetworkWorkspace.jsx', 'Loading your network'],
  ['academy/AcademyRoadmapWorkspace.jsx', 'Loading your Roadmap'],
  ['academy/AcademyShell.jsx', 'Loading Academy'],
  ['plaza/PlazaBridgeWorkspace.jsx', 'Loading Plazas bridge paths...'],
  ['plaza/PlazaConversationsWorkspace.jsx', 'Loading Conversations.'],
  ['plaza/PlazaDirectoryWorkspace.jsx', 'Loading Plaza Directory…'],
  ['plaza/PlazaExplorerWorkspace.jsx', 'Loading Plaza Explorer...'],
  ['plaza/PlazaFeedWorkspace.jsx', 'Loading Plaza feed...'],
  ['plaza/PlazaInboxWorkspace.jsx', 'Loading Plaza requests'],
  ['plaza/PlazaMeetupsWorkspace.jsx', 'Loading Plaza Meetups…'],
  ['plaza/PlazaOpportunitiesWorkspace.jsx', 'Loading Plaza Opportunities…'],
  ['plaza/PlazaRegionsWorkspace.jsx', 'Loading Plaza Regions…'],
  ['plaza/PlazaRequestsWorkspace.jsx', 'Loading Plaza Requests…'],
]
for (const [file, title] of existingLoaders) {
  rewrite('src/features/' + file, source => {
    const match = '<UniverseLoading title="' + title + '"'
    return once(source, match, match.replace(' title=', ' workspace title='))
  })
}
rewrite('src/features/plaza/PlazaWorkspace.jsx', source => once(source,
  '<UniverseLoading title={PLAZA_WORKSPACE_LOADING_MESSAGES[workspaceKey] || "Loading Plaza"} embedded />',
  '<UniverseLoading workspace title={PLAZA_WORKSPACE_LOADING_MESSAGES[workspaceKey] || "Loading Plaza"} variant="stage" />'))

for (const [file, rx, title] of [
  ['academy/AcademyCommunityWorkspace.jsx', /<div className="academy-profile-empty-state">\s*<YHUText value=\{"Loading community\.\.\."\} \/>\s*<\/div>/, 'Loading community...'],
  ['academy/AcademyVoiceWorkspace.jsx', /<div className="academy-profile-empty-state">\s*<YHUText value=\{"Loading live lounges\.\.\."\} \/>\s*<\/div>/, 'Loading live lounges...'],
  ['academy/AcademyVideoWorkspace.jsx', /<div className="academy-profile-empty-state">\s*<YHUText value=\{"Loading live video rooms\.\.\."\} \/>\s*<\/div>/, 'Loading live video rooms...'],
  ['academy/AcademyMessagesWorkspace.jsx', /<div className="academy-profile-empty-state">\s*<YHUText value=\{"Loading conversations\.\.\."\} \/>\s*<\/div>/, 'Loading conversations...'],
  ['plaza/PlazaPatronWorkspace.jsx', /<div className="yh-plaza-react-state">\s*Loading Patron\s+application\.\.\.\s*<\/div>/, 'Loading Patron application...'],
  ['plaza/PlazaPatronDeskWorkspace.jsx', /<div className="yh-plaza-react-state">\s*Loading Patron\s+Desk\.\.\.\s*<\/div>/, 'Loading Patron Desk...']
]) {
  rewrite('src/features/' + file, source => {
    const found = source.match(rx)?.[0]
    if (!found) throw new Error('Missing workspace loader: ' + file)
    return 'import UniverseLoading from "../../app/UniverseLoading"\n' + once(source, found, '<UniverseLoading workspace title="' + title + '" variant="stage" />')
  })
}

// Only this explicit QA card, before redaction or search. Never delete the shared account/data.
rewrite('src/features/federation/FederationDirectoryWorkspace.jsx', source => once(source,
  'setMembers(result.members.map(normalizeMember))',
  [
    'setMembers(result.members.map(normalizeMember).filter(member => !(',
    '          member.name === "Aries YHU QA" &&',
    '          member.company.startsWith("QA TEST ONLY: Product tester validating Federation approval") &&',
    '          member.description.startsWith("QA TEST ONLY: Testing Federation approval")',
    '        )))'
  ].join('\n')))
