import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const routing = readFileSync(new URL('../frontend/src/app/AppRouter.jsx', import.meta.url), 'utf8')
const plaza = readFileSync(new URL('../frontend/src/features/plaza/PlazaWorkspace.jsx', import.meta.url), 'utf8')

test('Plaza subroutes reuse the same unkeyed boundary and only the panel suspends', () => {
  assert.match(routing, /<PlazaRouteBoundary pathname=\{pathname\}><WorkspaceRoute workspaceId="plaza"\s*\/>/)
  assert.match(routing, /path="\/plaza"\s+element=\{plazaRoute\}/)
  assert.match(routing, /path="\/plaza\/:sectionId"\s+element=\{plazaRoute\}/)
  assert.match(plaza, /<UniverseLoading title=\{PLAZA_WORKSPACE_LOADING_MESSAGES\[workspaceKey\]/)
})

test('Plaza error recovery stays available and a different path resets the failure', () => {
  const start = routing.indexOf('class PlazaRouteBoundary')
  const end = routing.indexOf('  render()', start)
  const Boundary = vm.runInNewContext(
    routing.slice(start, end) + '\n}; PlazaRouteBoundary',
    { Component: class {} },
  )
  const failed = { failed: true, pathname: '/plaza/opportunities' }
  assert.equal(Boundary.getDerivedStateFromProps({ pathname: failed.pathname }, failed), null)
  assert.deepEqual(
    { ...Boundary.getDerivedStateFromProps({ pathname: '/plaza/meetups' }, failed) },
    { failed: false, pathname: '/plaza/meetups' },
  )
  assert.equal(Boundary.getDerivedStateFromError().failed, true)
  assert.match(routing, /Reload Plaza/)
  assert.match(routing, /Back to Dashboard/)
})

test('Plaza workspace loading indicators are confined to the panel', () => {
  const dir = new URL('../frontend/src/features/plaza/', import.meta.url)
  for (const name of readdirSync(dir).filter(name => name.endsWith('.jsx'))) {
    if (name === 'PlazaStandaloneShell.jsx') continue
    const source = readFileSync(new URL(name, dir), 'utf8')
    for (const match of source.matchAll(/<UniverseLoading\b[^>]*>/g)) {
      assert.match(match[0], /\b(?:embedded\b|variant="panel")/, name)
    }
  }
})
