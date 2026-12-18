import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { academyWorkspacePath, legacyDashboardAcademyTarget } from '../frontend/src/app/academyWorkspacePath.js'
import { DASHBOARD_WORKSPACES } from '../frontend/src/features/dashboard/dashboardWorkspaceMap.js'

const read = f => readFileSync(new URL('../frontend/src/' + f, import.meta.url), 'utf8')

test('all existing Academy dashboard workspaces use their standalone routes', () => {
  for (const [key, workspace] of Object.entries(DASHBOARD_WORKSPACES)) {
    if (workspace.division !== 'academy') continue
    const section = key === 'academy' ? 'roadmap' : key.slice('academy-'.length)
    assert.equal(academyWorkspacePath(key), '/academy/' + section)
    assert.equal(legacyDashboardAcademyTarget('/dashboard', '?workspace=' + key), '/academy/' + section)
  }
})

test('legacy Academy bookmarks retain deep link parameters and ignore unrelated routes', () => {
  assert.equal(legacyDashboardAcademyTarget('/dashboard/', '?workspace=academy-messages&messagesRoomId=room%2Fone&x=1', '#latest'), '/academy/messages?messagesRoomId=room%2Fone&x=1#latest')
  for (const workspace of ['academy-missing', 'universal-inbox', 'profile', 'business-chats', 'plazas', 'federation', '']) {
    assert.equal(legacyDashboardAcademyTarget('/dashboard', '?workspace=' + workspace), null)
  }
  assert.equal(legacyDashboardAcademyTarget('/settings', '?workspace=academy'), null)
})

test('Academy approvals keep their access check and use the same standalone router as bookmarks', () => {
  const dashboard = read('features/dashboard/DashboardPage.jsx')
  const start = dashboard.indexOf('const handleWorkspaceOpen =')
  const stop = dashboard.indexOf('/* YHU_ACADEMY_ORIGINAL_ENTRY_PARITY */', start)
  const targets = []
  const navigate = path => targets.push(path)
  const open = new Function('closeApplications','academyWorkspacePath','navigate','getDashboardWorkspace','setActiveWorkspace',
    dashboard.slice(start, stop) + '; return handleWorkspaceOpen')(() => {}, academyWorkspacePath, navigate, key => DASHBOARD_WORKSPACES[key], () => {})
  open({ key: 'academy' })
  open({ key: 'academy-community' })
  open({ key: 'plazas' })
  assert.deepEqual(targets, ['/academy/roadmap', '/academy/community', '/dashboard?workspace=plazas'])

  const route = read('app/AppRouter.jsx')
  assert.match(route, /legacyDashboardMessagesTarget\(pathname, search\) \|\|\s*legacyDashboardAcademyTarget\(pathname, search, hash\)/)
  const verified = dashboard.slice(dashboard.indexOf('const openVerifiedNotificationWorkspace ='), dashboard.indexOf('const handleNotificationTarget ='))
  assert.match(verified, /await verifyDivisionAccess[\s\S]*if \(!state\?\.approved\)[\s\S]*return[\s\S]*handleWorkspaceOpen/)
})
