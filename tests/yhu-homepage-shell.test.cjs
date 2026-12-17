const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const repo = path.join(__dirname, '..')

test('homepage-only shell has crawlable landing content and shares the generic app bundle', async () => {
  const { createHomepageShell } = await import('../frontend/homepage-shell.mjs')
  const generic = readFileSync(path.join(repo, 'frontend/index.html'), 'utf8')
  const homepage = createHomepageShell(generic)
  assert.match(homepage, /<h1>The Future of Global Networking<\/h1>/)
  assert.match(homepage, /<a href="\/login">Access Terminal<\/a>/)
  assert.match(homepage, /<link data-yhu-home-meta rel="canonical" href="https:\/\/www\.younghustlersuniverse\.com\/"/)
  assert.match(homepage, /property="og:image" content="https:\/\/www\.younghustlersuniverse\.com\/images\/newlogojpg\.jpg"/)
  assert.match(homepage, /name="twitter:card" content="summary"/)
  assert.doesNotMatch(homepage, />Loading Plaza</)
  assert.deepEqual(homepage.match(/<script[^>]+src="[^"]+"[^>]*>/g), generic.match(/<script[^>]+src="[^"]+"[^>]*>/g))
  assert.match(generic, />Loading Plaza</)
  assert.doesNotMatch(generic, /rel="canonical"|property="og:|name="twitter:|id="yhu-home-preview"/)
  assert.throws(() => createHomepageShell('<html></html>'), /Unable to locate/)
})

test('QA server: only the public homepage serves the homepage shell', {
  skip: !process.env.YHU_HOMEPAGE_QA_ORIGIN,
}, async () => {
  const base = new URL(process.env.YHU_HOMEPAGE_QA_ORIGIN)
  assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname), 'Use only a local QA server.')
  const get = (pathname) => fetch(new URL(pathname, base), { redirect: 'manual' })
  const homepage = await get('/?utm_source=qa&ref=qa-referral-should-not-leak')
  assert.equal(homepage.status, 200)
  const homepageHtml = await homepage.text()
  assert.match(homepageHtml, /<h1>The Future of Global Networking<\/h1>/)
  assert.match(homepageHtml, /rel="canonical" href="https:\/\/www\.younghustlersuniverse\.com\/"/)
  assert.match(homepageHtml, /property="og:url" content="https:\/\/www\.younghustlersuniverse\.com\/"/)
  assert.doesNotMatch(homepageHtml, /qa-referral-should-not-leak/)
  const alias = await get('/home-entry.html')
  assert.equal(alias.status, 302)
  assert.equal(alias.headers.get('location'), '/')
  for (const route of ['/dashboard', '/plaza', '/academy', '/federation', '/login']) {
    const page = await get(route)
    assert.equal(page.status, 200, route)
    assert.match(page.headers.get('cache-control'), /no-store/, route)
    assert.doesNotMatch(await page.text(), /rel="canonical"|property="og:|name="twitter:|id="yhu-home-preview"/, route)
  }
  const image = await get('/images/newlogojpg.jpg')
  assert.equal(image.status, 200)
  assert.match(image.headers.get('content-type'), /image\/jpeg/i)
})
