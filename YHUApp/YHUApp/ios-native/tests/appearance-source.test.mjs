import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root=fileURLToPath(new URL('../YHUApp.swiftpm/',import.meta.url))
const read=p=>fs.readFileSync(path.join(root,p),'utf8')
const app=read('App/YHUApp.swift')
const settings=read('Features/Settings/YHUSettingsView.swift')
const theme=read('Shared/DesignSystem/YHUTheme.swift')
const webRoot=fileURLToPath(new URL('../../../../', import.meta.url))
const roles=Object.fromEntries([...theme.matchAll(/static let (\w+) = adaptive\(light: 0x([0-9a-f]{6}), dark: 0x([0-9a-f]{6})\)/g)].map(([,role,light,dark])=>[role,{light,dark}]))

function luminance(hex){
 const rgb=hex.match(/../g).map(x=>parseInt(x,16)/255)
 const linear=rgb.map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
 return linear[0]*.2126+linear[1]*.7152+linear[2]*.0722
}
function contrast(left,right){
 const a=luminance(left),b=luminance(right)
 return (Math.max(a,b)+.05)/(Math.min(a,b)+.05)
}
function swiftFiles(dir){
 return fs.readdirSync(dir,{withFileTypes:true}).flatMap(e=>e.isDirectory()?swiftFiles(path.join(dir,e.name)):e.name.endsWith('.swift')?[path.join(dir,e.name)]:[])
}

test('Appearance is one persisted setting with Dark preserved for existing installs',()=>{
 for(const code of [app,settings])assert.match(code,/@AppStorage\("yhu\.appearance\.v1"\) private var appearance: YHUAppearance = \.dark/)
 assert.match(theme,/case light, dark/)
 assert.match(settings,/Picker\("Appearance", selection: \$appearance\)/)
 assert.match(app,/\.preferredColorScheme\(appearance\.colorScheme\)/)
})
test('no screen or sheet forces a separate appearance over the app setting',()=>{
 const files=['App','Core','Features','Shared'].flatMap(d=>swiftFiles(path.join(root,d)))
 const forced=files.flatMap(f=>fs.readFileSync(f,'utf8').match(/\.preferredColorScheme\([^\n]+\)/g)||[])
 assert.deepEqual(forced,['.preferredColorScheme(appearance.colorScheme)'])
})
test('text, accent and status colors meet 4.5:1 on the main backgrounds',()=>{
 for(const mode of ['light','dark']){
  for(const foreground of ['text','muted','accent','warning','success','error'])
   for(const background of ['background','panel','surface','raised']){
    const ratio=contrast(roles[foreground][mode],roles[background][mode])
    assert.ok(ratio>=4.5,`${mode} ${foreground} on ${background}: ${ratio.toFixed(2)}`)
   }
  assert.ok(contrast(roles.onAccent[mode],roles.action[mode])>=4.5,`${mode} text on solid action`)
 }
})
test('web canvas, surface, text, muted and edge palette match app theme roles', () => {
 const css=fs.readFileSync(path.join(webRoot,'frontend/src/app/WebAppearance.css'),'utf8')
 const [dark, bright]=[...css.matchAll(/:root(?:\[data-yhu-appearance="bright"\])?\s*\{([^}]+)/g)].map(m=>m[1])
 const bindings={canvas:'background',surface:'panel',text:'text',muted:'muted',edge:'edge',hover:'raised'}
 for(const [web,appRole] of Object.entries(bindings)){
   assert.equal(roles[appRole].dark, dark.match(new RegExp('--yhu-web-'+web+': #([0-9a-f]{6})'))[1])
   assert.equal(roles[appRole].light, bright.match(new RegExp('--yhu-web-'+web+': #([0-9a-f]{6})'))[1])
 }
 assert.match(theme,/case \.light|\? "Bright" : "Dark"/)
 assert.match(theme,/\.strokeBorder\(YHUTheme.goldEdge, lineWidth: 1\)/)
})

test('the app packages the exact web fonts and licenses, with native Dynamic Type scaling', () => {
 const manifest=read('Package.swift')
 const font=read('Shared/DesignSystem/YHUFont.swift')
 const project=fs.readFileSync(new URL('../../project.yml',import.meta.url),'utf8')
 for(const name of ['Inter-Variable.ttf','LiberationSerif-Bold.ttf','Inter-OFL.txt','Liberation-OFL.txt']){
  assert.deepEqual(fs.readFileSync(path.join(root,'Resources',name)),fs.readFileSync(path.join(webRoot,'frontend/web-public/fonts/yhu',name)))
  assert.ok(manifest.includes('.copy("Resources/'+name+'")'))
 }
 assert.ok(project.includes('ios-native/YHUApp.swiftpm/Resources'))
 assert.match(font,/CTFontManagerRegisterFontsForURL/)
 assert.match(font,/relativeTo: style/)
 assert.match(app,/\.font\(YHUFont.text\(\)\)/)
 assert.match(read('Features/Dashboard/YHUDashboardView.swift'),/YHUFont.title\(/)
})

test('startup keeps the web canvas and gold activity bar, without the old blue auth effect', () => {
 const splash=read('Features/Splash/YHUSplashView.swift')
 assert.match(splash,/YHUTheme.background.ignoresSafeArea\(\)/)
 assert.match(splash,/Capsule\(\).fill\(YHUTheme.edge\)/)
 assert.match(splash,/Capsule\(\).fill\(YHUTheme.loadingFill\)/)
 assert.doesNotMatch(splash,/YHUBackground\(\)/)
})

test('Light auth backdrop does not inherit the Dark artwork',()=>{
 assert.match(theme,/if colorScheme == \.dark \{\s*Image\("YHUAuthBackground"/)
 assert.match(theme,/\} else \{\s*RadialGradient\(colors: \[YHUTheme\.raised/)
})
