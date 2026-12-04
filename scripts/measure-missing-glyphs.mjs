// T21.8 measurement: how often does a paragraph's font lack a character that
// another subset of the SAME typeface in the document has?
//
// For every proved paragraph and every probe character (letters, digits,
// German characters, common punctuation) the script asks the same code the
// worker uses: can the paragraph write it with its own fonts (editBlock)? If
// not, does a donor subset exist (findDonors)? Identical files are counted once.
//
// Usage:
//   node scripts/measure-missing-glyphs.mjs                 # tests/fixtures (incl. real/), qa-artifacts
//   node scripts/measure-missing-glyphs.mjs some.pdf dir/   # own files or folders
//   node scripts/measure-missing-glyphs.mjs --timing        # plus search duration on large synthetic PDFs
// The real corpus is not in the repository: `npm run fixtures:real` downloads it
// to tests/fixtures/real/, which this script then includes.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { performance } from 'node:perf_hooks'
import { createServer } from 'vite'

const PROBE = [...'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789äöüÄÖÜß.,;:!?-–„“"\'()€%&/']
const PAGE_LIMIT = Number(process.env.PAGE_LIMIT ?? 60)
const args = process.argv.slice(2).filter(a => !a.startsWith('--'))
const timing = process.argv.includes('--timing')

const server = await createServer({ configFile: false, logLevel: 'error', appType: 'custom', server: { middlewareMode: true, hmr: false } })
const load = path => server.ssrLoadModule(path)
const { analyze } = await load('/src/core/sourceText/mixedPdf.ts')
const { editBlock } = await load('/src/core/sourceText/mixedBlocks.ts')
const { findDonors } = await load('/src/core/sourceText/sameFont.ts')

function pdfFiles(paths) {
  const out = []
  const walk = p => {
    if (!existsSync(p)) return
    if (statSync(p).isDirectory()) for (const e of readdirSync(p)) walk(join(p, e))
    else if (p.toLowerCase().endsWith('.pdf')) out.push(p)
  }
  paths.forEach(walk)
  return out
}

/** Probe characters a block cannot write with its own fonts (appended at the end, in its last style). */
function missingIn(block) {
  return PROBE.filter(c => !block.text.includes(c) && !editBlock(block, block.text + c).ok)
}

async function measure(bytes) {
  const doc = { pages: 0, analyzed: 0, blocks: 0, pairs: 0, missing: 0, lent: 0, chars: new Map(), searchMs: 0, searches: 0, problems: 0 }
  let pageCount = 1
  for (let i = 0; i < Math.min(pageCount, PAGE_LIMIT); i++) {
    let result
    try { result = await analyze(bytes, i) } catch { doc.problems++; if (i === 0) pageCount = 1; continue }
    pageCount = result.doc.getPageCount()
    doc.pages = pageCount
    doc.analyzed++
    for (const block of result.blocks) {
      doc.blocks++
      const lacking = missingIn(block)
      doc.pairs += PROBE.length
      if (!lacking.length) continue
      doc.missing += lacking.length
      const fonts = [...new Set(block.glyphs.filter(g => !g.actual).map(g => g.font))]
      const start = performance.now()
      const donors = await findDonors(result.doc, result.revision, fonts, lacking)
      doc.searchMs += performance.now() - start
      doc.searches++
      doc.lent += donors.size
      for (const c of donors.keys()) doc.chars.set(c, (doc.chars.get(c) ?? 0) + 1)
    }
  }
  return doc
}

const roots = args.length ? args : ['tests/fixtures', 'qa-artifacts']
const seen = new Set(), rows = []
for (const file of pdfFiles(roots)) {
  const bytes = new Uint8Array(readFileSync(file))
  const hash = createHash('sha256').update(bytes).digest('hex')
  if (seen.has(hash)) continue
  seen.add(hash)
  rows.push({ file: relative(process.cwd(), file), ...(await measure(bytes)) })
}

