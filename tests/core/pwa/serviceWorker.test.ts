import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

type Listener = (event: { request: Request; respondWith: (answer: Promise<Response>) => void }) => void

/** Runs pwa/sw.js against an in-memory Cache Storage that also holds caches of other projects on the same origin. */
function worker(stores: Record<string, Record<string, string>>, ocrFiles: string[] = [], puts: string[] = []) {
  const listeners: Record<string, Listener> = {}
  const cacheOf = (name: string) => ({
    match: async (request: Request | string) => {
      const body = stores[name]?.[typeof request === 'string' ? request : request.url]
      return body === undefined ? undefined : new Response(body)
    },
    put: async (request: Request | string) => { puts.push(typeof request === 'string' ? request : request.url) },
    addAll: async () => {},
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
    registration: { scope: 'https://someone.github.io/pdf-editor/' },
    addEventListener: (type: string, listener: Listener) => { listeners[type] = listener },
  }
  const source = readFileSync(new URL('../../../pwa/sw.js', import.meta.url), 'utf8')
  new Function('self', 'caches', 'fetch', source)(self, caches, async () => new Response('network'))
  return async (url: string) => {
    let answer: Promise<Response> | undefined
    listeners.fetch({ request: new Request(url), respondWith: given => { answer = given } })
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
