/**
 * The images a kept page shows in full: they tell nothing of a deleted page that drew them too, so they may stay in the file.
 * Everything that could hide a part of one counts against it: what is not on the short list here is taken to cover the page.
 */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRawStream, type PDFObject, type PDFPage } from 'pdf-lib'
import { contentTokens, type ContentToken } from '../sourceText/contentTokens'
import { nameOf } from '../sourceText/bytes'
import { contentOf } from './removeContent'
import { RemovalFonts, type RemovalFont } from './removeFonts'
import { boundsOf, compose, grow, IDENTITY, map, quad, stretch, translate, type Box, type Matrix, type Point } from './removeGeometry'
import { unitSquare } from './removeImages'
import { CONTENT_LIMIT } from './removeStreams'

const name = (key: string) => PDFName.of(key)
/** An image with any other entry (a layer, a mask, a stencil painted in the current colour) may show less than it holds. */
const PLAIN_ENTRIES = new Set(['Type', 'Subtype', 'Width', 'Height', 'ColorSpace', 'BitsPerComponent', 'Decode', 'Filter', 'DecodeParms', 'DL', 'Length', 'Interpolate', 'Name', 'Intent', 'Metadata', 'ID', 'StructParent'])
/** Finer than any print: an image squeezed to a hairline or a dot is not shown. */
const MOST_PIXELS_PER_POINT = 1200 / 72
/** Far less than a pixel of any image that counts: numbers are written rounded. */
const EDGE = 0.01
/** Whether an entry of a graphics state leaves an image painted after it whole. */
const harmless = (key: string, value: PDFObject | undefined) => ['Type', 'LW', 'LC', 'LJ', 'ML', 'D', 'RI', 'SA', 'SM', 'FL', 'AIS', 'TK', 'Font', 'CA'].includes(key)
  || key === 'OPM' || ['OP', 'op'].includes(key) && value?.toString() === 'false' || key === 'ca' && value?.toString() === '1' || key === 'BM' && ['Normal', 'Compatible'].includes(nameOf(value) ?? '') || key === 'SMask' && nameOf(value) === 'None'
