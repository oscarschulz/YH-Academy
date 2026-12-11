import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import { readFileSync } from 'node:fs'
const source = readFileSync(new URL('../frontend/web-public/sw.js', import.meta.url), 'utf8')

function simulate({ status = 200, range = false, rejects = false, path = '/assets/app.js', cached = false } = {}) {
  const listeners = {}
  const log = []
  const make = () => ({ status, ok: status === 200 || status === 206, clone: () => ({ status }) })
  vm.runInNewContext(source, {
    URL, Promise,
    self: { location: { origin: 'https://yhu.invalid' }, addEventListener: (k, f) => { listeners[k] = f } },
    fetch: async () => { log.push('fetch'); return make() },
    caches: { open: async () => ({
      match: async () => cached ? make() : undefined,
      put: async () => { log.push('put'); if (rejects) throw Error('cache write rejected') },
    }) },
  })
  const result = { log }
  listeners.fetch({
    request: { url: 'https://yhu.invalid' + path, method: 'GET', headers: { has: name => range && name === 'range' } },
    respondWith: p => { result.response = p },
    waitUntil: p => { result.lifetime = p },
  })
  return result
}

test('does not intercept Range requests or private API paths', () => {
  assert.equal(simulate({ range: true }).response, undefined)
  assert.equal(simulate({ path: '/api/private' }).response, undefined)
})

test('does not put a partial 206 response in cache', async () => {
  const x = simulate({ status: 206 })
  assert.equal((await x.response).status, 206)
  await x.lifetime
  assert.deepEqual(x.log, ['fetch'])
})

test('preserves full static caching and does not fail fetch if storage rejects', async () => {
  for (const rejects of [false, true]) {
    const x = simulate({ rejects })
    assert.equal((await x.response).status, 200)
    await x.lifetime
    assert.deepEqual(x.log, ['fetch','put'])
  }
  const hit = simulate({ cached: true })
  assert.equal((await hit.response).status, 200)
  await hit.lifetime
  assert.deepEqual(hit.log, [])
})
