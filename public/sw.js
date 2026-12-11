const CACHE = 'yhu-static-v3'

const PRECACHE = [
  '/manifest.webmanifest',
  '/pwa/yhu-gold-192.png',
  '/pwa/yhu-gold-512.png',
]

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(PRECACHE))
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('yhu-static-') && key !== CACHE)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request

  // Range requests are for chunks of a resource; do not serve or cache them as full files.
  if (request.method !== 'GET' || request.headers.has('range')) return

  const url = new URL(request.url)

  if (url.origin !== self.location.origin) return

  if (
    request.mode === 'navigate' ||
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/socket.io/') ||
    url.pathname.startsWith('/uploads/') ||
    url.pathname.startsWith('/admin') ||
    url.pathname.startsWith('/internal/') ||
    url.pathname.startsWith('/collections')
  ) {
    return
  }

  if (
    !url.pathname.startsWith('/assets/') &&
    !url.pathname.startsWith('/images/') &&
    !url.pathname.startsWith('/pwa/') &&
    !url.pathname.startsWith('/sounds/') &&
    url.pathname !== '/manifest.webmanifest'
  ) {
    return
  }

  const store = caches.open(CACHE).catch(() => null)
  const cached = store.then((cache) => cache?.match(request)).catch(() => null)
  let copy
  const network = cached.then(async (hit) => {
    if (hit) return hit
    const response = await fetch(request)
    if (response.status === 200 && response.ok) {
      try { copy = response.clone() } catch { /* Continue with the original response. */ }
    }
    return response
  })

  event.respondWith(network)
  event.waitUntil(
    network.then(async () => {
      if (!copy) return
      const cache = await store
      if (cache) await cache.put(request, copy)
    }).catch(() => {
      // Storage failures should never block a valid network asset.
    })
  )
})
