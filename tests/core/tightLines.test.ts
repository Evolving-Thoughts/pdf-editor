// Redacting a found word between tightly set lines: the area ends at the neighbouring words instead of taking them along.
// Where the pixels carry the text (scans, page images), the full margin is still painted.
import { describe, expect, it } from 'vitest'
import { degrees, PDFArray, PDFDict, PDFDocument, PDFName, popGraphicsState, pushGraphicsState, rgb, setTextRenderingMode, StandardFonts, type PDFPage } from 'pdf-lib'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { redactionMarks } from '../../src/core/textRedaction'
import { coverLines, glyphCover, markArea, markCoverage, pageGlyphs, type GlyphBox } from '../../src/core/textCover'
import { searchDocument, type SearchFragment } from '../../src/core/search'
import { maskRects } from '../../src/core/pdf/rasterMask'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { moveRedaction, resizeRedaction, validateRedactions, type Redaction } from '../../src/core/redactions'
import type { EditorState } from '../../src/core/model'
import { CORE, fitAreas, type TouchedGlyph } from '../../src/core/redaction/fitAreas'
import { IDENTITY, type RemovalArea } from '../../src/core/redaction/removeGeometry'
import { nodeEnv, openView } from './redactionEnv'
import * as fc from 'fast-check'

const size = { width: 600, height: 800 }
const item = (text: string, left: number, top: number): SearchFragment =>
  ({ text, breakAfter: true, quad: [{ x: left, y: top }, { x: left + text.length * 10, y: top }, { x: left + text.length * 10, y: top + 20 }, { x: left, y: top + 20 }] })
const page = (pitch: number, lines = ['Oben links steht', 'Hier GEHEIM drin', 'Unten rechts nah']) => {
  const fragments = lines.map((line, i) => item(line, 100, 200 + i * pitch))
  return { fragments, glyphs: pageGlyphs(fragments, size) }
}
const mark = (fragments: SearchFragment[], glyphs: GlyphBox[], word: string, keep?: 'initials') =>
  redactionMarks([], searchDocument([{ pageIndex: 0, fragments }], word).map(hit => ({ pageId: 'p', size, polygons: hit.polygons, glyphs, ...(keep ? { keep } : {}) })), 'black')
const top = (m: Redaction) => size.height - m.y - m.height, bottom = (m: Redaction) => size.height - m.y
/** The words whose box the area touches at all: the redaction removes these. */
const touched = (m: Redaction, glyphs: GlyphBox[]) => [...new Set(glyphs.filter(g => m.x < g.right && g.left < m.x + m.width && top(m) < g.bottom && g.top < bottom(m)).map(g => g.word))]
  .map(word => glyphs.filter(g => g.word === word).map(g => g.char).join(''))

