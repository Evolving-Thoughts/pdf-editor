// Writes src/core/bundledWidths.ts: how wide each letter of the bundled fonts is, measured from the files the export embeds.
// Run it again after an update of a @fontsource package: node scripts/measure-bundled-fonts.mjs
import { readFileSync, writeFileSync } from 'node:fs'
import fontkit from '@pdf-lib/fontkit'

const LETTERS = [...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...Array.from({ length: 96 }, (_, i) => String.fromCharCode(160 + i)), ...'–—‘’‚“”„•…‹›€'].join('')
const VARIANTS = { plain: ['400', 'normal'], bold: ['700', 'normal'], italic: ['400', 'italic'], boldItalic: ['700', 'italic'] }
const FAMILIES = ['noto-sans', 'noto-serif', 'carlito', 'lato', 'eb-garamond', 'roboto-mono', 'caveat']
/** Caveat swaps letters for other shapes by their neighbours: which glyphs may stand in for a glyph. */
function shapesOf(font) {
  const next = new Map()
  for (const lookup of font.GSUB.lookupList.toArray()) if (lookup.lookupType === 1) for (const table of lookup.subTables) {
    const { coverage } = table
    const from = coverage.version === 1 ? coverage.glyphs : coverage.rangeRecords.flatMap(range => Array.from({ length: range.end - range.start + 1 }, (_, i) => range.start + i))
    from.forEach((id, index) => next.set(id, [...(next.get(id) ?? []), table.version === 1 ? (id + table.deltaGlyphID) & 0xffff : table.substitute.get?.(index) ?? table.substitute[index]]))
  }
  return id => { const all = new Set([id]); for (const one of all) for (const other of next.get(one) ?? []) all.add(other); return [...all] }
}
const rows = []
for (const family of FAMILIES) {
  const variants = Object.entries(VARIANTS).filter(([, [, style]]) => family !== 'caveat' || style === 'normal')
  const cells = variants.map(([variant, [weight, style]]) => {
    const font = fontkit.create(readFileSync(new URL(`../node_modules/@fontsource/${family}/files/${family}-latin-${weight}-${style}.woff`, import.meta.url)))
    const shapes = family === 'caveat' ? shapesOf(font) : id => [id]
    const widths = [...LETTERS].map(letter => {
      const code = letter.codePointAt(0)
      if (!font.hasGlyphForCodePoint(code)) return 0
      const { metrics } = font.hmtx, id = font.glyphForCodePoint(code).id
      // The widest of its shapes counts.
      return Math.max(...shapes(id).map(shape => Math.ceil(metrics.get(Math.min(shape, metrics.length - 1)).advance / font.unitsPerEm * 1000 - 1e-9)))
    })
    const slant = Math.round(Math.tan(Math.abs(font.italicAngle) * Math.PI / 180) * 1000) / 1000
    // Runs of equal widths (a monospaced font) are written once.
    const runs = []
    for (const width of widths) { const last = runs.at(-1); if (last && last[0] === width) last[1]++; else runs.push([width, 1]) }
    return `    ${variant}: { slant: ${slant}, widths: '${runs.map(([width, count]) => count > 1 ? `${width}x${count}` : width).join(' ')}' },`
  })
  rows.push(`  '${family}': {\n${cells.join('\n')}\n  },`)
}
writeFileSync(new URL('../src/core/bundledWidths.ts', import.meta.url), `// Written by scripts/measure-bundled-fonts.mjs, do not edit: advances of the bundled fonts in thousandths of the font size
// (0: the font has no such letter; „600x3“: three times 600), in the order of BUNDLED_LETTERS, and the slant of an italic.
export const BUNDLED_LETTERS = ${JSON.stringify(LETTERS)}
type Variant = 'plain' | 'bold' | 'italic' | 'boldItalic'
export const BUNDLED_WIDTHS: Record<string, Partial<Record<Variant, { slant: number; widths: string }>>> = {
${rows.join('\n')}
}
`)
