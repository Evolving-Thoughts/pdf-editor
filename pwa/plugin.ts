import { createHash } from 'node:crypto'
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
      const ocr = createHash('sha256').update(ocrFiles.map(path => `${path}:${statSync(join(out, path)).size}`).join('\n')).digest('hex').slice(0, 12)
      const source = readFileSync(new URL('./sw.js', import.meta.url), 'utf8')
        .replace('self.__VERSION__', JSON.stringify(String(Date.now())))
        .replace('self.__FILES__', JSON.stringify(files))
        .replace('self.__OCR__', JSON.stringify(`pdf-editor-ocr-${ocr}`))
        .replace('self.__OCR_FILES__', JSON.stringify(ocrFiles))
      writeFileSync(join(out, 'sw.js'), source)
    },
  }
}
