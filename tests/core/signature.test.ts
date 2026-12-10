import { expect, test } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import fontkit from '@pdf-lib/fontkit'
import {
  drawnSignature, MAX_SIGNATURE_BYTES, MAX_SIGNATURE_POINTS, parseSignature, placeSignature, serializeSignature,
  SIGNATURE_INKS, signaturePath, signatureSize, SignatureProblem, typedSignature, type Signature,
} from '../../src/core/signature'
import { resizeShape, shapeGeometry, shapeToSvgPath } from '../../src/core/shapes'
import { cloneOverlay, isSignature } from '../../src/core/model'
import { foilItems, foilSummary } from '../../src/core/foil'
import { say, sayText } from '../../src/i18n'

const INK = SIGNATURE_INKS[0].color
const page = { width: 595, height: 842 }
const caveat = () => fontkit.create(readFileSync(resolve('node_modules/@fontsource/caveat/files/caveat-latin-400-normal.woff')))

test('the dark blue signature ink comes first, black is the other choice', () => {
  expect(SIGNATURE_INKS.map(ink => ink.color)).toEqual(['#1f3c8a', '#111111'])
})

test('drawn strokes are normalized to their own box (y upwards), padded by half the line', () => {
  // Pad units, y downwards: one stroke from (10,20) to (110,70), line 4 wide.
  const signature = drawnSignature([[{ x: 10, y: 20 }, { x: 110, y: 70 }]], 4, INK)!
  // Box 104 × 54 including the half line on each side.
  expect(signature.aspect).toBeCloseTo(104 / 54)
  expect(signature.lineWidth).toBeCloseTo(4 / 104)
  expect(signature.color).toBe(INK)
  expect(signature.ink).toEqual({ kind: 'strokes', strokes: [[{ x: 0.0192, y: 0.963 }, { x: 0.9808, y: 0.037 }]] })
})

test('nothing drawn is no signature; a single tap is a dot', () => {
  expect(drawnSignature([], 4, INK)).toBeNull()
  expect(drawnSignature([[]], 4, INK)).toBeNull()
  const dot = drawnSignature([[{ x: 50, y: 50 }]], 4, INK)!
  expect(dot.aspect).toBe(1)
  expect(dot.ink).toEqual({ kind: 'strokes', strokes: [[{ x: 0.5, y: 0.5 }]] })
})

test('very long drawings are thinned to a storable number of points, keeping each stroke’s ends', () => {
  const stroke = Array.from({ length: 20_000 }, (_, index) => ({ x: index * 0.05, y: 50 + Math.sin(index / 50) * 30 }))
  const signature = drawnSignature([stroke], 3, INK)!
  if (signature.ink.kind !== 'strokes') throw new Error('strokes expected')
  const points = signature.ink.strokes.flat()
  expect(points.length).toBeLessThanOrEqual(MAX_SIGNATURE_POINTS)
  expect(points.length).toBeGreaterThan(100)
  expect(points[0].x).toBeCloseTo(0.0015, 3)
  expect(points.at(-1)!.x).toBeCloseTo(0.9985, 3)
})

test('a typed name becomes the filled outline of the handwriting font', () => {
  const signature = typedSignature(caveat(), '  Jonas  Ähnle ', INK)
  expect(signature.ink.kind).toBe('outline')
  expect(signature.lineWidth).toBe(0)
  expect(signature.aspect).toBeGreaterThan(3)
  if (signature.ink.kind !== 'outline') return
  const { commands } = signature.ink
  expect(commands[0].op).toBe('M')
  expect(commands.some(command => command.op === 'Z')).toBe(true)
  const xs = commands.flatMap(command => command.points.map(point => point.x))
  expect(Math.min(...xs)).toBeCloseTo(0, 5)
  expect(Math.max(...xs)).toBeCloseTo(1, 5)
})

test('a typed name refuses what the handwriting font cannot write, honestly', () => {
  expect(() => typedSignature(caveat(), '   ', INK)).toThrow(SignatureProblem)
  expect(() => typedSignature(caveat(), 'Łukasz', INK)).toThrow('Diese Zeichen gibt es in der Schreibschrift nicht: Ł')
  expect(() => typedSignature(caveat(), 'x'.repeat(61), INK)).toThrow('höchstens 60 Zeichen')
  const refused = (() => { try { typedSignature(caveat(), 'Łukasz', INK) } catch (problem) { return problem as SignatureProblem } })()
  expect(refused && say(refused.msg, 'en')).toBe('The handwriting font does not have these characters: Ł. Please draw instead of typing.')
})

test('a signature starts at the size of a signature line and never larger than the page', () => {
  const wide = { ink: { kind: 'strokes', strokes: [] }, color: INK, aspect: 4, lineWidth: 0.01 } satisfies Signature
  expect(signatureSize(wide, page)).toEqual({ width: 170, height: 42.5 })
  const tall = { ...wide, aspect: 1 }
  expect(signatureSize(tall, page)).toEqual({ width: 56, height: 56 })
  expect(signatureSize(wide, { width: 100, height: 100 })).toEqual({ width: 100, height: 25 })
})

test('placing centres it on the point, pushed onto the page, as one signature object', () => {
  const signature = drawnSignature([[{ x: 0, y: 0 }, { x: 396, y: 96 }]], 4, INK)!
  const shape = placeSignature(signature, 'p1', { x: 300, y: 400 }, page, 'sig')
  expect(isSignature(shape)).toBe(true)
  expect(shape).toMatchObject({ kind: 'shape', shape: 'signature', id: 'sig', pageId: 'p1', rotation: 0, fill: null, strokeColor: INK })
  expect(shape.width).toBeCloseTo(170)
  expect(shape.height).toBeCloseTo(42.5)
  expect(shape.x + shape.width / 2).toBeCloseTo(300)
  expect(shape.y + shape.height / 2).toBeCloseTo(400)
  expect(shape.strokeWidth).toBeCloseTo(170 * 4 / 400)
  const edge = placeSignature(signature, 'p1', { x: 590, y: 5 }, page)
  expect(edge.x + edge.width).toBeCloseTo(595)
  expect(edge.y).toBe(0)
})

