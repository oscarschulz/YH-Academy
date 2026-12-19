import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { withListedRegionCountries } from '../frontend/src/features/plaza/plazaRegionCoverage.js'
import { createPlazaListingReader, PLAZA_DIRECTORY_FIRST_PAGE } from '../frontend/src/features/plaza/plazaListingReads.js'

const regions = '/api/plaza/regions?limit=80'
const directory = PLAZA_DIRECTORY_FIRST_PAGE
const messages = '/api/plaza/messages'
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}

test('Plazas shares in-flight and briefly reuses identical first-page reads; refresh and expiry fetch anew', async () => {
  let calls = 0, time = 0
  const first = deferred()
  const { read } = createPlazaListingReader({
    getToken: () => 'viewer-A',
    now: () => time,
    request: async () => ++calls === 1 ? first.promise : { regions: [calls] },
  })
  const a = read(regions)
  const b = read(regions)
  assert.equal(calls, 1)
  first.resolve({ regions: [1] })
  assert.deepEqual(await a, await b)
  assert.deepEqual(await read(regions), { regions: [1] })
  assert.deepEqual(await read(regions, { fresh: true }), { regions: [2] })
  time = 15_001
  assert.deepEqual(await read(regions), { regions: [3] })
})

test('Plazas never reuses listings across accounts or after sign-out, nor serves an old in-flight result', async () => {
  let token = 'A'
  const old = deferred()
  const { read } = createPlazaListingReader({
    getToken: () => token,
    request: async () => token === 'A' ? old.promise : { regions: [token] },
  })
  const started = read(regions)
  token = 'B'
  assert.deepEqual(await read(regions), { regions: ['B'] })
  old.resolve({ regions: ['A'] })
  await assert.rejects(started, /session changed/)
  token = ''
  assert.deepEqual(await read(regions), { regions: [''] })
})

test('Private chats, application status, and pagination are never reused', async () => {
  let calls = 0
  const { read } = createPlazaListingReader({
    getToken: () => 'A',
    request: async () => ++calls,
  })
  for (const url of [messages, '/api/plaza/requests?limit=200', '/api/plaza/patron-application-status', regions+'&cursor=next']) {
    assert.notEqual(await read(url), await read(url))
  }
  assert.equal(calls, 8)
})

test('Mutation invalidation and access denial clear reusable results; invalid payloads are not retained', async () => {
  let version = 0, deny = false, malformed = false
  const { read, invalidate } = createPlazaListingReader({
    getToken: () => 'A',
    request: async url => {
      if (deny) throw Object.assign(new Error('Denied'), { status: 403 })
      if (malformed) return {}
      return { [url === directory ? 'directory' : 'regions']: [++version] }
    },
  })
  assert.deepEqual(await read(regions), { regions: [1] })
  invalidate('regions')
  assert.deepEqual(await read(regions), { regions: [2] })
  deny = true
  await assert.rejects(read(directory), /Denied/)
  deny = false
  assert.deepEqual(await read(regions), { regions: [3] })
  malformed = true
  await assert.rejects(read(directory), /Unexpected/)
  malformed = false
  assert.deepEqual(await read(directory), { directory: [4] })
})

test('Directory starts a shared request from the shell without waiting for the lazy panel', async () => {
  const source = readFileSync(new URL('../frontend/src/features/plaza/PlazaWorkspace.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const start = source.indexOf('  useEffect(() =>')
  const end = source.indexOf('\n\n  return (', start)
  assert.ok(start >= 0 && end > start)
  const pending = deferred()
  let calls = 0
  const { read } = createPlazaListingReader({
    getToken: () => 'member-A',
    request: url => { assert.equal(url, '/api/plaza/directory?limit=80'); calls++; return pending.promise },
  })
  const run = workspaceKey => vm.runInNewContext(source.slice(start, end), {
    workspaceKey, useEffect: callback => callback(), readPlazaListing: read, PLAZA_DIRECTORY_FIRST_PAGE,
  })
  run('plazas-opportunities')
  assert.equal(calls, 0)
  run('plazas-directory')
  assert.equal(calls, 1)
  const panel = read(directory)
  assert.equal(calls, 1)
  pending.resolve({ directory: [{ id: 'member-B' }], nextCursor: 'next' })
  assert.deepEqual(await panel, { directory: [{ id: 'member-B' }], nextCursor: 'next' })
  const workspace = readFileSync(new URL('../frontend/src/features/plaza/PlazaDirectoryWorkspace.jsx', import.meta.url), 'utf8')
  assert.match(workspace, /<MemberAvatar src=\{item.avatar\} loading="lazy" \/>/)
})

test('Explorer reveals core contents while private activity is pending, then shows real counts or unavailable', async () => {
  const source = readFileSync(new URL('../frontend/src/features/plaza/PlazaExplorerWorkspace.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  const start = source.indexOf('      async (\n        refresh = false,')
  const end = source.indexOf('      [onToast],', start)
  assert.ok(start >= 0 && end > start)
  const body = source.slice(start, end).trim().replace(/,$/, '')
  const workflow = deferred()
  const loading = [], workflowLoading = [], activity = [], errors = [], requests = []
  const load = vm.runInNewContext('('+body+')', {
    loadGeneration: { current: 0 },
    setLoading: value => loading.push(value),
    setRefreshing: () => {},
    setWorkflowLoading: value => workflowLoading.push(value),
    setError: value => errors.push(typeof value === 'function' ? value('') : value),
    setFeed: () => {}, setOpportunities: () => {}, setDirectory: () => {}, setRegions: () => {}, setReputation: () => {},
    setPlazaWorkflow: value => activity.push(value),
    withListedRegionCountries, onToast: () => {},
    normalizeFeed: x => x, normalizeOpportunity: x => x, normalizeDirectory: x => x, normalizeRegion: x => x, normalizePlazaReputation: x => x,
    apiFetch: async url => {
      requests.push(url)
      if (url === messages) return workflow.promise
      if (url.includes('/requests')) return { requests: [] }
      if (url.includes('/meetups')) return { meetups: [{ id: 'm1' }] }
      return { feed: [] }
    },
    readPlazaListing: async url => {
      requests.push(url)
      return { [url.split('/').at(-1).split('?')[0]]: [] }
    },
  })
  const completion = load()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(requests.length, 8)
  assert.deepEqual(loading, [true, false])
  assert.deepEqual(workflowLoading, [true])
  assert.equal(activity.length, 0)
  workflow.reject(new Error('temporary'))
  await completion
  assert.deepEqual(workflowLoading, [true, false])
  assert.equal(activity[0].requests, 0)
  assert.equal(activity[0].conversations, null)
  assert.equal(activity[0].meetups, 1)
  assert.match(errors.at(-1), /activity unavailable: conversations/)
})