describe('a hit between tightly set lines takes only its own word', () => {
  for (const [name, pitch] of [['the margin reaches the next line', 21], ['the lines touch', 20], ['the boxes overlap', 17], ['7 pt text on 6 pt lines (form 1040)', 14.6]] as const) it(name, () => {
    const { fragments, glyphs } = page(pitch), [m, ...more] = mark(fragments, glyphs, 'GEHEIM')
    expect(more).toEqual([])
    expect(touched(m, glyphs)).toEqual(['GEHEIM'])
    expect(markCoverage(m, glyphs, size.height)).toMatchObject({ cover: 'full', cut: null })
    // What was cut short is known, so pixels are still painted with the full margin.
    expect(top(m) - m.margin!.above).toBeLessThan(200 + pitch - 2)
    expect(bottom(m) + m.margin!.below).toBeGreaterThan(220 + pitch + 2)
    expect(coverLines([m], new Map([['p', { glyphs, size }]]))).toEqual([m])
  })
  it('keeps the usual margin and stores nothing where the lines stand apart', () => {
    const { fragments, glyphs } = page(30), [m] = mark(fragments, glyphs, 'GEHEIM')
    expect(m.margin).toBeUndefined()
    expect(top(m)).toBeCloseTo(227.6)
    expect(bottom(m)).toBeCloseTo(252.4)
  })
  it('still grows over text that overlaps the word by more than line spacing explains', () => {
    const { fragments, glyphs } = page(12), [m] = mark(fragments, glyphs, 'GEHEIM')
    expect(m.margin).toBeUndefined()
    expect(markCoverage(m, glyphs, size.height).partial).toBe(0)
  })
  it('covers hits on neighbouring lines, each whole', () => {
    const { fragments, glyphs } = page(17, ['Hier GEHEIM drin', 'Hier GEHEIM drin', 'Unten rechts nah']), marks = mark(fragments, glyphs, 'GEHEIM')
    expect(new Set(marks.flatMap(m => touched(m, glyphs)))).toEqual(new Set(['GEHEIM']))
    for (const m of marks) expect(markCoverage(m, glyphs, size.height, marks).cut).toBeNull()
  })
  it('leaves the next word alone when only the margin reaches it', () => {
    const fragments = [{ ...item('Hier GEHEIM drin', 100, 200), advances: [0, 1, 2, 3, 4, 4.15, 5.15, 6.15, 7.15, 8.15, 9.15, 10.15, 10.3, 11.3, 12.3, 13.3, 14.3].map(x => x / 14.3) }]
    const glyphs = pageGlyphs(fragments, size), marks = mark(fragments, glyphs, 'GEHEIM')
    expect(marks.flatMap(m => touched(m, glyphs))).toEqual(['GEHEIM'])
  })
  it('covers both halves of a divided word without the words above and below', () => {
    const { fragments, glyphs } = page(17, ['Oben steht etwas', 'Hier der Miet-', 'vertrag von uns', 'Unten steht noch']), marks = mark(fragments, glyphs, 'Miet')
    expect(marks.flatMap(m => touched(m, glyphs)).sort()).toEqual(['Miet-', 'vertrag'])
    for (const m of marks) expect(markCoverage(m, glyphs, size.height, marks).cut).toBeNull()
  })
  it('keeps initials without reaching the neighbouring lines', () => {
    const { fragments, glyphs } = page(17, ['Oben links steht', 'Hier Mustermann da', 'Unten rechts nah']), [m] = mark(fragments, glyphs, 'Mustermann', 'initials')
    expect(m.keep).toBe('initials')
    expect(touched(m, glyphs)).toEqual(['Mustermann'])
    expect(markCoverage(m, glyphs, size.height).cut).toBeNull()
  })
  it('says so when the person makes such an area smaller than the word', () => {
    const { fragments, glyphs } = page(17), [m] = mark(fragments, glyphs, 'GEHEIM')
    expect(markCoverage(resizeRedaction(m, 'ne', -30, 0, size), glyphs, size.height).cut).toBe('word')
    expect(markCoverage(resizeRedaction(m, 'ne', 0, -8, size), glyphs, size.height).cut).toBe('line')
  })
})

describe('the margin that pixels are painted with', () => {
  const view = { width: 128, height: 128 }, box = { id: 'a', pageId: 'p', x: 10, y: 40, width: 20, height: 10 }
  it('is painted before every area, so it never covers one of another fill', () => {
    const rects = maskRects([{ ...box, fill: 'white' }, { ...box, id: 'b', y: 28, fill: 'black', margin: { above: 5, below: 2 } }], view, view)
    expect(rects).toEqual([
      { left: 10, top: 85, width: 20, height: 17, fill: 'black' },
      { left: 10, top: 78, width: 20, height: 10, fill: 'white' },
      { left: 10, top: 90, width: 20, height: 10, fill: 'black' },
    ])
  })
  it('must be a real length', () => {
    const pages = [{ id: 'p', box: { x: 0, y: 0, width: 100, height: 100 }, unit: 1, rotation: 0 }] as never
    for (const above of [NaN, -1, Infinity]) expect(() => validateRedactions([{ ...box, fill: 'black', margin: { above, below: 0 } }], pages)).toThrow()
  })
})

