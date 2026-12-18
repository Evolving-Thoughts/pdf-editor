import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { ocrManifest } from '../../../pwa/plugin'

const sha = (text: string | Uint8Array) => createHash('sha256').update(text).digest('hex')
const NETWORK_SHA = sha('network')
/** A kept entry whose body cannot be read. */
const UNREADABLE = '<unreadable>'

type Listener = (event: { request: Request; respondWith: (answer: Promise<Response>) => void }) => void

/** Runs pwa/sw.js against an in-memory Cache Storage that also holds caches of other projects on the same origin. */
function worker(stores: Record<string, Record<string, string>>, ocrFiles: string[] = [], puts: string[] = [],
  options: { network?: () => Promise<Response>; ocrHashes?: Record<string, string[]> } = {}) {
  const listeners: Record<string, Listener> = {}
  const cacheOf = (name: string) => ({
    match: async (request: Request | string) => {
      const body = stores[name]?.[typeof request === 'string' ? request : request.url]
      if (body === UNREADABLE) return new Response(new ReadableStream({ pull: controller => controller.error(new TypeError('unreadable')) }))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (request: Request | string, response?: Response) => {
      const url = typeof request === 'string' ? request : request.url
      puts.push(url)
      if (response) (stores[name] ??= {})[url] = await response.text()
    },
    addAll: async () => {},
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
    delete: async () => true,
    match: async (request: Request) => {
      for (const name of Object.keys(stores)) { const hit = await cacheOf(name).match(request); if (hit) return hit }
      return undefined
    },
  }
  const self = {
    __VERSION__: '2', __FILES__: ['index.html'], __OCR__: 'pdf-editor-ocr-a', __OCR_FILES__: ocrFiles,
    __OCR_HASHES__: options.ocrHashes ?? Object.fromEntries(ocrFiles.map(path => [path, [NETWORK_SHA]])),
    registration: { scope: 'https://someone.github.io/pdf-editor/' },
    addEventListener: (type: string, listener: Listener) => { listeners[type] = listener },
  }
  const source = readFileSync(new URL('../../../pwa/sw.js', import.meta.url), 'utf8')
  new Function('self', 'caches', 'fetch', source)(self, caches, options.network ?? (async () => new Response('network')))
  return async (url: string, cache: RequestCache = 'default') => {
    let answer: Promise<Response> | undefined
    listeners.fetch({ request: new Request(url, { cache }), respondWith: given => { answer = given } })
    return answer ? (await answer).text() : 'not handled'
  }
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
