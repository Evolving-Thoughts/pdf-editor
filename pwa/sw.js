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
/** Which version each open tab of the app was loaded with: its files stay until the tab is gone (Codex review 7). */
const CLIENTS = 'pdf-editor-clients'
const CLIENT_PREFIX = at('__client__/')
/** At most this many older versions stay: their caches share the room of the origin with the vault (review 4). */
const MAX_OLDER = 2

self.addEventListener('install', event => {
  // No skipWaiting here: the new version waits until the page lets it take over (no open document, or consent).
  event.waitUntil(caches.open(APP).then(cache => cache.addAll(FILES.map(path => new Request(at(path), { cache: 'reload' })))))
})

self.addEventListener('message', event => {
  if (event.data === 'activate') self.skipWaiting()
  // A page this worker controls since it loaded (or since it took over a first visit) runs its version.
  else if (event.data?.type === 'loaded' && event.source?.id) event.waitUntil(remember(event.source.id))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys()
    // Every version an open tab still runs (one that declined „Neu laden“ over several releases) stays, so it can load its
    // lazy parts until it reloads, then the version before; a tab of unknown version keeps the newest older ones. Never more
    // than MAX_OLDER: a tab older than that reloads to get its parts.
    const inUse = await versionsInUse().catch(() => null)
    const older = (await activated(names)).filter(name => name !== APP)
    const used = older.filter(name => inUse?.has(name.slice(APP_PREFIX.length)))
    const kept = new Set([...new Set(inUse ? [...used, ...older.slice(0, 1)] : older)].slice(0, MAX_OLDER))
    const stale = [...older.filter(name => !kept.has(name)), ...names.filter(name => name.startsWith('pdf-editor-ocr-') && name !== OCR)]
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
    if (event.resultingClientId) event.waitUntil(remember(event.resultingClientId).then(() => forgetClosed(event.resultingClientId)))
    event.respondWith(caches.open(APP).then(cache => cache.match(at('index.html'))).then(page => page ?? fetch(request)))
    return
  }
  if (url.pathname.startsWith(scope.pathname + 'ocr/')) {
    // Anything else under ocr/ (another path, a query) goes to the network as it is and is not kept.
    if (url.search || !OCR_FILES.has(url.href)) return
    // Text recognition data (16 MB) is kept on first use, not with the app, and only as the build shipped it (a captive
    // portal's page or a cut-off download is passed on, never kept). „no-cache“ (a check after a damaged copy) asks the
    // network first; the kept copy still serves when the network fails or answers with an error or other bytes, but only
    // once it is checked again: a damaged one is deleted (Codex r4 6, Codex 6). Keeping is best effort: a full storage
    // never costs the good bytes just downloaded.
    event.respondWith(caches.open(OCR).then(async cache => {
      const fresh = request.cache === 'no-cache' || request.cache === 'reload'
      let kept = await cache.match(request)
      if (kept && !fresh) return kept
      if (kept && !await shipped(url.href, kept.clone())) { await cache.delete(request).catch(() => false); kept = undefined }
      let response
      try { response = await fetch(request) } catch (problem) { if (kept) return kept; throw problem }
      const good = response.ok && await shipped(url.href, response.clone())
      if (good) await cache.put(request, response.clone()).catch(() => undefined)
      else if (kept) return kept
      return response
    }))
    return
  }
  event.respondWith(ownMatch(request).then(kept => kept ?? fetch(request)))
})

/** Notes the version a tab is loaded with. */
async function remember(clientId) {
  try { await (await caches.open(CLIENTS)).put(CLIENT_PREFIX + encodeURIComponent(clientId), new Response(VERSION)) } catch { /* unknown counts as in use */ }
}

/** The notes of the open tabs; notes of closed tabs go. `loading`: a tab whose page is still on its way (not listed yet). */
async function forgetClosed(loading) {
  const notes = await caches.open(CLIENTS)
  const open = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(client => client.url.startsWith(scope.href))
  const ids = new Set([...open.map(client => client.id), ...(loading ? [loading] : [])].map(id => CLIENT_PREFIX + encodeURIComponent(id)))
  for (const note of await notes.keys()) if (note.url.startsWith(CLIENT_PREFIX) && !ids.has(note.url)) await notes.delete(note)
  return { notes, ids: new Set(open.map(client => CLIENT_PREFIX + encodeURIComponent(client.id))) }
}

/** The versions the open tabs of the app run. Null if one tab's version is not known. */
async function versionsInUse() {
  const { notes, ids } = await forgetClosed()
  const versions = new Set()
  for (const key of ids) {
    const note = await notes.match(key)
    if (!note) return null
    versions.add(await note.text())
  }
  return versions
}

/** In which order the versions took over, kept with the tabs' notes: a version is a hash of the app's files, so it says
 *  nothing about its age, and a version that comes back (a rollback) is the newest again. */
const ORDER = at('__versions__')

/** The app's own version caches, newest first. One activated before the order was kept counts by when its cache was made. */
async function newestFirst(names) {
  const own = names.filter(name => name.startsWith(APP_PREFIX)).reverse()
  let order = []
  try { order = await (await (await caches.open(CLIENTS)).match(ORDER))?.json() ?? [] } catch { /* none kept yet */ }
  const rank = name => order.lastIndexOf(name.slice(APP_PREFIX.length))
  return own.map((name, index) => ({ name, index })).sort((a, b) => rank(b.name) - rank(a.name) || a.index - b.index).map(({ name }) => name)
}

/** Notes this version as the newest that took over, then lists the version caches newest first. */
async function activated(names) {
  const order = (await newestFirst(names)).reverse().map(name => name.slice(APP_PREFIX.length)).filter(version => version !== VERSION)
  try { await (await caches.open(CLIENTS)).put(ORDER, new Response(JSON.stringify([...order, VERSION]))) } catch { /* order by cache age */ }
  return newestFirst(names)
}

/** Only the app's own caches: `caches.match` would search every cache of the origin, other projects on it included.
 *  The current version first, then the one before (a tab still on it loads its lazy parts from there). */
async function ownMatch(request) {
  const names = (await newestFirst(await caches.keys())).sort((a, b) => (b === APP) - (a === APP))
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
