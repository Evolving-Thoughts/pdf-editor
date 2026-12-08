// Copies the PDF.js decoders and data (JBIG2/JPEG 2000/colour WebAssembly, CMaps, standard fonts, ICC profiles)
// into public/pdfjs, so scanned and non-embedded-font PDFs render without any third-party CDN.
import { cpSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const source = join(root, 'node_modules/pdfjs-dist'), target = join(root, 'public/pdfjs')
const folders = ['wasm', 'cmaps', 'standard_fonts', 'iccs']

rmSync(target, { recursive: true, force: true })
for (const folder of folders) cpSync(join(source, folder), join(target, folder), { recursive: true })
cpSync(join(source, 'LICENSE'), join(target, 'LICENSE'))
console.log(`PDF.js assets: ${folders.map(folder => `${folder} (${readdirSync(join(target, folder)).length})`).join(', ')}`)
