import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

const source = readFileSync(new URL('../routes/admin-auth-routes.js', import.meta.url), 'utf8')
const routeStart = source.indexOf("apiRouter.get('/api/admin/plazas/listings'")
const routeEnd = source.indexOf("apiRouter.post('/api/admin/plazas/:listingId/status'", routeStart)

function queueEndpoint(listAdminPlazaListings) {
  assert.ok(routeStart >= 0 && routeEnd > routeStart)
  const requireAdminSession = () => {}
  let handler
  vm.runInNewContext(source.slice(routeStart, routeEnd), {
    apiRouter: {
      get(path, auth, callback) {
        assert.equal(path, '/api/admin/plazas/listings')
        assert.equal(auth, requireAdminSession)
        handler = callback
      }
    },
    requireAdminSession,
    adminPlazaSupabaseRepo: { listAdminPlazaListings },
    console: { error() {} }
  })
  return async () => {
    const res = {
      statusCode: 200, headers: {},
      set(key, value) { this.headers[key] = value; return this },
      status(code) { this.statusCode = code; return this },
      json(payload) { this.body = payload; return this }
    }
    await handler({}, res)
    return res
  }
}

test('admin listing queue serves canonical pending opportunity rows as private no-store data', async () => {
  const rows = [{ id: 'pending-1', title: 'Fixture', status: 'Pending Review' }]
  const get = queueEndpoint(async limit => {
    assert.equal(limit, 300)
    return rows
  })
  const res = await get()
  assert.equal(res.statusCode, 200)
  assert.equal(res.headers['Cache-Control'], 'private, no-store')
  assert.equal(res.body.success, true)
  assert.equal(res.body.listings, rows)
})

test('admin listing queue returns a retryable failure rather than a misleading empty queue', async () => {
  const get = queueEndpoint(async () => { throw new Error('fixture unavailable') })
  const res = await get()
  assert.equal(res.statusCode, 503)
  assert.equal(res.headers['Cache-Control'], 'private, no-store')
  assert.equal(res.body.success, false)
  assert.equal(res.body.listings, undefined)
})
