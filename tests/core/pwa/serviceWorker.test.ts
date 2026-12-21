import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { appVersion, ocrManifest } from '../../../pwa/plugin'

const sha = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex')
const NETWORK_SHA = sha('network')
/** A kept entry whose body cannot be read. */
const UNREADABLE = '<unreadable>'

type Listener = (event: { request: Request; respondWith: (answer: Promise<Response>) => void; resultingClientId?: string; waitUntil: (work: Promise<unknown>) => void }) => void
type LiveClient = { id: string; url: string }

/** Runs pwa/sw.js against an in-memory Cache Storage that also holds caches of other projects on the same origin. */
function worker(stores: Record<string, Record<string, string>>, ocrFiles: string[] = [], puts: string[] = [],
  options: { network?: () => Promise<Response>; putFails?: boolean; ocrHashes?: Record<string, string[]>; version?: string; clients?: LiveClient[] } = {}) {
  const listeners: Record<string, Listener> = {}
  const cacheOf = (name: string) => ({
    match: async (request: Request | string) => {
      const body = stores[name]?.[typeof request === 'string' ? request : request.url]
      if (body === UNREADABLE) return new Response(new ReadableStream({ pull: controller => controller.error(new TypeError('unreadable')) }))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (request: Request | string, response?: Response) => {
      const url = typeof request === 'string' ? request : request.url
      if (options.putFails) throw new DOMException('quota', 'QuotaExceededError')
      puts.push(url)
      if (response) (stores[name] ??= {})[url] = await response.text()
    },
    addAll: async () => {},
    keys: async () => Object.keys(stores[name] ?? {}).map(url => new Request(url)),
    delete: async (request: Request | string) => {
      const url = typeof request === 'string' ? request : request.url, had = !!stores[name] && url in stores[name]
      if (had) delete stores[name][url]
      return had
    },
  })
  const caches = {
    keys: async () => Object.keys(stores),
    has: async (name: string) => name in stores,
    open: async (name: string) => { stores[name] ??= {}; return cacheOf(name) },
    delete: async (name: string) => { const had = name in stores; delete stores[name]; return had },
    match: async (request: Request) => {
      for (const name of Object.keys(stores)) { const hit = await cacheOf(name).match(request); if (hit) return hit }
      return undefined
    },
  }
  const self = {
    __VERSION__: options.version ?? '2', __FILES__: ['index.html'], __OCR__: 'pdf-editor-ocr-a', __OCR_FILES__: ocrFiles,
    __OCR_HASHES__: options.ocrHashes ?? Object.fromEntries(ocrFiles.map(path => [path, [NETWORK_SHA]])),
    registration: { scope: 'https://someone.github.io/pdf-editor/' },
    addEventListener: (type: string, listener: Listener) => { listeners[type] = listener },
    clients: { matchAll: async () => options.clients ?? [], claim: async () => {} },
  }
  const source = readFileSync(new URL('../../../pwa/sw.js', import.meta.url), 'utf8')
  new Function('self', 'caches', 'fetch', source)(self, caches, options.network ?? (async () => new Response('network')))
  const work: Promise<unknown>[] = []
  const waitUntil = (given: Promise<unknown>) => { work.push(given) }
  const fetchAt = async (url: string, cache: RequestCache = 'default') => {
    let answer: Promise<Response> | undefined
    listeners.fetch({ request: new Request(url, { cache }), respondWith: given => { answer = given }, waitUntil })
    return answer ? (await answer).text() : 'not handled'
  }
  return Object.assign(fetchAt, {
    /** A tab loads the app: the navigation request as the browser sends it, with the tab's new client id. */
    navigate: async (clientId: string) => {
      let answer: Promise<Response> | undefined
      const request = { url: 'https://someone.github.io/pdf-editor/', method: 'GET', mode: 'navigate', cache: 'default' } as unknown as Request
      listeners.fetch({ request, resultingClientId: clientId, respondWith: given => { answer = given }, waitUntil })
      await answer
      await Promise.all(work)
    },
    activate: async () => {
      listeners.activate({ waitUntil } as never)
      await Promise.all(work)
    },
    /** A page posts to this worker as its controller. */
    message: async (data: unknown, clientId: string) => {
      listeners.message({ data, source: { id: clientId }, waitUntil } as never)
      await Promise.all(work)
    },
  })
}

describe('T39.2: the service worker answers only from its own caches', () => {
  it('a file another project on the same origin cached is fetched, not taken from that project\'s cache', async () => {
    const url = 'https://someone.github.io/pdf-editor/assets/app.js'
    const fetchFrom = worker({ 'other-project-v1': { [url]: 'foreign' }, 'pdf-editor-app-2': {} })
    expect(await fetchFrom(url)).toBe('network')
  })

  it('a file of the app comes from its cache, also from the version before', async () => {
    const now = 'https://someone.github.io/pdf-editor/assets/app.js', before = 'https://someone.github.io/pdf-editor/assets/lazy-old.js'
    const fetchFrom = worker({ 'pdf-editor-app-1': { [before]: 'old part', [now]: 'stale' }, 'pdf-editor-app-2': { [now]: 'current' } })
    expect(await fetchFrom(now)).toBe('current')
    expect(await fetchFrom(before)).toBe('old part')
  })

  it('only the OCR files of the build are kept, never one with a query or another path under ocr/ (Review Codex 11)', async () => {
    const base = 'https://someone.github.io/pdf-editor/', puts: string[] = []
    const fetchFrom = worker({ 'pdf-editor-app-2': {} }, ['ocr/lang/deu.traineddata.gz'], puts)
    expect(await fetchFrom(`${base}ocr/lang/deu.traineddata.gz?cache=bust`)).toBe('not handled')
    expect(await fetchFrom(`${base}ocr/anything-else.bin`)).toBe('not handled')
    expect(puts).toEqual([])
    expect(await fetchFrom(`${base}ocr/lang/deu.traineddata.gz`)).toBe('network')
    expect(puts).toEqual([`${base}ocr/lang/deu.traineddata.gz`])
  })
})

describe('Gemini review 13: the OCR cache keeps only what the build shipped, and „no-cache“ reaches the network', () => {
  const base = 'https://someone.github.io/pdf-editor/', model = `${base}ocr/lang/deu.traineddata.gz`

  it('a login page or a cut-off download is passed on but never kept', async () => {
    const puts: string[] = [], stores = { 'pdf-editor-app-2': {} }
    const fetchFrom = worker(stores, ['ocr/lang/deu.traineddata.gz'], puts, { network: async () => new Response('<html>Anmelden</html>') })
    expect(await fetchFrom(model)).toBe('<html>Anmelden</html>')
    expect(puts).toEqual([])
  })

  it('„no-cache“ asks the network first and keeps its good answer; offline the kept copy still serves', async () => {
    let online = true
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'kept copy' } }
    const network = async () => { if (!online) throw new TypeError('offline'); return new Response('network') }
    const fetchFrom = worker(stores, ['ocr/lang/deu.traineddata.gz'], [], { network })
    expect(await fetchFrom(model)).toBe('kept copy')
    expect(await fetchFrom(model, 'no-cache')).toBe('network')
    expect(stores['pdf-editor-ocr-a'][model]).toBe('network')
    online = false
    expect(await fetchFrom(model, 'no-cache')).toBe('network')
  })

  it('a damaged kept copy is never served on „no-cache“: it is deleted, offline the request fails; a good one still serves (Codex r4 6)', async () => {
    const network = async () => { throw new TypeError('offline') }
    const damaged: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'kaputt' } }
    await expect(worker(damaged, ['ocr/lang/deu.traineddata.gz'], [], { network })(model, 'no-cache')).rejects.toThrow()
    expect(damaged['pdf-editor-ocr-a'][model]).toBeUndefined()
    const good: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'network' } }
    expect(await worker(good, ['ocr/lang/deu.traineddata.gz'], [], { network })(model, 'no-cache')).toBe('network')
    expect(good['pdf-editor-ocr-a'][model]).toBe('network')
  })

  it('a damaged kept copy is replaced on „no-cache“ by the good network answer', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'kaputt' } }
    expect(await worker(stores, ['ocr/lang/deu.traineddata.gz'])(model, 'no-cache')).toBe('network')
    expect(stores['pdf-editor-ocr-a'][model]).toBe('network')
  })

  it('a checked kept copy serves when the network answers with an error or with other bytes (Codex 6, Gemini 7)', async () => {
    for (const answer of [new Response('busy', { status: 503 }), new Response('<html>Anmelden</html>')]) {
      const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'network' } }
      expect(await worker(stores, ['ocr/lang/deu.traineddata.gz'], [], { network: async () => answer.clone() })(model, 'no-cache')).toBe('network')
      expect(stores['pdf-editor-ocr-a'][model]).toBe('network')
    }
  })

  it('good bytes from the network are passed on even when keeping them fails (storage full)', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {} }
    expect(await worker(stores, ['ocr/lang/deu.traineddata.gz'], [], { putFails: true })(model)).toBe('network')
    const kept: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: 'kaputt' } }
    expect(await worker(kept, ['ocr/lang/deu.traineddata.gz'], [], { putFails: true })(model, 'no-cache')).toBe('network')
  })

  it('a kept copy that cannot be read counts as damaged on „no-cache“: it is deleted and the network answers (Codex r5 4)', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-2': {}, 'pdf-editor-ocr-a': { [model]: UNREADABLE } }
    expect(await worker(stores, ['ocr/lang/deu.traineddata.gz'])(model, 'no-cache')).toBe('network')
    expect(stores['pdf-editor-ocr-a'][model]).toBe('network')
  })

  it('the cache name follows the content of the OCR files, not their size', () => {
    const one = ocrManifest([{ path: 'ocr/a.bin', bytes: new TextEncoder().encode('AAAA') }])
    const same = ocrManifest([{ path: 'ocr/a.bin', bytes: new TextEncoder().encode('AAAA') }])
    const other = ocrManifest([{ path: 'ocr/a.bin', bytes: new TextEncoder().encode('BBBB') }])
    expect(one.name).toBe(same.name)
    expect(other.name).not.toBe(one.name)
    expect(one.hashes['ocr/a.bin']).toEqual([sha('AAAA')])
  })
})

