import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const read = f => readFileSync(new URL('../frontend/src/features/academy/' + f, import.meta.url), 'utf8')

test('both start-room forms use the shared native blur-only dialog', () => {
  assert.match(read('AcademyLoungeDialog.jsx'), /dialog\.showModal\(\)/)
  assert.match(read('AcademyShell.css'), /\.academy-lounge-create-modal::backdrop,[^{]+\{[^}]*background: transparent;[^}]*backdrop-filter: blur\(6px\)/)
  for (const [file,variant] of [['AcademyVoiceWorkspace.jsx','voice'],['AcademyVideoWorkspace.jsx','video']]) {
    const source=read(file)
    assert.ok(source.includes('<AcademyLoungeDialog variant="' + variant + '"'))
    assert.match(source, /onSubmit=\{\s*createRoom/)
    assert.match(source, /Give your room a name and a topic before going live/)
  }
})

test('Escape and backdrop dismissal respect in-progress room creation', () => {
  const source=read('AcademyLoungeDialog.jsx')
  assert.match(source, /onCancel=[\s\S]*?event.preventDefault\(\)[\s\S]*?if \(!busy\) onClose\(\)/)
  assert.match(source, /if \(busy \|\| event.target !== event.currentTarget\) return/)
})
