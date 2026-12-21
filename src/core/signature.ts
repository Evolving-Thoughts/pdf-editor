// A signature drawn on the signature pad or typed as a name, independent of any page: its lines
// normalized to their own box. Placed, it becomes one shape that moves, scales and exports as vectors.
// Framework-free (ADR-004).
import { createId, type OutlineCommand, type ShapeOverlay, type SignatureInk, type StrokePoint } from './model'
import type { Bounds } from './images/geometry'
import { MessageError, msg } from '../i18n'

export const SIGNATURE_INKS = [
  { color: '#1f3c8a', label: msg('objects.signature.darkBlue') },
  { color: '#111111', label: msg('objects.signature.black') },
] as const

export interface Signature {
  ink: SignatureInk
  color: string
  /** Width / height of its box. */
  aspect: number
  /** Line width as a share of the box width (drawn strokes); 0 for a filled outline. */
  lineWidth: number
}

/** Something the signature cannot be made from, said in a sentence for the person signing. */
export class SignatureProblem extends MessageError {}

const MAX_NAME_LENGTH = 60
export const MAX_SIGNATURE_POINTS = 3000
export const MAX_SIGNATURE_BYTES = 256 * 1024
/** Starting size on the page: about a signature line. */
const START = { width: 170, height: 56 }

const round = (value: number) => Math.round(value * 10_000) / 10_000
const distance = (a: StrokePoint, b: StrokePoint) => Math.hypot(a.x - b.x, a.y - b.y)

/** Drops points closer than `step` to the last one kept; the ends of each stroke stay. */
function thinned(strokes: StrokePoint[][], step: number): StrokePoint[][] {
  return strokes.map(stroke => {
    const kept = [stroke[0]]
    for (let index = 1; index < stroke.length; index += 1) {
      const point = stroke[index], last = index === stroke.length - 1
      if (distance(point, kept[kept.length - 1]) >= step || (last && distance(point, kept[kept.length - 1]) > 0)) kept.push(point)
    }
    return kept
  })
}

/** Strokes from the pad (its own units, y downwards) as a signature, or null when nothing was drawn. */
export function drawnSignature(strokes: StrokePoint[][], lineWidth: number, color: string): Signature | null {
  let lines = strokes.filter(stroke => stroke.length > 0 && stroke.every(point => Number.isFinite(point.x) && Number.isFinite(point.y)))
  if (!lines.length || !(lineWidth > 0)) return null
  for (let step = 0.5; lines.reduce((sum, stroke) => sum + stroke.length, 0) > MAX_SIGNATURE_POINTS; step *= 1.5) lines = thinned(lines, step)
  const points = lines.flat()
  const left = Math.min(...points.map(point => point.x)), top = Math.min(...points.map(point => point.y))
  const width = Math.max(...points.map(point => point.x)) - left + lineWidth
  const height = Math.max(...points.map(point => point.y)) - top + lineWidth
  const half = lineWidth / 2
  return {
    ink: { kind: 'strokes', strokes: lines.map(stroke => stroke.map(point => ({ x: round((point.x - left + half) / width), y: round(1 - (point.y - top + half) / height) }))) },
    color,
    aspect: width / height,
    lineWidth: lineWidth / width,
  }
}

/** What the typed signature needs from a font program (fontkit fits). */
export interface GlyphFont {
  glyphForCodePoint(codePoint: number): { id: number }
  layout(text: string): {
    glyphs: { path: { commands: { command: string; args: number[] }[] } }[]
    positions: { xAdvance: number; xOffset: number; yOffset: number }[]
  }
}

const hasGlyph = (font: GlyphFont, char: string) => font.glyphForCodePoint(char.codePointAt(0)!).id !== 0

/** Characters of the text (spaces aside) that none of the fonts can write. */
export function missingCharacters(fonts: GlyphFont[], text: string): string[] {
  return [...new Set([...text].filter(char => char !== ' ' && !fonts.some(font => hasGlyph(font, char))))]
}

/**
 * Parts of one family as one font: each character comes from the first part that has it, a space
 * from the part of the character before it. Parts share their units per em (one family, split by script).
 */
export function fontParts(fonts: GlyphFont[]): GlyphFont {
  if (fonts.length === 1) return fonts[0]
  const partFor = (char: string) => Math.max(0, fonts.findIndex(font => hasGlyph(font, char)))
  return {
    glyphForCodePoint: codePoint => fonts[partFor(String.fromCodePoint(codePoint))].glyphForCodePoint(codePoint),
    layout(text) {
      const runs: { part: number; text: string }[] = []
      // A letter typed as base and combining mark („A“ + „̈“) is one glyph, not two from different parts.
      for (const char of text.normalize('NFC')) {
        const last = runs.at(-1)
        const part = last && (char === ' ' || partFor(char) === last.part) && hasGlyph(fonts[last.part], char) ? last.part : partFor(char)
        if (last?.part === part) last.text += char
        else runs.push({ part, text: char })
      }
      const laidOut = runs.map(run => fonts[run.part].layout(run.text))
      return { glyphs: laidOut.flatMap(run => run.glyphs), positions: laidOut.flatMap(run => run.positions) }
    },
  }
}

const OPS: Record<string, OutlineCommand['op']> ={ moveTo: 'M', lineTo: 'L', quadraticCurveTo: 'Q', bezierCurveTo: 'C', closePath: 'Z' }