describe('app files of a version an open tab still runs are kept (Codex review 7)', () => {
  const tab = (id: string) => ({ id, url: `https://someone.github.io/pdf-editor/?tab=${id}` })

  it('a tab on version 1 keeps its files through versions 2 and 3; once it is gone they go', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {}, 'other-project': {} }
    await worker(stores, [], [], { version: '1' }).navigate('a')
    stores['pdf-editor-app-2'] = {}
    await worker(stores, [], [], { version: '2', clients: [tab('a')] }).activate()
    stores['pdf-editor-app-3'] = {}
    await worker(stores, [], [], { version: '3', clients: [tab('a'), { id: 'x', url: 'https://someone.github.io/other/' }] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-1', 'pdf-editor-app-2', 'pdf-editor-app-3'])
    expect(stores['other-project']).toEqual({})
    stores['pdf-editor-app-4'] = {}
    await worker(stores, [], [], { version: '4', clients: [] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-3', 'pdf-editor-app-4'])
    expect(Object.keys(stores['pdf-editor-clients'] ?? {}).filter(key => key.includes('__client__'))).toEqual([])
  })

  it('a version that comes back (a rollback) counts as the newest: the next version keeps it as the one before (Codex review)', async () => {
    const stores: Record<string, Record<string, string>> = {}
    for (const version of ['aaa', 'bbb', 'aaa', 'ccc']) {
      stores[`pdf-editor-app-${version}`] ??= {}
      await worker(stores, [], [], { version, clients: [] }).activate()
    }
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-aaa', 'pdf-editor-app-ccc'])
    stores['pdf-editor-app-ddd'] = {}
    await worker(stores, [], [], { version: 'ddd', clients: [] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-ccc', 'pdf-editor-app-ddd'])
  })

  it('versions are hashes: which one is older comes from the order the caches were made', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-f00': {}, 'pdf-editor-app-0aa': {}, 'pdf-editor-app-9bb': {}, 'pdf-editor-app-1cc': {} }
    await worker(stores, [], [], { version: '1cc', clients: [] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-'))).toEqual(['pdf-editor-app-9bb', 'pdf-editor-app-1cc'])
    const url = 'https://someone.github.io/pdf-editor/part.js'
    stores['pdf-editor-app-9bb'][url] = 'before'
    expect(await worker(stores, [], [], { version: '1cc' })(url)).toBe('before')
  })

  it('a tab whose version is not known keeps at most the two versions before; the cache shares its room with the vault (review 4)', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {}, 'pdf-editor-app-2': {}, 'pdf-editor-app-3': {}, 'pdf-editor-app-4': {}, 'pdf-editor-app-5': {} }
    await worker(stores, [], [], { version: '5', clients: [tab('unbekannt')] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-3', 'pdf-editor-app-4', 'pdf-editor-app-5'])
  })

  it('tabs on old versions keep at most two older versions, the ones in use first', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {}, 'pdf-editor-app-2': {}, 'pdf-editor-app-3': {}, 'pdf-editor-app-4': {}, 'pdf-editor-app-5': {} }
    const open = [tab('a'), tab('b'), tab('c')]
    for (const [id, version] of [['a', '1'], ['b', '2'], ['c', '3']]) await worker(stores, [], [], { version, clients: open }).navigate(id)
    await worker(stores, [], [], { version: '5', clients: open }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-2', 'pdf-editor-app-3', 'pdf-editor-app-5'])
  })

  it('a page tells the worker that controls it which version it runs, so its tab no longer counts as unknown', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {} }
    await worker(stores, [], [], { version: '1', clients: [tab('u')] }).message({ type: 'loaded' }, 'u')
    Object.assign(stores, { 'pdf-editor-app-2': {}, 'pdf-editor-app-3': {}, 'pdf-editor-app-4': {} })
    await worker(stores, [], [], { version: '4', clients: [tab('u')] }).activate()
    expect(Object.keys(stores).filter(name => name.startsWith('pdf-editor-app-')).sort()).toEqual(['pdf-editor-app-1', 'pdf-editor-app-3', 'pdf-editor-app-4'])
  })

  it('loading the app drops the notes of tabs that are closed, not only a new version does', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {} }
    for (const id of ['a', 'b', 'c']) await worker(stores, [], [], { version: '1', clients: [] }).navigate(id)
    expect(Object.keys(stores['pdf-editor-clients']).map(url => url.split('/').pop())).toEqual(['c'])
  })

  it('a tab whose version is not known (opened before this worker kept track) keeps the versions before, up to that bound', async () => {
    const stores: Record<string, Record<string, string>> = { 'pdf-editor-app-1': {}, 'pdf-editor-app-2': {}, 'pdf-editor-app-3': {} }
    await worker(stores, [], [], { version: '3', clients: [tab('unbekannt')] }).activate()
    expect(Object.keys(stores).sort()).toEqual(['pdf-editor-app-1', 'pdf-editor-app-2', 'pdf-editor-app-3', 'pdf-editor-clients'])
  })
})

describe('app version', () => {
  it('the same files give the same version; another file content gives another', () => {
    const files = (text: string) => [{ path: 'index.html', bytes: new TextEncoder().encode('<html>') }, { path: 'assets/app.js', bytes: new TextEncoder().encode(text) }]
    expect(appVersion(files('a'))).toBe(appVersion(files('a')))
    expect(appVersion(files('a'))).not.toBe(appVersion(files('b')))
    expect(appVersion(files('a'))).toMatch(/^[0-9a-f]{12}$/)
  })
})
