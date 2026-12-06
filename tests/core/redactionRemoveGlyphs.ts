// Test helpers for T26.2: glyph origins of a page, read with the verifier's font metrics
// (not the remover's), and pdf.js text. Used to prove that kept glyphs stay in place.
import { resolve } from 'node:path'
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { contentTokens, type ContentToken } from '../../src/core/sourceText/contentTokens'
import { FontRegistry, numbers } from '../../src/core/redaction/fonts'
import { decodeStream, latin1 } from '../../src/core/redaction/streams'

type M = [number, number, number, number, number, number]
const mul = (m: M, n: M): M => [m[0] * n[0] + m[1] * n[2], m[0] * n[1] + m[1] * n[3], m[2] * n[0] + m[3] * n[2], m[2] * n[1] + m[3] * n[3], m[4] * n[0] + m[5] * n[2] + n[4], m[4] * n[1] + m[5] * n[3] + n[5]]
export interface Glyph { font: string; code: number; x: number; y: number }

function streamOf(value: unknown, doc: PDFDocument): Uint8Array {
  const parts = value instanceof PDFArray ? value.asArray().map(v => doc.context.lookup(v)) : [value]
  return Uint8Array.from(parts.flatMap(p => [...decodeStream(p as PDFRawStream).bytes, 10]))
}

/** Every glyph origin (user space, rise included) of a page, forms included, in content order. */
export async function glyphsOf(bytes: Uint8Array, pageIndex: number): Promise<Glyph[]> {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false }), page = doc.getPage(pageIndex), fonts = new FontRegistry(), out: Glyph[] = []
  const walk = (data: Uint8Array, resources: PDFDict | undefined, start: M, depth: number) => {
    let ctm = start, tm: M = [1, 0, 0, 1, 0, 0], tlm = tm, font = undefined as ReturnType<FontRegistry['get']> | undefined, size = 0, Tc = 0, Tw = 0, Th = 1, TL = 0, Ts = 0
    const stack: { ctm: M; font: typeof font; size: number; Tc: number; Tw: number; Th: number; TL: number; Ts: number }[] = []
    const ops: ContentToken[] = []
    const res = (cat: string, key: string) => { const d = resources?.lookup(PDFName.of(cat)); return d instanceof PDFDict ? d.lookup(PDFName.of(key)) : undefined }
    const show = (b: Uint8Array) => {
      for (const { code, length } of font!.split(b)) {
        const o = mul([1, 0, 0, 1, 0, Ts], mul(tm, ctm))
        out.push({ font: font!.label, code, x: o[4], y: o[5] })
        tm = mul([1, 0, 0, 1, (font!.width(code) * size + Tc + (length === 1 && code === 32 ? Tw : 0)) * Th, 0], tm)
      }
    }
    for (const t of contentTokens(latin1(data), 0, { length: 64 << 20, tokens: 1 << 24 })) {
      if (t.kind !== 'operator') { ops.push(t); continue }
      const n = ops.map(o => Number(o.raw)), last = ops[ops.length - 1]
      switch (t.raw) {
        case 'q': stack.push({ ctm, font, size, Tc, Tw, Th, TL, Ts }); break
        case 'Q': ({ ctm, font, size, Tc, Tw, Th, TL, Ts } = stack.pop()!); break
        case 'cm': ctm = mul(n.slice(-6) as M, ctm); break
        case 'BT': tm = tlm = [1, 0, 0, 1, 0, 0]; break
        case 'Tf': font = fonts.get(res('Font', ops[0].raw.slice(1)) as PDFDict); size = n[1]; break
        case 'Tc': Tc = n[0]; break
        case 'Tw': Tw = n[0]; break
        case 'Tz': Th = n[0] / 100; break
        case 'TL': TL = n[0]; break
        case 'Ts': Ts = n[0]; break
        case 'Td': case 'TD': if (t.raw === 'TD') TL = -n[1]; tm = tlm = mul([1, 0, 0, 1, n[0], n[1]], tlm); break
        case 'Tm': tm = tlm = n.slice(-6) as M; break
        case 'T*': tm = tlm = mul([1, 0, 0, 1, 0, -TL], tlm); break
        case 'Tj': show(last.bytes!); break
        case "'": tm = tlm = mul([1, 0, 0, 1, 0, -TL], tlm); show(last.bytes!); break
        case '"': Tw = n[0]; Tc = n[1]; tm = tlm = mul([1, 0, 0, 1, 0, -TL], tlm); show(last.bytes!); break
        case 'TJ': for (const item of last.items!) { if (item.kind === 'string') show(item.bytes!); else tm = mul([1, 0, 0, 1, -Number(item.raw) / 1000 * size * Th, 0], tm) } break
        case 'Do': {
          const x = res('XObject', ops[0].raw.slice(1))
          if (x instanceof PDFRawStream && x.dict.lookup(PDFName.of('Subtype'))?.toString() === '/Form' && depth < 8) {
            const own = x.dict.lookup(PDFName.of('Resources'))
            walk(decodeStream(x).bytes, own instanceof PDFDict ? own : resources, mul((numbers(x.dict, 'Matrix') ?? [1, 0, 0, 1, 0, 0]) as M, ctm), depth + 1)
          }
          break
        }
      }
      ops.length = 0
    }
  }
  walk(streamOf(page.node.lookup(PDFName.of('Contents')), doc), page.node.Resources(), [1, 0, 0, 1, 0, 0], 0)
  return out
}

/**
 * Kept glyphs must be the original glyphs minus the removed ones, in order and on
 * their place (0.01 pt). Returns the original glyphs that are gone; throws on any shift.
 */
export function compareKept(before: readonly Glyph[], after: readonly Glyph[], tolerance = 0.01): Glyph[] {
  const removed: Glyph[] = []
  let i = 0
  for (const kept of after) {
    while (i < before.length && !(before[i].code === kept.code && before[i].font === kept.font && Math.abs(before[i].x - kept.x) <= tolerance && Math.abs(before[i].y - kept.y) <= tolerance)) removed.push(before[i++])
    if (i === before.length) throw new Error(`Glyph ${kept.code} (${kept.font}) bei ${kept.x.toFixed(3)}, ${kept.y.toFixed(3)} steht nicht an einer Originalstelle.`)
    i++
  }
  removed.push(...before.slice(i))
  return removed
}

/** pdf.js text items of a page: text and origin. */
export async function pdfjsText(bytes: Uint8Array, pageIndex: number) {
  const task = getDocument({ data: bytes.slice(), standardFontDataUrl: resolve('node_modules/pdfjs-dist/standard_fonts') + '/', verbosity: 0 })
  try {
    const d = await task.promise
    const items = (await (await d.getPage(pageIndex + 1)).getTextContent()).items as { str: string; transform: number[] }[]
    return items.filter(i => 'str' in i).map(i => ({ str: i.str, x: i.transform[4], y: i.transform[5] }))
  } finally { await task.destroy() }
}
