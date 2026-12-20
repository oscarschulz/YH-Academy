'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { runInNewContext } = require('node:vm')
const source = readFileSync(require.resolve('../frontend/src/features/academy/AcademyVoiceWorkspace.jsx'), 'utf8')
const first = source.indexOf('function connectAcademyVoiceSocket(')
const last = source.indexOf('export default function AcademyVoiceWorkspace(', first)
assert.ok(first >= 0 && last > first)
const factoryBody = source.slice(first, last)
function fixture() {
  const calls = []
  const instance = {}
  const create = runInNewContext(factoryBody + 'connectAcademyVoiceSocket', { io(...args) { calls.push(args); return instance } })
  return { create, calls, instance }
}
test('Voice lobby uses the native production origin and attempts polling if WebSocket fails', () => {
  const f = fixture()
  const productionOrigin = 'https://www.younghustlersuniverse.com'
  assert.equal(f.create('fixture', {isNativeApp: () => true, productionOrigin}), f.instance)
  const [[origin, options]] = f.calls
  assert.equal(origin, productionOrigin)
  assert.deepEqual(Array.from(options.transports), ['websocket', 'polling'])
  assert.equal(options.tryAllTransports, true)
  assert.equal(options.auth.token, 'fixture')
  assert.equal(options.withCredentials, true)
  assert.ok(source.includes('connectAcademyVoiceSocket(token(), window.YHNativeRuntime)'))
})
test('Voice lobby leaves browser and local development on their current origin', () => {
  for (const runtime of [undefined, {isNativeApp: () => false, productionOrigin: 'https://www.younghustlersuniverse.com'}]) {
    const f = fixture()
    f.create('fixture', runtime)
    const [args] = f.calls
    assert.equal(args.length, 1)
    const [options] = args
    assert.equal(options.tryAllTransports, undefined)
    assert.deepEqual(Array.from(options.transports), ['websocket', 'polling'])
    assert.equal(options.auth.token, 'fixture')
  }
})