const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(2)} %` : '–')
console.log(`Probe: ${PROBE.length} Zeichen je Absatz, höchstens ${PAGE_LIMIT} Seiten je PDF. ${rows.length} verschiedene PDFs.`)
console.log('Datei | Seiten (analysiert) | Absätze | fehlende Zeichen | davon aus derselben Schrift | Anteil')
for (const r of rows.filter(r => r.blocks))
  console.log(`${r.file} | ${r.pages} (${r.analyzed}) | ${r.blocks} | ${r.missing} | ${r.lent} | ${pct(r.lent, r.missing)}${r.chars.size ? ` · ${[...r.chars].map(([c, n]) => `${c}×${n}`).join(' ')}` : ''}`)
const sum = key => rows.reduce((s, r) => s + r[key], 0)
const without = rows.filter(r => !r.file.includes('zwei-teilmengen'))
const sumOf = (list, key) => list.reduce((s, r) => s + r[key], 0)
console.log(`\nSumme: ${sum('blocks')} Absätze, ${sum('missing')} fehlende Absatz×Zeichen-Paare (${pct(sum('missing'), sum('pairs'))} aller geprüften Paare), davon ${sum('lent')} aus derselben Schrift anderswo im Dokument (${pct(sum('lent'), sum('missing'))}).`)
console.log(`Ohne das eigens gebaute Fixture: ${sumOf(without, 'missing')} fehlend, ${sumOf(without, 'lent')} aus derselben Schrift (${pct(sumOf(without, 'lent'), sumOf(without, 'missing'))}); PDFs mit mindestens einem Treffer: ${without.filter(r => r.lent).length} von ${without.length}.`)
console.log(`PDFs ohne nachgewiesene Absätze (z. B. nur Bilder, Formulare, nicht unterstützte Schriften): ${rows.filter(r => !r.blocks).length}. Seiten mit Analysefehler: ${sum('problems')}.`)
if (!existsSync('tests/fixtures/real')) console.log('Echter Korpus nicht vorhanden (tests/fixtures/real/). Messen mit: npm run fixtures:real && node scripts/measure-missing-glyphs.mjs')

if (timing) {
  const { PDFDocument, PDFName, StandardFonts } = await import('pdf-lib')
  const { tagSubset } = await import('./fixtures/two-subsets.mjs')
  const fontkit = (await import('@pdf-lib/fontkit')).default
  const time = async (label, bytes, pageIndex = 0) => {
    const result = await analyze(bytes, pageIndex)
    const block = result.blocks[0], fonts = [...new Set(block.glyphs.map(g => g.font))]
    const runs = []
    for (let k = 0; k < 3; k++) {
      // A fresh document per run: the per-document cache would hide the scan.
      const fresh = await analyze(bytes, pageIndex)
      const start = performance.now()
      await findDonors(fresh.doc, `${fresh.revision}:${k}`, fonts, ['ß', 'Ω'])
      runs.push(performance.now() - start)
    }
    const start = performance.now()
    await findDonors(result.doc, `${result.revision}:0`, fonts, ['ß', 'Ω'])
    console.log(`${label}: Suche ${runs.map(ms => `${ms.toFixed(0)} ms`).join(' / ')}, aus dem Cache ${(performance.now() - start).toFixed(2)} ms (Analyse der Seite separat).`)
  }
  // The PDF of scripts/large-document-smoke.mjs (400 pages, one shared standard font).
  const large = await PDFDocument.create(), helvetica = await large.embedFont(StandardFonts.Helvetica)
  for (let i = 1; i <= 400; i++) large.addPage([595, 842]).drawText(`Langes Dokument Seite ${i}`, { x: 50, y: 780, size: 20, font: helvetica })
  await time('large-document-smoke (400 Seiten, Helvetica)', await large.save())
  // Worst case for the name filter: every page its own subset of the same typeface.
  const subsets = await PDFDocument.create()
  subsets.registerFontkit(fontkit)
  const woff = readFileSync('node_modules/@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff')
  for (let i = 1; i <= 400; i++) {
    const f = await subsets.embedFont(woff, { subset: true })
    subsets.addPage([595, 842]).drawText(`Seite ${i} hat eine eigene Teilmenge`, { x: 50, y: 780, size: 14, font: f })
  }
  // pdf-lib names its subsets without a tag; give them one as Word does (AAAAAB+NotoSans-Regular …).
  const tagged = await PDFDocument.load(await subsets.save())
  tagged.getPages().forEach((page, i) => {
    const tag = [...i.toString(26).padStart(6, '0')].map(d => String.fromCharCode(65 + parseInt(d, 26))).join('')
    for (const [, ref] of page.node.Resources().lookup(PDFName.of('Font')).entries()) tagSubset(tagged, tagged.context.lookup(ref), `${tag}+NotoSans-Regular`)
  })
  await time('400 Seiten, je eine eigene Teilmenge derselben Schrift', await tagged.save())
}
await server.close()
