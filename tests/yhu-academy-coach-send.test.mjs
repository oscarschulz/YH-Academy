import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'

const source = readFileSync(new URL('../frontend/src/features/academy/AcademyShell.jsx', import.meta.url), 'utf8')
  .replace(/\r\n/g, '\n')
const start = source.indexOf('  const send = async (value = draft) =>')
const end = source.indexOf('  if (!open) return null', start)
assert.ok(start >= 0 && end > start)

function fixture({draft = '  Help with my next mission  ', loading = false, response} = {}) {
  const previous = { id:'previous', role:'assistant', text:'Previous reply' }
  let history = [previous], error = '', sending = false, gate = false
  const calls = [], busyRef = {current:false}
  const scope = {
    draft, loading, busyRef, learnFrom:'', badgeActive:true, replyLocale:'en',
    setBadgeGate:x=>{gate=x},setSending:x=>{sending=x},setDraft:fn=>{draft=fn(draft)},
    setHistory:fn=>{history=fn(history)},setError:x=>{error=x},
    async apiFetch(url, options) {
      calls.push({url,method:options.method,body:options.body})
      // A cached nonempty history would overwrite the fresh reply in the old implementation.
      if (options.method === 'GET') return {messages:[previous]}
      if (response instanceof Error) throw response
      return response ?? {reply:'A confirmed **reply**.'}
    }
  }
  const send = vm.runInNewContext(source.slice(start, end) + '\nsend', scope)
  return { send, calls, busyRef, previous, read:()=>({history, draft, error, sending, gate}) }
}

test('uses the POST reply immediately and never replaces it with stale history', async () => {
  const f=fixture();await f.send()
  assert.equal(f.calls.map(x=>x.method).join(','),'POST')
  assert.equal(JSON.parse(f.calls[0].body).message,'Help with my next mission')
  assert.equal(f.read().history.map(x=>x.text).join('|'),'Previous reply|Help with my next mission|A confirmed **reply**.')
  assert.equal(f.read().draft,'')
})

for (const response of [new Error('Connection lost'), {reply:'   '}]) {
  test('does not lose a draft or leave a false sent bubble when no reply is confirmed', async () => {
    const f=fixture({response});await f.send()
    assert.equal(f.read().history.length,1)
    assert.equal(f.read().history[0],f.previous)
    assert.equal(f.read().draft,'  Help with my next mission  ')
    assert.ok(f.read().error)
    assert.equal(f.read().sending,false)
    assert.equal(f.busyRef.current,false)
  })
}

test('prevents duplicate POST and preserves an unrelated draft when using a quick prompt', async () => {
  const f=fixture({draft:'My unsent draft'})
  await Promise.all([f.send('Quick prompt'),f.send('Quick prompt')])
  assert.equal(f.calls.length,1)
  assert.equal(f.read().draft,'My unsent draft')
  const busy=fixture({loading:true}); await busy.send(); assert.equal(busy.calls.length,0)
})
