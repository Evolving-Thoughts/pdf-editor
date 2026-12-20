/** Text state while a page's content is read, and the measured text-show operations (runs) it yields. */
import type { PDFRef } from 'pdf-lib'
import { msg, type Msg } from '../../i18n'
import type { ContentToken } from './contentTokens'
import { fail } from './refusal'
import { box, identity, mul } from './sourceGeometry'
import type { Matrix, Rect } from './sourceGeometry'
import type { SourceFont, SourceRun } from './sourceTypes'
import { union } from './space'

export interface State {
  ctm: Matrix
  tm: Matrix
  lm: Matrix
  font?: SourceFont
  fontRaw?: string
  fill: string
  size: number
  tc: number
  tw: number
  hz: number
  leading: number
  rise: number
  render: number
  clip?: Rect
  lineWidth: number
  miter: number
  /** Graphics state that makes text drawn under it measurement-only. */
  locked?: Msg
  fillSpace?: string
  pattern?: boolean
  /** Horizontal text-space offset of Tm from Tlm (shows and TJ moves). */
  dx: number
  /** Applied ExtGState names: block members must share them. */
  gs: string
}
export interface Run {
  view: SourceRun
  bounds: Rect
  clip?: Rect
  font: SourceFont
  state: State
  stream: { ref: PDFRef; text: string; index: number }
  token: ContentToken
  end: number
  advance: number
  adjustments: number[]
  codes: number[]
  fontRaw: string
  fill: string
  bt: number
  mc: number
  tagged: boolean
  paint: number
  /** Why this text is only a protected obstacle (never editable). */
  locked?: Msg
  /** Text of an enclosing ActualText span (ligatures, no-break spaces). */
  actual?: string
  span?: number
  mcid?: number
  /** Show operator: ' and " carry line/spacing semantics of their own. */
  op: string
  quote?: { aw: number; ac: number }
  /** Horizontal page scale of the text space (see textScale), undefined when rotated, mirrored or squeezed too much. */
  scale?: number
}
export const copy = (s: State): State => ({
  ...s,
  ctm: [...s.ctm],
  tm: [...s.tm],
  lm: [...s.lm],
})
export function name(token?: ContentToken) {
  if (token?.kind !== 'name') fail(msg('sourceText.pdf.resourceName'))
  return token.raw
    .slice(1)
    .replace(/#([\da-f]{2})/gi, (_, hex) =>
      String.fromCharCode(parseInt(hex, 16)),
    )
}
/** PDF text string: UTF-16BE with BOM, otherwise PDFDocEncoding (Latin-1 subset). */
export function textString(bytes: Uint8Array) {
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    if (bytes.length % 2) return undefined
    let text = ''
    for (let i = 2; i < bytes.length; i += 2) text += String.fromCharCode((bytes[i] << 8) | bytes[i + 1])
    return text
  }
  // Chunked: spreading a long string into fromCharCode exceeds the argument limit.
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return text
}
export function numeric(token?: ContentToken) {
  const v = Number(token?.raw)
  if (token?.kind !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e7)
    fail(msg('sourceText.pdf.numberRange'))
  return v
}
export function initial(): State {
  return {
    ctm: identity(),
    tm: identity(),
    lm: identity(),
    fill: '0 g',
    size: 0,
    tc: 0,
    tw: 0,
    hz: 1,
    leading: 0,
    rise: 0,
    render: 0,
    lineWidth: 1,
    miter: 10,
    dx: 0,
    gs: '',
  }
}
export function glyphs(
  font: SourceFont,
  codes: number[],
  adjustments: number[],
  state: State,
  override?: string,
) {
  let advance = 0,
    bounds: Rect | undefined,
    text = ''
  const matrix = mul(state.ctm, state.tm)
  for (let i = 0; i < codes.length; i++) {
    advance -= (((adjustments[i] ?? 0) * state.size) / 1000) * state.hz
    const code = codes[i],
      // Undecodable codes keep their measured geometry but make the run locked.
      char = override !== undefined ? (i ? '' : override) : (font.decode.get(code) ?? '\ufffd')
    text += char
    const enc = font.codec.encode(char),
      width = font.advances?.get(code) ?? (enc.ok ? enc.value.advance : font.defaultWidth ?? NaN)
    if (!Number.isFinite(width))
      fail(msg('sourceText.pdf.widthUnproved'))
    const b = font.boxes?.get(code) ?? font.bbox
    if (char.trim() || override !== undefined) {
      const r = box(
        matrix,
        advance + ((b[0] * state.size) / 1000) * state.hz,
        (b[1] * state.size) / 1000 + state.rise,
        (((b[2] - b[0]) * state.size) / 1000) * state.hz,
        ((b[3] - b[1]) * state.size) / 1000,
      )
      bounds = bounds ? union(bounds, r) : r
    }
    advance +=
      ((width * state.size) / 1000 +
        state.tc +
        (font.codeBytes === 1 && code === 32 ? state.tw : 0)) *
      state.hz
  }
  const width = advance
  advance -= (((adjustments[codes.length] ?? 0) * state.size) / 1000) * state.hz
  return {
    text,
    width,
    advance,
    bounds: bounds ?? box(matrix, 0, state.rise, 0, 0),
  }
}
