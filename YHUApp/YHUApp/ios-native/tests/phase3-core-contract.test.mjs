import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
const app = file => fs.readFileSync(new URL('../YHUApp.swiftpm/' + file, import.meta.url), 'utf8')
const web = file => fs.readFileSync(new URL('../../../../' + file, import.meta.url), 'utf8')

test('signed-in workspaces bind all three divisions to a non-optional session before loading or submitting', () => {
  const src = app('Features/Dashboard/YHUDivisionHomeView.swift')
  assert.match(src, /let isRoadmap = .+\s+guard let token = try YHUKeychain.read\(\), !token.isEmpty/)
  assert.doesNotMatch(src, /if isRoadmap \{[^{}]+\} else \{\s*token = nil/)
  assert.match(src, /workspaceRoute,\s+expectedToken: token,[\s\S]+guard !Task.isCancelled, \(try\? YHUKeychain.read\(\)\) == token/)
  assert.match(src, /guard let token = composerToken[\s\S]+postToAcademyCommunity\(cleanDetail, expectedToken: token\)/)
  assert.match(src, /requestObject\(kind.route, method: "POST", json: payload, expectedToken: token\)/)
})

test('the shared backend registers app routes for all three divisions, profile, and Business Chats', () => {
  const routes = web('routes/apiRoutes.js')
  const server = web('server.js')
  for (const [method, path] of [
    ['get', 'academy/community/members/:userId/profile'],
    ['get', 'plaza/messages'],
    ['post', 'plaza/messages/from-business-member/:targetUserId'],
    ['post', 'plaza/opportunities'], ['post', 'plaza/requests'],
    ['post', 'plaza/bridge'], ['post', 'academy/feed/posts'],
    ['get','realtime/notifications'], ['post','realtime/notifications/read-all'],
  ]) {
    const pattern = path === 'academy/community/members/:userId/profile'
      ? /router\.get\('\/academy\/community\/members\/:[^/']+\/profile'/
      : null
    if (pattern) assert.match(routes + server, pattern)
    else assert.ok(routes.includes("router." + method + "('/" + path + "', auth,"), method + ' ' + path)
  }
  for (const [method,path] of [
    ['get','federation/deal-rooms'], ['post','federation/deal-rooms'],
    ['post','federation/connect/requests'], ['get','federation/connect/my-requests'],
    ['get','member/system-notifications'], ['post','member/system-notifications/read-all'],
  ]) assert.ok(server.includes("app."+method+"('/api/"+path+"', requireApiUser,"), path)
})

test('notification reads keep the active account, snapshot IDs and exact acknowledgements', () => {
  const src = app('Features/Dashboard/YHUNotificationsView.swift')
  assert.match(src, /sessionRevision == revision && sessionToken == token && \(try\? YHUKeychain.read\(\)\) == token/)
  assert.match(src, /if !enabled \{ notices.removeAll \{ \$0.authority == "business-chat" \} \}/)
  assert.match(src, /reply\["notificationId"\] as\? String == notice.rawID/)
  assert.match(src, /json: \["notificationIds": batch.map \{ \$0.rawID \}\], expectedToken: token/)
  assert.match(src, /let confirmed = Set\(batch.filter \{ read.contains\(\$0.rawID\) \}.map \{ \$0.id \}\)/)
  assert.match(src, /if acknowledged.contains\(item.id\) \{ item.isRead = true \}/)
  assert.match(src, /let eventDate = latest\?\.date \?\? YHUBiz.date\(YHUBiz.text\(thread.raw, "createdAt", "created_at"\)\)/)
  assert.doesNotMatch(src, /stamp.string\(from: thread.updated\)/)
})

test('actual realtime handler forwards only the submitted snapshot to the owner-scoped repository', async () => {
  const calls = []
  const controller = { exports: {} }
  const source = web('controllers/realtimeControllers.js')
  vm.runInNewContext(source, {
    module: controller, exports: controller.exports, console: { error() {} },
    require(id) {
      assert.equal(id, '../backend/repositories/realtimeSupabaseRepo')
      return {
        async readAllNotifications(owner, ids) {
          calls.push([owner, [...ids]])
          return { readNotificationIds: ids.filter(id => id === 'visible-saved') }
        }
      }
    },
  })
  const result = {}
  const res = {
    status(code) { result.status = code; return res },
    json(body) { result.body = JSON.parse(JSON.stringify(body)); return res }
  }
  await controller.exports.readAllNotifications({
    user: { id: 'qa-owner' },
    body: { notificationIds: ['visible-saved', 'not-confirmed', 'visible-saved'] }
  }, res)
  assert.deepEqual(calls, [['qa-owner', ['visible-saved', 'not-confirmed']]])
  assert.deepEqual(result.body, { success: true, readNotificationIds: ['visible-saved'] })
})

test('Plaza notification aliases use existing native destinations without dropping the exact ID', () => {
  const notices = app('Features/Dashboard/YHUNotificationsView.swift')
  const dash = app('Features/Dashboard/YHUDashboardView.swift')
  const views = app('Features/Dashboard/YHUDivisionHomeView.swift')
  const desk = app('Features/Plazas/YHUPlazaWorkspace.swift')
  assert.match(notices, /case "plaza-directory-chat": return \.conversation/)
  assert.match(notices, /case "plaza-directory-request": return \.request/)
  for (const kind of ['conversations', 'requests', 'meetups', 'patron-desk']) {
    assert.ok(notices.includes('"plaza-' + kind + '"'), kind)
  }
  assert.match(notices, /target.hasPrefix\("plazas-"\)/)
  assert.match(dash, /openBusinessChats\(conversationID: recordID\)/)
  assert.match(dash, /let verified = await check\("plazas"\)[\s\S]*if verified.approved \{[\s\S]*YHUPlazaAlertDestination\(kind: kind, recordID: recordID\)/)
  assert.match(views, /URLQueryItem\(name: "requestId", value: focusedRecordID\)/)
  assert.match(views, /\/api\/plaza\/meetups\?limit=200/)
  assert.match(views, /rows = verifiedRows.filter \{ \$0.recordID == focusedRecordID \}/)
  assert.match(desk, /if access, !initialRequestID.isEmpty, !handledInitialRequest/)
  assert.match(desk, /YHUDash.text\(\$0, "id"\) == initialRequestID[\s\S]*selectedRequest = request/)
})

test('notification conversation fetch keeps exact authorized thread instead of silently selecting a merged sibling', () => {
  const view = app('Features/Dashboard/YHUBusinessChatsView.swift')
  const model = app('Features/Dashboard/YHUBusinessChatsModel.swift')
  assert.match(view, /model.start\(user: currentUserId, conversationID: initialConversationID\)/)
  assert.match(model, /URLQueryItem\(name: "conversationId", value: focusedConversationID\)/)
  assert.match(model, /let key = item.id == focusedID \? "focus:" \+ item.id : item.key/)
  assert.match(model, /if !focusedConversationID.isEmpty && selectedID == focusedConversationID \{\s*return threads.first \{ \$0.id == selectedID \}/)
  assert.match(model, /if pendingConversationFocus && threads.contains\(where: \{ \$0.id == focusedConversationID \}\)/)
})

