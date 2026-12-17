export const HOMEPAGE_SHELL_FILE = 'home-entry.html'

const site = 'https://www.younghustlersuniverse.com'
const title = 'Young Hustlers Universe | The Future of Global Networking'
const headline = 'The Future of Global Networking'
const description = 'Young Hustlers is a global organization built for trusted access, verified connection, and real opportunity across borders.'
const image = site + '/images/newlogojpg.jpg'

const metadata = [
  '<title data-yhu-home-title>' + title + '</title>',
  '<meta data-yhu-home-meta name="description" content="' + description + '" />',
  '<link data-yhu-home-meta rel="canonical" href="' + site + '/" />',
  '<meta data-yhu-home-meta property="og:type" content="website" />',
  '<meta data-yhu-home-meta property="og:site_name" content="Young Hustlers Universe" />',
  '<meta data-yhu-home-meta property="og:url" content="' + site + '/" />',
  '<meta data-yhu-home-meta property="og:title" content="' + title + '" />',
  '<meta data-yhu-home-meta property="og:description" content="' + description + '" />',
  '<meta data-yhu-home-meta property="og:image" content="' + image + '" />',
  '<meta data-yhu-home-meta property="og:image:type" content="image/jpeg" />',
  '<meta data-yhu-home-meta property="og:image:width" content="1254" />',
  '<meta data-yhu-home-meta property="og:image:height" content="1254" />',
  '<meta data-yhu-home-meta property="og:image:alt" content="Young Hustlers Universe logo" />',
  '<meta data-yhu-home-meta name="twitter:card" content="summary" />',
  '<meta data-yhu-home-meta name="twitter:title" content="' + title + '" />',
  '<meta data-yhu-home-meta name="twitter:description" content="' + description + '" />',
  '<meta data-yhu-home-meta name="twitter:image" content="' + image + '" />',
  '<meta data-yhu-home-meta name="twitter:image:alt" content="Young Hustlers Universe logo" />',
  '<style>',
  '  #yhu-home-preview { box-sizing: border-box; min-height: 100vh; min-height: 100svh; display: grid; place-content: center; padding: 24px; text-align: center; font-family: system-ui, sans-serif; background: #101010; color: #fff; }',
  '  :root[data-yhu-appearance="bright"] #yhu-home-preview { background: #fff; color: #171717; }',
  '  #yhu-home-preview h1 { font-size: clamp(2rem, 8vw, 4.5rem); line-height: 1.08; }',
  '  #yhu-home-preview p { max-width: 46ch; margin: 1em auto; }',
  '  #yhu-home-preview a { display: inline-block; border-radius: 8px; margin: .25em; padding: .7em 1.2em; background: #d6ac62; color: #141008; font-weight: 700; }',
  '</style>',
].join('\n    ')

const preview = [
  '<div id="root"><main id="yhu-home-preview">',
  '  <h1>' + headline + '</h1>',
  '  <p>' + description + '</p>',
  '  <p><a href="/register">Join YHU</a> <a href="/login">Sign in</a></p>',
  '</main></div>',
  '<script>',
  '  (() => {',
  '    const from = new URLSearchParams(location.search);',
  '    const query = new URLSearchParams();',
  '    for (const name of ["ref", "referral", "referralCode"]) {',
  '      const value = from.get(name);',
  '      if (value) query.set(name, value);',
  '    }',
  '    if (!query.size) return;',
  '    for (const link of document.querySelectorAll("#yhu-home-preview a")) link.search = query.toString();',
  '  })();',
  '</script>',
].join('\n    ')

export function createHomepageShell(spaShell) {
  const titlePattern = /<title>YH Universe<\/title>/
  const rootPattern = /<div id="root"><div id="yhu-plaza-boot"[^>]*>[\s\S]*?<\/div><\/div>/
  if (!titlePattern.test(spaShell) || !rootPattern.test(spaShell)) {
    throw new Error('[YHU Vite] Unable to locate generic SPA shell placeholders.')
  }
  return spaShell.replace(titlePattern, metadata).replace(rootPattern, preview)
}
