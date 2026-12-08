import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
const read = (name) => fs.readFileSync(new URL('../YHUApp.swiftpm/' + name, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const theme = read('Shared/DesignSystem/YHUTheme.swift')
const dashboard = (name) => read('Features/Dashboard/' + name + '.swift')
const colors = Object.fromEntries([...theme.matchAll(/static let (\w+) = adaptive\(light: 0x([\da-f]+), dark: 0x([\da-f]+)\)/g)].map(([, k,l,d]) => [k,{l,d}]))
const luma = (hex) => hex.match(/../g).map((x,i)=>{
 const s=parseInt(x,16)/255
 return (s<=.04045?s/12.92:((s+.055)/1.055)**2.4)*[.2126,.7152,.0722][i]
}).reduce((a,b)=>a+b,0)
const ratio = (a,b) => (Math.max(luma(a),luma(b))+.05)/(Math.min(luma(a),luma(b))+.05)
test('Notifications uses contrasting surfaces for both read states and keeps the original Dark card', () => {
 const n=dashboard('YHUNotificationsView')
 assert.match(n,/colorScheme == \.light \? \(item\.isRead \? YHUTheme\.surface : YHUTheme\.raised\) : Color\(red: 0\.043, green: 0\.113, blue: 0\.20\)/)
 assert.match(n,/Text\(item.title\)\s+\.font\(\.headline\)\s+\.foregroundColor\(YHUTheme\.text\)/)
})
test('Referrals and Resources share readable surfaces; both chat views render readable text and inputs', () => {
 const r=dashboard('YHUReferralResourcesView')
 const support=dashboard('YHUDashboardSupportView')
 const coach=read('Features/Academy/YHUAcademyCoachView.swift')
 assert.equal(colors.surface.d,'0b1d33')
 assert.match(r,/static let card = YHUTheme\.surface/)
 assert.equal((r.match(/\.background\(YHUUtilityStyle\.card\)/g)||[]).length,2)
 assert.match(support,/Text\(message.text\)\s+\.font\(\.subheadline\)\s+\.foregroundColor\(YHUTheme\.text\)/)
 assert.match(support,/if colorScheme == \.light && messageText.isEmpty/)
 assert.match(coach,/item.role == "user" \? YHUTheme\.raised : YHUTheme\.surface\)/)
 for (const text of [coach,support]) assert.match(text,/\.yhuLightEditorSurface\(\)/)
 for (const f of ['text','muted','cyan']) for (const b of ['surface','raised']) assert.ok(ratio(colors[f].l,colors[b].l)>=4.5)
})
test('All six progress bars use the Light-only style and the bar is visible even at zero', () => {
 const count=['YHUDashboardView','YHUDashboardSquadView','YHUDivisionHomeView','YHUDivisionApplicationView'].map(dashboard).join('').match(/\.yhuProgressAppearance\(\)/g).length
 assert.equal(count,6)
 assert.match(theme,/if colorScheme == \.light \{\s+content\.progressViewStyle\(YHULightProgressStyle\(\)\)\s+\} else \{\s+content/)
 const fill = colors.blue.l
 const [,track,outline] = theme.match(/Capsule\(\)\s*\.fill\(YHUTheme.rgb\(0x([\da-f]+)\)\)\s*\.overlay\(Capsule\(\)\.strokeBorder\(YHUTheme\.rgb\(0x([\da-f]+)\)/)
 assert.ok(ratio(fill,track)>=3)
 assert.ok(ratio(outline,colors.background.l)>=3)
 assert.ok(ratio(outline,colors.raised.l)>=3)
 assert.match(theme,/if fraction > 0/)
})
test('Loading mark has a Light backing while Dark keeps its original option and reduce-motion logic', () => {
 const loader=read('Shared/DesignSystem/YHULoadingLogo.swift')
 assert.match(loader,/if colorScheme == \.light \{[\s\S]+?\.fill\(YHUTheme\.surface\)[\s\S]+?\} else if onLightSurface \{/)
 assert.match(loader,/animated && !reduceMotion && scenePhase == \.active/)
})