const LINES = ['Obere Zeile Typografie', 'Hier steht Geheimag gleich', 'Untere Zeile Abschluss']
async function sheet(draw: (page: PDFPage, doc: PDFDocument) => Promise<void> | void, mode = 0, pitch = 11) {
  const doc = await PDFDocument.create(), p = doc.addPage([300, 200]), font = await doc.embedFont(StandardFonts.Helvetica)
  await draw(p, doc)
  p.pushOperators(pushGraphicsState(), setTextRenderingMode(mode))
  LINES.forEach((line, i) => p.drawText(line, { x: 20, y: 150 - i * pitch, size: 12, font }))
  p.pushOperators(popGraphicsState())
  return doc.save({ useObjectStreams: false })
}
/** The font states a far taller ascent and descent than it draws, as many files do (Arial 1.04/−0.33). */
async function tallFont(bytes: Uint8Array, rotation = 0) {
  const doc = await PDFDocument.load(bytes)
  for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict && object.get(PDFName.of('BaseFont'))) {
    const widths = Array.from({ length: 224 }, (_, i) => { try { return Math.round(helvetica.widthOfTextAtSize(String.fromCharCode(i + 32), 1000)) } catch { return 0 } })
    object.set(PDFName.of('FirstChar'), doc.context.obj(32)); object.set(PDFName.of('LastChar'), doc.context.obj(255)); object.set(PDFName.of('Widths'), doc.context.obj(widths))
    object.set(PDFName.of('FontDescriptor'), doc.context.register(doc.context.obj({ Type: 'FontDescriptor', FontName: 'Helvetica', Flags: 32, FontBBox: [-665, -325, 2000, 1040], ItalicAngle: 0, Ascent: 1040, Descent: -325, CapHeight: 716, StemV: 80 })))
  }
  doc.getPage(0).setRotation(degrees(rotation))
  return doc.save({ useObjectStreams: false })
}
const helvetica = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica)

async function redact(bytes: Uint8Array, word: string, env = nodeEnv(200), change: (mark: Redaction, at: { width: number; height: number }) => Redaction = mark => mark) {
  const pages = await inspectPages(bytes, 'x'), view = await openView(bytes), fragments = await view.text(0), at = await view.size(0)
  await view.destroy()
  const marks = redactionMarks([], searchDocument([{ pageIndex: 0, fragments }], word).map(hit => ({ pageId: pages[0].id, size: at, polygons: hit.polygons, glyphs: pageGlyphs(fragments, at) })), 'black').map(mark => change(mark, at))
  const result = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: marks } as unknown as EditorState, env)
  const after = await openView(new Uint8Array(result.source.bytes)), text = (await after.text(0)).map(f => f.text).join('|'), image = await after.rasterize(0, [])
  await after.destroy()
  return { marks, result, text, image: await loadImage(Buffer.from(image.png)) }
}
/** Dark pixels of a page image in a box given in page points from the top. */
function dark(image: Awaited<ReturnType<typeof loadImage>>, box: { x: number; top: number; width: number; height: number }, dpi = 100) {
  const canvas = createCanvas(image.width, image.height), c = canvas.getContext('2d'), k = dpi / 72
  c.drawImage(image, 0, 0)
  const { data } = c.getImageData(Math.round(box.x * k), Math.round(box.top * k), Math.round(box.width * k), Math.round(box.height * k))
  let n = 0
  for (let i = 0; i < data.length; i += 4) if (data[i] < 128) n++
  return n / (data.length / 4)
}

