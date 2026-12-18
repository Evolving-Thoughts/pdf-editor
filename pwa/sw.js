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
/** What each of them holds (SHA-256 as shipped, and unpacked for a .gz a server sends encoded): nothing else is kept. */
const OCR_HASHES = new Map(Object.entries(self.__OCR_HASHES__).map(([path, hashes]) => [at(path), hashes]))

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
    // Text recognition data (16 MB) is kept on first use, not with the app, and only as the build shipped it (a captive
    // portal's page or a cut-off download is passed on, never kept). „no-cache“ (a check after a damaged copy) asks the
    // network first; offline the kept copy still serves, but only once it is checked again: a damaged one is deleted
    // (Codex r4 6).
    event.respondWith(caches.open(OCR).then(async cache => {
      const fresh = request.cache === 'no-cache' || request.cache === 'reload'
      let kept = await cache.match(request)
      if (kept && !fresh) return kept
      if (kept && !await shipped(url.href, kept.clone())) { await cache.delete(request).catch(() => false); kept = undefined }
      let response
      try { response = await fetch(request) } catch (problem) { if (kept) return kept; throw problem }
      if (response.ok && await shipped(url.href, response.clone())) await cache.put(request, response.clone())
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

/** Whether a response holds exactly an OCR file of this build; a body that cannot be read does not (Codex r5 4). */
async function shipped(href, response) {
  const hashes = OCR_HASHES.get(href)
  if (!hashes) return false
  try {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()))
    return hashes.includes([...digest].map(byte => byte.toString(16).padStart(2, '0')).join(''))
  } catch { return false }
}