const PAINTS = new Set(['f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'S', 's'])
const PATHS = new Set(['m', 'l', 'c', 'v', 'y', 're'])
const numbersOf = (value: PDFObject | undefined): number[] => value instanceof PDFArray ? value.asArray().map((_, n) => Number(value.lookup(n)?.toString())) : []
const meet = (a: Box, b: Box) => !(a.x1 < b.x0 || a.x0 > b.x1 || a.y1 < b.y0 || a.y0 > b.y1)
const decodeName = (token: ContentToken | undefined) => token?.kind === 'name' ? token.raw.slice(1).replace(/#([\da-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))) : undefined

interface State { ctm: Matrix; plain: boolean; clip: Box; Tr: number; pen: number; miter: number; font?: RemovalFont; size: number; Tc: number; Tw: number; Th: number; TL: number; Ts: number }

/** Each side of the image is at least as long as its pixels need to be seen. */
function largeEnough(image: PDFRawStream, [a, b, c, d]: Matrix): boolean {
  const size = (key: string) => { const value = image.dict.lookup(name(key)); return value instanceof PDFNumber ? value.asNumber() : NaN }
  const wide = Math.hypot(a, b), high = Math.hypot(c, d), area = Math.abs(a * d - b * c)
  // For a slanted image the distance between its sides counts, not their length.
  return size('Width') / (area / high) <= MOST_PIXELS_PER_POINT && size('Height') / (area / wide) <= MOST_PIXELS_PER_POINT
}

/** Whether an annotation that may paint lies on the box; only links and closed notes paint nothing over it. */
function annotated(page: PDFPage, box: Box): boolean {
  const annots = page.node.lookup(name('Annots'))
  if (annots === undefined) return false
  if (!(annots instanceof PDFArray)) return true
  return annots.asArray().some(ref => {
    const annot = page.doc.context.lookup(ref)
    if (!(annot instanceof PDFDict)) return false
    if (!annot.has(name('AP')) && ['Link', 'Popup'].includes(nameOf(annot.lookup(name('Subtype'))) ?? '')) return false
    const r = numbersOf(annot.lookup(name('Rect')))
    return r.length !== 4 || !r.every(Number.isFinite) || meet(boundsOf([[r[0], r[1]], [r[2], r[3]]]), box)
  })
}

/** The images `page` draws itself, whole inside `frame`, with nothing painted over them later. */
export function imagesInFull(page: PDFPage, frame: Box): Set<PDFRawStream> {
  try { return new Set(shownImages(page, frame).filter(({ box }) => !annotated(page, box)).map(({ image }) => image)) } catch { return new Set() }
}

function shownImages(page: PDFPage, frame: Box): { image: PDFRawStream; box: Box }[] {
  const context = page.doc.context, resources = page.node.Resources(), fonts = new RemovalFonts(), stack: State[] = []
  let shown: { image: PDFRawStream; box: Box }[] = [], gs: State = { ctm: IDENTITY, plain: true, clip: frame, Tr: 0, pen: 1, miter: 10, size: 0, Tc: 0, Tw: 0, Th: 1, TL: 0, Ts: 0 }
  let operands: ContentToken[] = [], path: Point[] = [], parts = '', clips = false, layers = 0, tm = IDENTITY, tlm = IDENTITY
  const resource = (kind: string, key: string | undefined) => key === undefined ? undefined : resources?.lookupMaybe(name(kind), PDFDict)?.lookup(name(key))
  /** Something is painted here; undefined: anywhere. */
  const cover = (points: readonly Point[] | undefined, by = 0) => {
    const box = points?.length ? grow(boundsOf(points), by) : undefined
    shown = box && Object.values(box).every(Number.isFinite) ? shown.filter(({ box: own }) => !meet(own, box)) : []
  }
  const need = (count: number) => { const values = operands.slice(-count).map(t => t.kind === 'number' ? Number(t.raw) : NaN); if (values.length !== count || !values.every(Number.isFinite)) throw new Error('operands'); return values }
  const fontOf = (dict: PDFObject | undefined) => { try { const font = dict instanceof PDFDict ? fonts.get(dict) : undefined; return font?.type3 ? undefined : font } catch { return undefined } }
  const show = (items: readonly ContentToken[]) => {
    const { font, size } = gs
    // Letters with an outline reach as far as its width; as a clip they hide what follows.
    if (!font || gs.Tr !== 0 && gs.Tr !== 3) { cover(undefined); return }
    for (const item of items) {
      if (item.kind === 'number') { const by = -Number(item.raw) / 1000 * size; tm = compose(font.down ? translate(0, by) : translate(by * gs.Th, 0), tm); continue }
      if (item.kind !== 'string' || !item.bytes) { cover(undefined); return }
      for (const { code, length } of font.split(item.bytes)) {
        const down = font.down?.(code), advance = down ? down.advance : font.advance(code), m = compose(tm, gs.ctm)
        if (advance === undefined) { cover(undefined); return }
        const cell = down?.cell ?? { x0: 0, x1: font.boxWidth(code), y0: font.descent, y1: font.ascent }
        // Glyphs may reach out of the box the font states, and be wider than it says.
        if (gs.Tr !== 3) cover(quad(m, { x0: cell.x0 * size * gs.Th, x1: cell.x1 * size * gs.Th, y0: cell.y0 * size + gs.Ts, y1: cell.y1 * size + gs.Ts }), Math.abs(size) * stretch(m))
        const moved = (advance * size + gs.Tc + (length === 1 && code === 32 ? gs.Tw : 0)) * (down ? 1 : gs.Th)
        tm = compose(down ? translate(0, moved) : translate(moved, 0), tm)
      }
    }
  }
  const line = (x: number, y: number) => { tm = tlm = compose(translate(x, y), tlm) }
  for (const token of contentTokens(contentOf(page.node.lookup(name('Contents')), context), 0, { length: CONTENT_LIMIT, tokens: 4_000_000 })) {
    if (token.kind !== 'operator' || ['true', 'false', 'null'].includes(token.raw)) { operands.push(token); continue }
    const op = token.raw
    // The clip takes effect with the operator that ends the path, whatever was added after `W`.
    if (clips && (op === 'n' || PAINTS.has(op))) {
      const inside = boundsOf(path), [a, b, c, d] = gs.ctm.map(Math.abs)
      // A frame along the page, as most programs set one: what lies inside it is shown whole.
      if (parts !== 're ' || b + c > 1e-9 && a + d > 1e-9) gs.plain = false
      else gs.clip = { x0: Math.max(gs.clip.x0, inside.x0), y0: Math.max(gs.clip.y0, inside.y0), x1: Math.min(gs.clip.x1, inside.x1), y1: Math.min(gs.clip.y1, inside.y1) }
    }
    if (PATHS.has(op)) {
      parts += `${op} `
      const values = need(op === 'c' ? 6 : op === 'm' || op === 'l' ? 2 : 4)
      if (op === 're') path.push(...quad(gs.ctm, { x0: values[0], y0: values[1], x1: values[0] + values[2], y1: values[1] + values[3] }))
      else for (let n = 0; n < values.length; n += 2) path.push(map(gs.ctm, values[n], values[n + 1]))
    } else if (PAINTS.has(op)) {
      if (path.length) cover(path, /[fF]/.test(op) ? 0 : gs.pen * Math.max(gs.miter, 2) * stretch(gs.ctm))
      path = []; parts = ''; clips = false
    } else switch (op) {
      case 'q': stack.push(gs); gs = { ...gs }; break
      case 'Q': { const last = stack.pop(); if (!last) throw new Error('Q'); gs = last; break }
      case 'cm': gs.ctm = compose(need(6) as unknown as Matrix, gs.ctm); break
      case 'W': case 'W*': clips = true; break
      case 'n': path = []; parts = ''; clips = false; break
      case 'w': gs.pen = Math.abs(need(1)[0]); break
      case 'M': gs.miter = Math.abs(need(1)[0]); break
      case 'gs': {
        const state = resource('ExtGState', decodeName(operands[0]))
        if (!(state instanceof PDFDict)) throw new Error('gs')
        if (!state.entries().every(([key]) => harmless(key.decodeText(), state.lookup(key)))) gs.plain = false
        for (const [key, field] of [['LW', 'pen'], ['ML', 'miter']] as const) { const value = state.lookup(name(key)); if (value) gs[field] = value instanceof PDFNumber ? Math.abs(value.asNumber()) : NaN }
        if (state.has(name('Font'))) gs.font = undefined
        break
      }
      // Other marks name a paragraph or an artifact; only this one can be switched off.
      case 'BDC': if (operands.length !== 2 || decodeName(operands[0]) === 'OC') layers++; break
      case 'BT': tm = tlm = IDENTITY; break
      case 'Tr': gs.Tr = need(1)[0]; if (gs.Tr >= 4) gs.plain = false; break
      case 'Tf': gs.size = need(1)[0]; gs.font = fontOf(resource('Font', decodeName(operands[0]))); break
      case 'Tc': gs.Tc = need(1)[0]; break
      case 'Tw': gs.Tw = need(1)[0]; break
      case 'Tz': gs.Th = need(1)[0] / 100; break
      case 'TL': gs.TL = need(1)[0]; break
      case 'Ts': gs.Ts = need(1)[0]; break
      case 'Td': case 'TD': { const [x, y] = need(2); if (op === 'TD') gs.TL = -y; line(x, y); break }
      case 'Tm': tm = tlm = need(6) as unknown as Matrix; break
      case 'T*': line(0, -gs.TL); break
      case '"': { const [aw, ac] = operands.map(t => Number(t.raw)); gs.Tw = aw; gs.Tc = ac; line(0, -gs.TL); show(operands.slice(-1)); break }
      case "'": line(0, -gs.TL); show(operands.slice(-1)); break
      case 'Tj': show(operands.slice(-1)); break
      case 'TJ': show(operands[operands.length - 1]?.items ?? operands); break
      case 'sh': case 'BI': case 'ID': case 'EI': cover(undefined); break
      case 'Do': {
        // Viewers disagree on which of several names counts.
        const object = operands.length === 1 ? resource('XObject', decodeName(operands[0])) : undefined
        if (!(object instanceof PDFRawStream)) throw new Error('Do')
        const kind = nameOf(object.dict.lookup(name('Subtype')))
        if (kind === 'Image') {
          const square = unitSquare(gs.ctm), box = boundsOf(square)
          cover(square)
          if (gs.plain && !layers && largeEnough(object, gs.ctm) && box.x0 >= gs.clip.x0 - EDGE && box.x1 <= gs.clip.x1 + EDGE && box.y0 >= gs.clip.y0 - EDGE && box.y1 <= gs.clip.y1 + EDGE && object.dict.keys().every(key => PLAIN_ENTRIES.has(key.decodeText()))) shown.push({ image: object, box })
        } else {
          // A form paints inside its box.
          const [x0, y0, x1, y1] = numbersOf(object.dict.lookup(name('BBox'))), matrix = object.dict.has(name('Matrix')) ? numbersOf(object.dict.lookup(name('Matrix'))) : IDENTITY
          cover(kind === 'Form' && matrix.length === 6 ? quad(compose(matrix as unknown as Matrix, gs.ctm), { x0, y0, x1, y1 }) : undefined)
        }
        break
      }
    }
    operands = []
  }
  return shown
}
