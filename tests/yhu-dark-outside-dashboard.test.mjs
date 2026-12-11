import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')
const scope = ':root[data-yhu-appearance="dark"][data-yhu-dark-outside-dashboard="true"]'

test('renamed route scope excludes Dashboard paths, including query workspaces, but includes standalone workspaces', () => {
  const app = read('frontend/src/App.jsx')
  const body = app.match(/const route = pathname[^\n]*\r?\n +const onDashboard = [^\n]*/)?.[0]
  assert.ok(body)
  const shouldStyle = new Function('pathname', body + '\nreturn !onDashboard')
  for (const url of ['/dashboard', '/dashboard/?workspace=academy', '/DASHBOARD.HTML']) {
    assert.equal(shouldStyle(new URL(url, 'https://example.test').pathname), false, url)
  }
  for (const url of ['/', '/academy', '/plaza/explorer', '/federation', '/settings', '/wallet', '/profile', '/business-chats', '/admin/key/panel']) {
    assert.equal(shouldStyle(url), true, url)
  }
})

test('dark palette and gold controls use the same exact route and theme guard', () => {
  const surfaces = read('frontend/src/app/DarkModeSurfaces.css')
  const buttons = read('frontend/src/app/DarkModeControls.css')
  for (const css of [surfaces, buttons]) {
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, '').split('}').map(rule => rule.trim()).filter(Boolean)
    for (const selector of selectors) assert.ok(selector.startsWith(scope), selector)
  }
  assert.match(surfaces, /--yhu-glass-panel: var\(--yhu-web-surface\)/)
  assert.match(read('public/css/yhu-metallic-lining.css'), /\.yh-plaza-react-metrics > article,[\s\S]*?\.yh-plaza-react-zone,[\s\S]*?\.yh-plaza-opportunity-card-react,[\s\S]*?background-color: var\(--yhu-glass-panel\)/)
  assert.match(buttons, /border: 1px solid var\(--yhu-action-edge-dark\)/)
  assert.match(buttons, /:focus-visible/)
})
