import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

function filesIn(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? filesIn(path) : [path]
  })
}

/** T39.2: writes sw.js next to index.html with the list of the app's own files, so it starts without a network. */
export function serviceWorker(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'pdf-editor-service-worker',
    apply: 'build',
    configResolved(resolved) { config = resolved },
    closeBundle() {
      const out = config.build.outDir
      const all = filesIn(out).map(path => relative(out, path).split(sep).join('/'))
      const files = all.filter(path => path !== 'sw.js' && !path.startsWith('ocr/')).sort()
      const ocrFiles = all.filter(path => path.startsWith('ocr/')).sort()
      const ocr = ocrManifest(ocrFiles.map(path => ({ path, bytes: readFileSync(join(out, path)) })))
      const source = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
        .replace('self.__VERSION__', JSON.stringify(appVersion(files.map(path => ({ path, bytes: readFileSync(join(out, path)) })))))
        .replace('self.__FILES__', JSON.stringify(files))
        .replace('self.__OCR__', JSON.stringify(ocr.name))
        .replace('self.__OCR_FILES__', JSON.stringify(ocrFiles))
        .replace('self.__OCR_HASHES__', JSON.stringify(ocr.hashes))
      writeFileSync(join(out, 'sw.js'), source)
    },
  }
}

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** The app's version from its files' content: the same build gives the same version, so a deploy without a change asks
 *  no open tab to reload. */
export const appVersion = (files: readonly { path: string; bytes: Uint8Array }[]): string =>
  createHash('sha256').update(files.map(({ path, bytes }) => `${path}:${sha256(bytes)}`).join('\n')).digest('hex').slice(0, 12)

/** The OCR cache's name from the files' content (Gemini review 13), and what each file may hold: its bytes, and for a .gz
 *  also unpacked, since a server may send it encoded and the browser unpacks it on the way. */
export function ocrManifest(files: readonly { path: string; bytes: Uint8Array }[]): { name: string; hashes: Record<string, string[]> } {
  const hashes: Record<string, string[]> = {}
  for (const { path, bytes } of files) {
    hashes[path] = [sha256(bytes)]
    if (path.endsWith('.gz')) try { hashes[path].push(sha256(gunzipSync(bytes))) } catch { /* not gzip after all */ }
  }
  const name = createHash('sha256').update(files.map(({ path }) => `${path}:${hashes[path][0]}`).join('\n')).digest('hex').slice(0, 12)
  return { name: `pdf-editor-ocr-${name}`, hashes }
}
