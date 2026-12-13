import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { academyMessagesPath, legacyDashboardMessagesTarget } from '../frontend/src/app/academyMessagesPath.js'

test('legacy bookmarks and dashboard notification links lead to Academy', () => {
  assert.equal(legacyDashboardMessagesTarget('/messages', ''), '/academy/messages')
  assert.equal(legacyDashboardMessagesTarget('/messages/', '?messagesRoomId=room%2Fone'), '/academy/messages?messagesRoomId=room%2Fone')
  assert.equal(legacyDashboardMessagesTarget('/dashboard', '?workspace=messages'), '/academy/messages')
  assert.equal(legacyDashboardMessagesTarget('/dashboard', '?messagesRoomId=room%26one'), '/academy/messages?messagesRoomId=room%26one')
  assert.equal(legacyDashboardMessagesTarget('/dashboard', '?workspace=profile&messagesReturnRoomId=room'), null)
  assert.equal(legacyDashboardMessagesTarget('/dashboard', '?wallet=1'), null)
  assert.equal(legacyDashboardMessagesTarget('/business-chats', ''), null)
  assert.equal(legacyDashboardMessagesTarget('/dashboard', '?workspace=universal-inbox&inboxRoomId=room'), null)
  assert.equal(academyMessagesPath(''), '/academy/messages')
})

test('Universal Inbox is distinct; Academy restore and Business Chats stay in their own routes', () => {
  const read = file => readFileSync(new URL('../frontend/src/' + file, import.meta.url), 'utf8')
  const dashboard = read('features/dashboard/DashboardPage.jsx')
  const nav = read('features/dashboard/DashboardHeader.jsx')
  assert.doesNotMatch(dashboard, /dashboardResourceState\('messages'/)
  assert.match(dashboard, /activeWorkspace\.key === 'universal-inbox' \? \(\s*<MessagesWorkspace variant="universal"/)
  assert.match(dashboard, /if \(normalized === 'universal-inbox'\) \{[\s\S]*?navigate\(universalInboxPath\(String\(targetId \|\| ''\)\)\)/)
  assert.match(nav, /navigate\(universalInboxPath\(\)\)/)
  assert.doesNotMatch(nav, /navigate\('\/messages'\)|messagesUnread/)
  assert.match(nav, /navigate\('\/business-chats'\)/)
  assert.doesNotMatch(read('features/dashboard/DashboardSidebar.jsx'), /btn-open-yh-messages/)
  assert.doesNotMatch(read('features/dashboard/DashboardMobileShell.jsx'), /\['messages', 'Messages'\]/)
  const academy = read('features/academy/AcademyMessagesWorkspace.jsx')
  assert.match(academy, /rooms.find\(room => room.roomId === routeRoomId\)/)
  assert.match(academy, /void openRoom\(targetRoom\)/)
  assert.match(academy, /yh_academy_open_message_room_id/)
})