describe('applied to a page', () => {
  it('removes the word and leaves the lines above and below as text', async () => {
    const { result, text, marks } = await redact(await sheet(() => {}), 'Geheimag')
    expect(marks[0].margin).toBeDefined()
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(text).not.toContain('Geheim')
    for (const word of ['Obere', 'Typografie', 'Hier', 'gleich', 'Untere', 'Abschluss']) expect(text).toContain(word)
  })
  for (const rotation of [0, 180]) it(`leaves lines whose font claims to reach into the area (page turned by ${rotation}°)`, async () => {
    const { result, text, marks } = await redact(await tallFont(await sheet(() => {}, 0, 14), rotation), 'Geheimag')
    expect(marks).toHaveLength(1)
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(text).not.toContain('Geheim')
    for (const word of ['Obere', 'Typografie', 'Hier', 'gleich', 'Untere', 'Abschluss']) expect(text).toContain(word)
  })
  it('paints the full margin into a picture under the text and into a page image', async () => {
    const grey = createCanvas(300, 200), c = grey.getContext('2d')
    c.fillStyle = '#fff'; c.fillRect(0, 0, 300, 200)
    const png = grey.toBuffer('image/png')
    const bytes = await sheet(async (p, doc) => { p.drawImage(await doc.embedPng(png), { x: 0, y: 0, width: 300, height: 200 }) }, 3)
    const { marks: [m], result, text, image } = await redact(bytes, 'Geheimag')
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(text).toContain('Untere')
    const strip = { x: m.x + 2, top: 200 - m.y + 0.3, width: m.width - 4, height: m.margin!.below - 0.8 }
    expect(strip.height).toBeGreaterThan(1)
    expect(dark(image, strip)).toBeGreaterThan(0.95)
    const forced = await redact(bytes, 'Geheimag', nodeEnv(200, { compose: async snapshot => { const done = await nodeEnv().compose(snapshot); return { ...done, plans: done.plans.map(plan => ({ kind: 'raster' as const, pageId: plan.pageId, reason: 'verification-failed' as const })) } } }))
    expect(forced.result.plans.map(plan => plan.kind)).toEqual(['raster'])
    expect(dark(forced.image, strip)).toBeGreaterThan(0.95)
  })
  it('reaches the full margin over outlines where the text over them is invisible', async () => {
    // The visible word is a shape as tall as its box; the text over it is hidden, so only the shape shows what to cover.
    const { marks: [m] } = await redact(await sheet(() => {}, 3), 'Geheimag'), margin = m.margin!.below
    const { result, image, text } = await redact(await sheet(p => { p.drawRectangle({ x: m.x + 3, y: m.y - margin + 0.5, width: 20, height: 13 }) }, 3), 'Geheimag')
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(text).not.toContain('Geheim')
    // The bar covers the strip beside the shape too: no piece of the shape sticks out alone.
    expect(dark(image, { x: m.x + 30, top: 200 - m.y + 0.3, width: 5, height: margin - 0.8 })).toBeGreaterThan(0.95)
  })
})

/** Lines of text at their own size and place; `white` text shows nothing. */
async function place(items: readonly (readonly [text: string, x: number, y: number, size: number])[], draw: (page: PDFPage) => void = () => {}, white = false) {
  const doc = await PDFDocument.create(), p = doc.addPage([300, 200]), font = await doc.embedFont(StandardFonts.Helvetica)
  draw(p)
  for (const [text, x, y, size] of items) p.drawText(text, { x, y, size, font, ...(white ? { color: rgb(1, 1, 1) } : {}) })
  return doc.save({ useObjectStreams: false })
}