/** A typed name as the filled outline of a handwriting font. Throws a `SignatureProblem` it cannot write. */
export function typedSignature(font: GlyphFont, name: string, color: string): Signature {
  const text = name.normalize('NFC').trim().replace(/\s+/g, ' ')
  if (!text) throw new SignatureProblem(msg('objects.signature.noName'))
  if ([...text].length > MAX_NAME_LENGTH) throw new SignatureProblem(msg('objects.signature.nameTooLong', MAX_NAME_LENGTH))
  const missing = missingCharacters([font], text)
  if (missing.length) throw new SignatureProblem(msg('objects.signature.missingGlyphs', missing.join(' ')))
  const run = font.layout(text)
  const raw: OutlineCommand[] = []
  let pen = 0
  run.glyphs.forEach((glyph, index) => {
    const position = run.positions[index]
    for (const { command, args } of glyph.path.commands) {
      const op = OPS[command]
      if (!op) continue
      const points: StrokePoint[] = []
      for (let at = 0; at + 1 < args.length; at += 2) points.push({ x: pen + position.xOffset + args[at], y: position.yOffset + args[at + 1] })
      raw.push({ op, points })
    }
    pen += position.xAdvance
  })
  const points = raw.flatMap(command => command.points)
  if (!points.length) throw new SignatureProblem(msg('objects.signature.noName'))
  const left = Math.min(...points.map(point => point.x)), bottom = Math.min(...points.map(point => point.y))
  const width = Math.max(...points.map(point => point.x)) - left, height = Math.max(...points.map(point => point.y)) - bottom
  return {
    ink: { kind: 'outline', commands: raw.map(({ op, points }) => ({ op, points: points.map(point => ({ x: round((point.x - left) / width), y: round((point.y - bottom) / height) })) })) },
    color,
    aspect: width / height,
    lineWidth: 0,
  }
}

/** Starting size on a page: fits a signature line and the page, keeping its proportions. */
export function signatureSize(signature: Signature, page: Bounds): { width: number; height: number } {
  const scale = Math.min(START.width / signature.aspect, START.height, page.width / signature.aspect, page.height)
  return { width: scale * signature.aspect, height: scale }
}

/** The signature as one object on a page, centred on the point and pushed fully onto the page. */
export function placeSignature(signature: Signature, pageId: string, point: StrokePoint, page: Bounds, id = createId()): ShapeOverlay {
  const { width, height } = signatureSize(signature, page)
  const outline = signature.ink.kind === 'outline'
  return {
    kind: 'shape', shape: 'signature', id, pageId,
    x: Math.max(0, Math.min(page.width - width, point.x - width / 2)),
    y: Math.max(0, Math.min(page.height - height, point.y - height / 2)),
    width, height, rotation: 0,
    fill: outline ? signature.color : null,
    strokeColor: outline ? null : signature.color,
    strokeWidth: outline ? 0 : signature.lineWidth * width,
    signature: structuredClone(signature.ink),
  }
}

/** Local SVG path of the lines in a box of this size (y downwards), for the page, the pad preview and the export. */
export function signaturePath(ink: SignatureInk, width: number, height: number): string {
  const f = (n: number) => Number(n.toFixed(3)).toString()
  const at = (point: StrokePoint) => `${f(point.x * width)} ${f((1 - point.y) * height)}`
  if (ink.kind === 'outline') return ink.commands.map(({ op, points }) => [op, ...points.map(at)].join(' ')).join(' ')
  return ink.strokes.map(stroke => stroke.length === 1
    ? `M ${at(stroke[0])} L ${f(stroke[0].x * width + 0.01)} ${f((1 - stroke[0].y) * height)}`
    : stroke.map((point, index) => `${index ? 'L' : 'M'} ${at(point)}`).join(' ')).join(' ')
}

export function serializeSignature(signature: Signature): string {
  return JSON.stringify({ v: 1, ink: signature.ink, color: signature.color, aspect: signature.aspect, lineWidth: signature.lineWidth })
}

const ARITY: Record<OutlineCommand['op'], number> = { M: 1, L: 1, Q: 2, C: 3, Z: 0 }
const isUnit = (value: unknown) => typeof value === 'number' && value >= 0 && value <= 1
const isPoint = (value: unknown): value is StrokePoint =>
  !!value && typeof value === 'object' && isUnit((value as StrokePoint).x) && isUnit((value as StrokePoint).y)
function isInk(value: unknown): value is SignatureInk {
  const ink = value as SignatureInk
  if (ink?.kind === 'strokes')
    return Array.isArray(ink.strokes) && ink.strokes.length > 0 && ink.strokes.every(stroke => Array.isArray(stroke) && stroke.length > 0 && stroke.every(isPoint)) &&
      ink.strokes.reduce((sum, stroke) => sum + stroke.length, 0) <= MAX_SIGNATURE_POINTS
  if (ink?.kind === 'outline')
    return Array.isArray(ink.commands) && ink.commands.length > 0 &&
      ink.commands.every(command => Object.hasOwn(ARITY, command?.op) && Array.isArray(command.points) && command.points.length === ARITY[command.op] && command.points.every(isPoint))
  return false
}

/** A stored signature, or null for anything that is not one (other versions, damaged or foreign data). */
export function parseSignature(text: string): Signature | null {
  if (text.length > MAX_SIGNATURE_BYTES) return null
  try {
    const value = JSON.parse(text) as Partial<Signature> & { v?: unknown }
    if (value?.v !== 1 || !SIGNATURE_INKS.some(ink => ink.color === value.color) || !isInk(value.ink)) return null
    if (typeof value.aspect !== 'number' || !(value.aspect >= 0.01 && value.aspect <= 100)) return null
    if (typeof value.lineWidth !== 'number' || !(value.lineWidth >= 0 && value.lineWidth <= 1)) return null
    return { ink: value.ink, color: value.color!, aspect: value.aspect, lineWidth: value.lineWidth }
  } catch {
    return null
  }
}