test('a typed signature is placed filled, without an outline stroke', () => {
  const shape = placeSignature(typedSignature(caveat(), 'Jonas', '#111111'), 'p1', { x: 300, y: 400 }, page)
  expect(shape).toMatchObject({ fill: '#111111', strokeColor: null, strokeWidth: 0 })
})

test('its path is drawn in the box, y downwards, shared by the page and the export', () => {
  const ink = { kind: 'strokes' as const, strokes: [[{ x: 0, y: 1 }, { x: 1, y: 0 }], [{ x: 0.5, y: 0.5 }]] }
  expect(signaturePath(ink, 200, 50)).toBe('M 0 0 L 200 50 M 100 25 L 100.01 25')
  const outline = { kind: 'outline' as const, commands: [
    { op: 'M' as const, points: [{ x: 0, y: 0 }] }, { op: 'Q' as const, points: [{ x: 0.5, y: 1 }, { x: 1, y: 0 }] }, { op: 'Z' as const, points: [] },
  ] }
  expect(signaturePath(outline, 100, 40)).toBe('M 0 40 Q 50 0 100 40 Z')
  const shape = placeSignature({ ink, color: INK, aspect: 4, lineWidth: 0.01 }, 'p1', { x: 300, y: 400 }, page)
  expect(shapeToSvgPath(shape)).toBe(signaturePath(ink, shape.width, shape.height))
})

test('scaling a signature keeps its proportions and thickens its line along', () => {
  const shape = placeSignature({ ink: { kind: 'strokes', strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] }, color: INK, aspect: 4, lineWidth: 0.02 }, 'p1', { x: 300, y: 400 }, page)
  const before = shapeGeometry(shape)
  const next = resizeShape(before, 'se', 85, 0, page, true)
  expect(next.width / next.height).toBeCloseTo(4)
  expect(next.width).toBeCloseTo(255)
  expect(next.strokeWidth).toBeCloseTo(before.strokeWidth * 1.5)
  // Other shapes keep a free size and their line.
  const free = resizeShape(before, 'se', 85, 0, page)
  expect(free.height).toBeCloseTo(before.height)
  expect(free.strokeWidth).toBe(before.strokeWidth)
})

test('a copied signature does not share its lines with the original', () => {
  const shape = placeSignature(drawnSignature([[{ x: 0, y: 0 }, { x: 10, y: 10 }]], 2, INK)!, 'p1', { x: 300, y: 400 }, page)
  const copy = cloneOverlay(shape)
  expect(copy).toEqual(shape)
  if (!isSignature(copy) || copy.signature.kind !== 'strokes') throw new Error('signature expected')
  copy.signature.strokes[0][0].x = 0.7
  expect(shape.signature!.kind === 'strokes' && shape.signature!.strokes[0][0].x).not.toBe(0.7)
})

test('on the foil it is called „Unterschrift“', () => {
  const shape = placeSignature(drawnSignature([[{ x: 0, y: 0 }, { x: 10, y: 10 }]], 2, INK)!, 'p1', { x: 300, y: 400 }, page)
  const items = foilItems({ overlays: [shape], pages: [{ id: 'p1', name: 'p1', sourceId: 's', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }] })
  expect(items).toMatchObject([{ kind: 'signature', target: { type: 'overlay', ids: [shape.id] } }])
  expect([sayText(items[0].title), sayText(items[0].detail)]).toEqual(['Unterschrift', 'Seite 1'])
  expect(foilSummary(items)).toBe('1 Unterschrift')
})

test('a saved signature survives a round trip and refuses anything else', () => {
  const drawn = drawnSignature([[{ x: 10, y: 20 }, { x: 110, y: 70 }, { x: 60, y: 90 }]], 4, INK)!
  expect(parseSignature(serializeSignature(drawn))).toEqual(drawn)
  const typed = typedSignature(caveat(), 'Jonas', '#111111')
  expect(parseSignature(serializeSignature(typed))).toEqual(typed)
  expect(parseSignature('nonsense')).toBeNull()
  expect(parseSignature(JSON.stringify({ v: 1, ...drawn, color: '#ff0000' }))).toBeNull()
  expect(parseSignature(JSON.stringify({ v: 1, ...drawn, aspect: -1 }))).toBeNull()
  expect(parseSignature(JSON.stringify({ v: 1, ...drawn, ink: { kind: 'strokes', strokes: [[{ x: 2, y: 0 }]] } }))).toBeNull()
  expect(parseSignature(JSON.stringify({ v: 1, ...typed, ink: { kind: 'outline', commands: [{ op: 'Q', points: [{ x: 0, y: 0 }] }] } }))).toBeNull()
  expect(parseSignature(JSON.stringify({ v: 2, ...drawn }))).toBeNull()
  expect(parseSignature('x'.repeat(MAX_SIGNATURE_BYTES + 1))).toBeNull()
})

test('the largest drawing still fits the storage limit', () => {
  const strokes = Array.from({ length: 40 }, (_, s) => Array.from({ length: 2000 }, (_, index) => ({ x: index * 0.3, y: s * 5 + Math.cos(index) * 4 })))
  const text = serializeSignature(drawnSignature(strokes, 3, INK)!)
  expect(text.length).toBeLessThanOrEqual(MAX_SIGNATURE_BYTES)
})