// Independent review 2026-12-22: each of these left something readable that the area had covered.
describe('nothing an area covers survives its being cut short', () => {
  it('an area moved by hand means what lies under it now, not the line it came from', async () => {
    const small = ['Meier', 'Huber', 'Bauer', 'Adler'].map((name, i) => [name, 60, 40 - i * 5, 5] as const)
    const lines = [['Obere Zeile Typografie', 20, 161, 12], ['Hier steht Geheimag gleich', 20, 150.5, 12], ['Untere Zeile Abschluss', 20, 140, 12]] as const
    for (const tall of [false, true]) for (let dy = -100; dy >= -134; dy -= 1.7) {
      const bytes = await place([...lines, ...small]), { marks: [m], result } = await redact(tall ? await tallFont(bytes) : bytes, 'Geheimag', nodeEnv(20), (mark, at) => moveRedaction(mark, -20, dy, at))
      expect(m.margin).toBeUndefined()
      const before = await openView(bytes), after = await openView(new Uint8Array(result.source.bytes)), at = await before.size(0)
      const glyphs = pageGlyphs(await before.text(0), at), left = (await after.text(0)).map(f => f.text).join('|')
      await before.destroy(); await after.destroy()
      const top = at.height - m.y - m.height, bottom = at.height - m.y
      for (const [name] of small) {
        const own = glyphs.filter(g => g.top > 150).filter((_, i) => Math.floor(i / 5) === small.findIndex(([n]) => n === name))
        if (own.every(g => g.left >= m.x && g.right <= m.x + m.width && g.top >= top && g.bottom <= bottom)) expect(left, `${name} ${dy} ${tall}`).not.toContain(name)
      }
    }
  }, 60_000)
  it('an area made taller by hand takes the line it is pulled over, one pulled along its line keeps its margin', () => {
    const { fragments, glyphs } = page(17), [m] = mark(fragments, glyphs, 'GEHEIM')
    expect(resizeRedaction(m, 'se', 0, -20, size)).toMatchObject({ adjusted: true })
    expect(resizeRedaction(m, 'se', 0, -20, size).margin).toBeUndefined()
    expect(resizeRedaction(m, 'ne', 15, 0, size)).toMatchObject({ margin: m.margin })
  })
  for (const [name, by] of [['raised', 7], ['raised', 8], ['lowered', -4], ['lowered', -3]] as const) for (const small of [4, 5]) for (const pitch of [10.5, 11, 12])
    it(`a ${name} figure of ${small} pt at the word, ${by} pt off, lines ${pitch} pt apart`, async () => {
      const at = 20 + helvetica.widthOfTextAtSize('Hier GEHEIM', 12)
      const bytes = await place([['Obere Zeile Typografie', 20, 150 + pitch, 12], ['Hier GEHEIM', 20, 150, 12], ['77', at, 150 + by, small], ['Untere Zeile Abschluss', 20, 150 - pitch, 12]])
      const { text, marks } = await redact(bytes, 'GEHEIM'), view = await openView(bytes), glyphs = pageGlyphs(await view.text(0), await view.size(0))
      await view.destroy()
      const word = glyphs.find(g => g.char === 'G')!.word, figures = glyphs.filter(g => g.char === '7')
      expect(text).not.toContain('GEHEIM')
      // So far below that it reads as a line of its own, it is a neighbour: the area must then not claim to cover it.
      const own = figures.every(g => g.word === word)
      expect(own).toBe(by !== -4 || small !== 4)
      if (own) expect(text).not.toContain('7')
      else for (const g of figures) expect(marks.map(m => glyphCover(markArea(m, 200), g))).toEqual(['none'])
    })
  for (const tall of [false, true]) for (const pitch of [10.5, 11, 12, 14]) it(`tips of a word drawn as outlines under text that does not show (${tall ? 'tall' : 'plain'} font, lines ${pitch} pt apart)`, async () => {
    const x = 20 + helvetica.widthOfTextAtSize('Hier steht ', 12)
    const stems = (p: PDFPage) => { for (let i = 0; i < 8; i++) p.drawRectangle({ x: x + 2 + i * 5, y: 147.5, width: 1.5, height: 11.1 }) }
    const bytes = await place(LINES.map((line, i) => [line, 20, 150 + pitch - i * pitch, 12] as const), stems, true)
    const { image, marks: [m], result } = await redact(tall ? await tallFont(bytes) : bytes, 'Geheimag')
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    // Above and below the area as the person sees it, between the stems: dark there means the bar covers the strip too.
    for (const y of [147.8, 158.2]) expect(dark(image, { x: x + 4, top: 200 - y - 0.4, width: 30, height: 0.8 }), `${y} ${JSON.stringify(m)}`).toBeGreaterThan(0.95)
  })
  // Second round of the review: letters a colour is clipped to, and script joined into one line wider than the area.
  const zigzag = (from: number, to: number) => { let path = `${from} 147.6 m`; for (let x = from, up = true; x < to; x += 3, up = !up) path += ` ${Math.min(x + 3, to)} ${up ? 158.6 : 147.6} l`; return path }
  const from = 20 + helvetica.widthOfTextAtSize('Hier steht ', 12)
  const wedges = Array.from({ length: 9 }, (_, i) => `${from + i * 5.5} 147.6 m ${from + i * 5.5 + 4} 147.6 l ${from + i * 5.5 + 2} 158.6 l h`).join(' ')
  for (const [name, content] of [
    ['letters as a clip', `q ${wedges} W n 0 0 300 200 re f Q`],
    ['script as wide as the area', `q 1 w ${zigzag(from - 1, from + 54)} S Q`],
    ['script on into the next word', `q 1 w ${zigzag(from, from + 85)} S Q`],
  ] as const) for (const tall of [false, true]) for (const pitch of [11, 13, 14]) it(`${name} under text that does not show (${tall ? 'tall' : 'plain'} font, lines ${pitch} pt apart)`, async () => {
    const base = await place(LINES.map((line, i) => [line, 20, 150 + pitch - i * pitch, 12] as const), () => {}, true), doc = await PDFDocument.load(base), p = doc.getPage(0)
    const drawn = doc.context.register(doc.context.stream(content)), old = p.node.get(PDFName.of('Contents'))!
    p.node.set(PDFName.of('Contents'), doc.context.obj([drawn, ...(doc.context.lookup(old) instanceof PDFArray ? (doc.context.lookup(old) as PDFArray).asArray() : [old])]))
    const bytes = await doc.save({ useObjectStreams: false }), { image, marks: [m], result } = await redact(tall ? await tallFont(bytes) : bytes, 'Geheimag')
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    const margin = m.margin ?? { above: 0, below: 0 }, edge = { top: 200 - m.y - m.height - margin.above, bottom: 200 - m.y + margin.below }
    // Every row the shape reached is either the bar from end to end or empty between its ends.
    for (let y = 40.5; y < 54; y += 0.72) {
      const share = dark(image, { x: from + 3, top: y, width: 40, height: 0.72 })
      if (y > edge.top + 0.8 && y < edge.bottom - 1.5) expect(share, `${y}`).toBeGreaterThan(0.95)
    }
  })
  it('table lines, backgrounds and specks inside the area are no letters: the lines around stay', async () => {
    const table = (p: PDFPage) => { p.drawRectangle({ x: 10, y: 100, width: 280, height: 80, color: rgb(0.9, 0.9, 1) }); p.drawRectangle({ x: 82, y: 60, width: 0.5, height: 120 }); p.drawRectangle({ x: 10, y: 146.5, width: 280, height: 0.5 }); for (let x = 60; x < 160; x += 0.7) p.drawRectangle({ x, y: 152, width: 0.5, height: 0.4 }) }
    const { text } = await redact(await tallFont(await place(LINES.map((line, i) => [line, 20, 163 - i * 13, 12] as const), table)), 'Geheimag')
    for (const word of ['Obere', 'Typografie', 'gleich', 'Untere', 'Abschluss']) expect(text).toContain(word)
  })
  it('a line the remover lets go by mistake is found by what pdf.js reads, and goes too', async () => {
    let runs = 0
    const real = nodeEnv(200), env = { ...real, compose: async (snapshot: Parameters<typeof real.compose>[0]) => {
      const done = await real.compose(snapshot)
      // As if the remover had cut the area down to nothing and left the word standing.
      return runs++ ? done : { ...done, removed: done.composite, areas: done.areas.map(area => ({ ...area, y: 1, height: 2 })) }
    } }
    const { result, text } = await redact(await sheet(() => {}), 'Geheimag', env)
    expect(runs).toBe(2)
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(text).not.toContain('Geheim')
  })
  it('only the page a finding names is done again without shortening', async () => {
    const first = await PDFDocument.load(await tallFont(await sheet(() => {}, 0, 14)))
    first.addPage((await first.copyPages(first, [0]))[0])
    const bytes = await first.save({ useObjectStreams: false }), pages = await inspectPages(bytes, 'x'), view = await openView(bytes)
    const read = await Promise.all([0, 1].map(async i => ({ fragments: await view.text(i), at: await view.size(i) })))
    await view.destroy()
    const marks = redactionMarks([], searchDocument(read.map(({ fragments }, pageIndex) => ({ pageIndex, fragments })), 'Geheimag').map(hit => ({ pageId: pages[hit.pageIndex].id, size: read[hit.pageIndex].at, polygons: hit.polygons, glyphs: pageGlyphs(read[hit.pageIndex].fragments, read[hit.pageIndex].at) })), 'black')
    let runs = 0
    const real = nodeEnv(50), result = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: marks } as unknown as EditorState, { ...real, finish: async input => {
      const done = await real.finish(input)
      if (runs++ || done.kind !== 'done') return done
      return { ...done, findings: [{ kind: 'glyph', pageIndex: 0 }, { kind: 'canary', object: 'Datei', canary: 0 }] as unknown as typeof done.findings }
    } })
    expect(runs).toBe(2)
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise', 'precise'])
    expect(result.marks.map(mark => !!mark.adjusted)).toEqual([true, false])
  })
})

