// Service worker of the PDF-Editor (T39.2). Filled in by pwa/plugin.ts at build time. It holds only the app's own files:
// what someone opens, types or signs never passes through here (files are read from disk, drafts live in the vault).
const VERSION = self.__VERSION__
const FILES = self.__FILES__
const OCR = self.__OCR__
const APP_PREFIX = 'pdf-editor-app-'
const APP = APP_PREFIX + VERSION
const scope = new URL(self.registration.scope)
const at = path => new URL(path, scope).href
/** The text recognition files of this build: only these are kept, without a query. */
const OCR_FILES = new Set(self.__OCR_FILES__.map(at))

self.addEventListener('install', event => {
  // No skipWaiting here: the new version waits until the page lets it take over (no open document, or consent).
  event.waitUntil(caches.open(APP).then(cache => cache.addAll(FILES.map(path => new Request(at(path), { cache: 'reload' })))))
})

self.addEventListener('message', event => {
  if (event.data === 'activate') self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    // The version before stays one round, so a tab still on it can load its lazy parts until it reloads.
    const apps = names.filter(name => name.startsWith(APP_PREFIX) && name !== APP)
      .sort((a, b) => Number(b.slice(APP_PREFIX.length)) - Number(a.slice(APP_PREFIX.length)))
    const stale = [...apps.slice(1), ...names.filter(name => name.startsWith('pdf-editor-ocr-') && name !== OCR)]
    await Promise.all(stale.map(name => caches.delete(name)))
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', event => {
  const { request } = event
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(APP).then(cache => cache.match(at('index.html'))).then(page => page ?? fetch(request)))
    return
  }
  if (url.pathname.startsWith(scope.pathname + 'ocr/')) {
    // Anything else under ocr/ (another path, a query) goes to the network as it is and is not kept.
    if (url.search || !OCR_FILES.has(url.href)) return
    // Text recognition data (16 MB) is kept on first use, not with the app.
    event.respondWith(caches.open(OCR).then(async cache => {
      const kept = await cache.match(request)
      if (kept) return kept
      const response = await fetch(request)
      if (response.ok) await cache.put(request, response.clone())
      return response
    }))
    return
  }
  event.respondWith(ownMatch(request).then(kept => kept ?? fetch(request)))
})

/** Only the app's own caches: `caches.match` would search every cache of the origin, other projects on it included.
 *  The current version first, then the one before (a tab still on it loads its lazy parts from there). */
async function ownMatch(request) {
  const names = (await caches.keys()).filter(name => name.startsWith(APP_PREFIX))
    .sort((a, b) => (b === APP) - (a === APP) || Number(b.slice(APP_PREFIX.length)) - Number(a.slice(APP_PREFIX.length)))
  for (const name of names) {
    const kept = await (await caches.open(name)).match(request)
    if (kept) return kept
  }
  return undefined
}
