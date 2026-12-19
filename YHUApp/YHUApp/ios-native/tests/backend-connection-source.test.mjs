import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read = file => fs.readFileSync(new URL('../YHUApp.swiftpm/' + file, import.meta.url), 'utf8')

test('Universal Inbox separates native scope, unread badges, profile and notification destinations', () => {
 const messages = read('Features/Messages/YHUMessagesView.swift')
 const dash = read('Features/Dashboard/YHUDashboardView.swift')
 const notifications = read('Features/Dashboard/YHUNotificationsView.swift')
 const profiles = read('Features/Dashboard/YHUUniverseSearchView.swift')
 const division = read('Features/Dashboard/YHUDivisionHomeView.swift')
 assert.match(messages, /\/api\/realtime\/rooms\?scope=universal/)
 assert.match(messages, /guard scope.acceptsList\(result\),[\s\S]*rooms = records.filter \{ scope.acceptsRoom\(\$0\) \}/)
 assert.match(messages, /guard rooms.contains\(where: \{ \$0.id == id \}\)[\s\S]*selectedID = id/)
 assert.match(messages, /"includeHistory": false/)
 assert.match(messages, /"\x26scope=universal"/)
 assert.match(messages, /json.merging\(\["roomScope": scope.rawValue\]/)
 assert.match(messages, /scope == \.universal \? eventScope == "universal" : eventScope != "universal"/)
 assert.match(dash, /let scope = YHUMessageScope.universal[\s\S]*messagesUnread = rooms.filter \{ scope.acceptsRoom\(\$0\) \}/)
 assert.match(dash, /case "universal-inbox":\s*openMessages\(scope: \.universal, roomID: jump.id\)[\s\S]*case "messages":\s*openMessages\(scope: \.academy, roomID: jump.id\)/)
 assert.match(notifications, /case "universal-inbox", "universal-message":\s*return "universal-inbox"/)
 assert.match(profiles, /initialRoomId: route.id,\s*scope: \.universal/)
 assert.match(profiles, /"roomScope": "universal"[\s\S]*YHUMessageScope.universal.acceptsRoom\(room\)/)
 assert.match(division, /YHUMessagesView\(currentUserId: currentUserId\)/)
})

test('YHUApp auth keeps the shared HTTPS origin and recognized account endpoints', () => {
 const auth = read('Core/API/YHUAPI.swift')
 const session = read('Core/Authentication/YHUSession.swift')
 const routes = fs.readFileSync(new URL('../../../../routes/apiRoutes.js', import.meta.url), 'utf8')
 for (const route of ['login', 'register', 'verify-otp', 'resend-otp', 'forgot-password', 'verify-forgot-otp', 'reset-password', 'logout']) {
   assert.ok(routes.includes("router.post('/" + route + "'"), route)
 }
 assert.match(auth, /static let baseURL = URL\(\s*string: "https:\/\/www\.younghustlersuniverse\.com"/)
 assert.match(session, /YHUAPI.request\("\/api\/universe\/profile", token: token\)/)
 assert.match(session, /\[401, 410\]\.contains\(apiError.status\)/)
})

test('YHUApp wallet uses authenticated server identity and waits for payout acknowledgement', () => {
 const model = read('Features/Wallet/YHUWalletModel.swift')
 assert.match(model, /"\/api\/universe\/profile",\s*expectedToken: sessionToken/)
 assert.doesNotMatch(model, /sessionToken\.split\(/)
 assert.match(model, /"\/api\/payouts\/my-ledger",\s*expectedToken: sessionToken/)
 assert.match(model, /"\/api\/payouts\/withdrawal-requests",\s*method: "POST",\s*json: payload,\s*expectedToken: sessionToken/)
 assert.match(model, /savedPayout, "sourceRecordId"\) == requestID[\s\S]*UserDefaults\.standard\.removeObject/)
 assert.match(model, /payload\["sourceRecordId"\] = requestID/)
})

test('native Deal Rooms handles partial backend results without showing a false empty list', () => {
 const app = read('Features/Dashboard/YHUDivisionHomeView.swift')
 assert.match(app, /timeout: isDealRooms \? 15 : 30/)
 assert.match(app, /guard !Task.isCancelled, \(try\? YHUKeychain.read\(\)\) == token else/)
 assert.match(app, /isDealRooms && payload\["partial"\] as\? Bool == true/)
 assert.match(app, /if incompleteDealRooms && verifiedRows.isEmpty \{[\s\S]*error = rows.isEmpty[\s\S]*return[\s\S]*rows = verifiedRows/)
 assert.match(app, /if incompleteDealRooms \{\s*notice = "Some Deal Rooms could not be loaded/)
})

test('iOS Wallet requires a verified balance for the draft currency and reconciles a replay first', () => {
 const model = read('Features/Wallet/YHUWalletModel.swift')
 assert.match(model, /items.contains[\s\S]*let sameDraft[\s\S]*if sameDraft[\s\S]*return true[\s\S]*let fresh = try await/)
 assert.match(model, /let fresh = try await YHUAPI.requestObject\(\s*"\/api\/payouts\/balance\?currency=\\\(draft.currency\)",\s*expectedToken: sessionToken/)
 assert.match(model, /verifiedCurrency == draft.currency,\s*let verifiedAvailable, verifiedAvailable.isFinite/)
 assert.match(model, /YHUWalletData.amount\(payload\["amount"\]\) <= verifiedAvailable/)
})

test('native payout notifications open existing Wallet history with the exact owner-verified record', () => {
 const notices = read('Features/Dashboard/YHUNotificationsView.swift')
 const dash = read('Features/Dashboard/YHUDashboardView.swift')
 const view = read('Features/Wallet/YHUWalletView.swift')
 const wallet = read('Features/Wallet/YHUWalletModel.swift')
 assert.match(notices, /item.exactPayoutID == nil \? target : "payout"/)
 assert.match(dash, /case "payout":\s*notificationPayoutID = YHUWalletData.validPayoutID\(jump.id\)/)
 assert.match(view, /payoutID == nil \? "overview" : "payout-history"/)
 assert.match(wallet, /"\/api\/payouts\/my-ledger\/\\\(id\)",\s*expectedToken: sessionToken/)
 assert.match(wallet, /YHUWalletData.text\(payout, "id"\) == id[\s\S]*payouts.insert\(payout, at: 0\)/)
})