describe('areas from text shortened to their line', () => {
  const area: RemovalArea = { pageIndex: 0, x: 10, y: 96, width: 50, height: 16, fill: 'black', fromText: true }
  /** One line of 12 pt text with its baseline at `y`. */
  const line = (y: number, along: [number, number] = [1, 0]): TouchedGlyph => {
    const box = (low: number, high: number) => [[10, y + low * 12], [60, y + low * 12], [60, y + high * 12], [10, y + high * 12]] as const
    return { area: 0, box: box(-0.325, 1.04), core: box(CORE.from, CORE.to), along }
  }
  it('ends before the stated boxes of the lines above and below and keeps the rest as margin', () => {
    const [fitted] = fitAreas([area], [line(100), line(114), line(86)], IDENTITY)
    expect(fitted.y).toBeCloseTo(86 + 1.04 * 12 + 0.05)
    expect(fitted.y + fitted.height).toBeCloseTo(114 - 0.325 * 12 - 0.05)
    expect(fitted.y - fitted.margin!.below).toBeCloseTo(96)
    expect(fitted.y + fitted.height + fitted.margin!.above).toBeCloseTo(112)
  })
  it('stays as it is when a drawn area, slanted text or its own line would lose by it', () => {
    expect(fitAreas([{ ...area, fromText: undefined }], [line(100), line(114)], IDENTITY)[0].height).toBe(16)
    expect(fitAreas([area], [line(100), line(114, [1, 1])], IDENTITY)[0]).toBe(area)
    expect(fitAreas([area], [line(114), line(86)], IDENTITY)[0]).toBe(area)
    // A line so near that ending before it would leave the area's own glyphs untouched.
    expect(fitAreas([area], [line(100), line(108.2)], IDENTITY)[0]).toBe(area)
  })
  it('leaves none of its own glyphs untouched, wherever the lines stand', () => {
    fc.assert(fc.property(fc.array(fc.double({ min: 80, max: 125, noNaN: true }), { minLength: 1, maxLength: 6 }), ys => {
      const glyphs = ys.map(y => line(y)).filter(({ box }) => box[0][1] < 112 && box[2][1] > 96), [fitted] = fitAreas([area], glyphs, IDENTITY)
      for (const { core } of glyphs) {
        const middle = (core[0][1] + core[2][1]) / 2
        if (middle > 96 && middle < 112) expect(fitted.y < middle && fitted.y + fitted.height > middle).toBe(true)
      }
      expect(fitted.y).toBeGreaterThanOrEqual(96)
      expect(fitted.y + fitted.height).toBeLessThanOrEqual(112 + 1e-9)
    }))
  })
})
