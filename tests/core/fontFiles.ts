import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, vi } from 'vitest'

/** Lets the app load its bundled font files in a test, from where the packages keep them; returns the names loaded so far. */
export function serveFontFiles(): string[] {
  const loaded: string[] = []
  beforeEach(() => {
    loaded.length = 0
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const file = /\/(@fontsource\/[\w-]+\/files\/([\w-]+\.woff))/.exec(url)
      if (!file) throw new Error(`Unexpected request: ${url}`)
      loaded.push(file[2])
      return new Response(readFileSync(resolve('node_modules', file[1])))
    }))
  })
  afterEach(() => vi.unstubAllGlobals())
  return loaded
}
