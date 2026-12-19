import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../YHUApp.swiftpm/App/YHUApp.swift', import.meta.url), 'utf8')

test('signed-out launch always shows the existing landing even with previous app preferences', () => {
  assert.match(source, /@State private var hasChosenAuth = false/)
  assert.doesNotMatch(source, /yhu\.welcome\.completed/)
  assert.match(source, /case \.signedOut:\s*signedOutContent/)
  assert.match(source, /if !hasChosenAuth \{\s*YHUWelcomeView\(/)
})

test('the landing routes to sign in or registration only on the matching button', () => {
  assert.match(source, /onLogin: \{ leaveWelcome\(for: \.login\) \}/)
  assert.match(source, /onCreateAccount: \{ leaveWelcome\(for: \.register\) \}/)
  assert.match(source, /private func leaveWelcome[^]*?navigation\.navigate\(to: screen, reduceMotion: true\)\s*hasChosenAuth = true/)
})

test('session restore still opens the dashboard and returning to signed out resets landing', () => {
  assert.match(source, /case \.checking:\s*YHUSplashView\(\)/)
  assert.match(source, /case \.signedIn\(let user\):\s*YHUDashboardView\(user: user\)/)
  assert.match(source, /if !signedOut \{\s*hasChosenAuth = false\s*navigation\.reset\(\)/)
})
