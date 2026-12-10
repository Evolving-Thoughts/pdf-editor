import { expect, test } from 'vitest'
import { initialPad, padReducer, padStatus, type PadEvent, type PadState } from '../../src/core/signaturePad'
import { msg } from '../../src/i18n'

const run = (events: PadEvent[], state: PadState = initialPad()) => events.reduce(padReducer, state)
const stroke: PadEvent[] = [
  { type: 'start', pointerId: 1, point: { x: 10, y: 10 } },
  { type: 'move', pointerId: 1, points: [{ x: 20, y: 15 }, { x: 30, y: 12 }] },
  { type: 'end', pointerId: 1 },
]

test('the pad starts empty on „Zeichnen“, dark blue, not remembered', () => {
  const pad = initialPad()
  expect(pad).toMatchObject({ tab: 'draw', strokes: [], name: '', color: '#1f3c8a', line: 'fine', remember: false, phase: { kind: 'editing' } })
  expect(padStatus(pad)).toBe('empty')
})

test('drawing: a pointer draws one stroke, the pad is drawn afterwards', () => {
  const during = run(stroke.slice(0, 2))
  expect(padStatus(during)).toBe('drawing')
  const after = run(stroke)
  expect(padStatus(after)).toBe('drawn')
  expect(after.strokes).toEqual([[{ x: 10, y: 10 }, { x: 20, y: 15 }, { x: 30, y: 12 }]])
})

test('a second finger or a foreign pointer does not mix into the stroke', () => {
  const pad = run([stroke[0], { type: 'start', pointerId: 2, point: { x: 99, y: 99 } }, { type: 'move', pointerId: 2, points: [{ x: 1, y: 1 }] }, stroke[1], stroke[2]])
  expect(pad.strokes).toEqual([[{ x: 10, y: 10 }, { x: 20, y: 15 }, { x: 30, y: 12 }]])
})

test('a cancelled pointer drops only the stroke in progress', () => {
  const pad = run([...stroke, { type: 'start', pointerId: 3, point: { x: 1, y: 1 } }, { type: 'cancel', pointerId: 3 }])
  expect(pad.strokes).toHaveLength(1)
  expect(padStatus(pad)).toBe('drawn')
})

test('„Löschen“ empties the drawing, the typed name stays for its tab', () => {
  const pad = run([...stroke, { type: 'name', name: 'Jonas' }, { type: 'clear' }])
  expect(pad.strokes).toEqual([])
  expect(pad.name).toBe('Jonas')
  expect(padStatus(pad)).toBe('empty')
})

test('typing: the „Tippen“ tab is typed once a name is there; tabs keep their own content', () => {
  const pad = run([...stroke, { type: 'tab', tab: 'type' }])
  expect(padStatus(pad)).toBe('empty')
  const typed = padReducer(pad, { type: 'name', name: 'Jonas' })
  expect(padStatus(typed)).toBe('typed')
  expect(padStatus(padReducer(typed, { type: 'tab', tab: 'draw' }))).toBe('drawn')
  expect(padStatus(padReducer(typed, { type: 'name', name: '   ' }))).toBe('empty')
})

test('ink and remembering are choices beside the content', () => {
  const pad = run([{ type: 'color', color: '#111111' }, { type: 'remember', remember: true }])
  expect(pad).toMatchObject({ color: '#111111', remember: true })
  expect(run([{ type: 'color', color: '#ff0000' }]).color).toBe('#1f3c8a')
})

test('the stroke is fine until „Kräftig“ is chosen, and only the two widths exist (T23.7)', () => {
  expect(initialPad().line).toBe('fine')
  expect(run([...stroke, { type: 'line', line: 'bold' }])).toMatchObject({ line: 'bold', strokes: [expect.any(Array)] })
  expect(run([{ type: 'line', line: 'heavy' as never }]).line).toBe('fine')
})

test('setting: preparing takes no edits and no second start; a failure is said and editing goes on', () => {
  const typed = run([{ type: 'tab', tab: 'type' }, { type: 'name', name: 'Łukasz' }])
  const preparing = padReducer(typed, { type: 'prepare' })
  expect(padStatus(preparing)).toBe('preparing')
  expect(padReducer(preparing, { type: 'prepare' })).toBe(preparing)
  expect(padReducer(preparing, { type: 'name', name: 'x' })).toBe(preparing)
  expect(padReducer(preparing, { type: 'tab', tab: 'draw' })).toBe(preparing)
  const problem = msg('objects.signature.missingGlyphs', 'Ł')
  const failed = padReducer(preparing, { type: 'failed', message: problem })
  expect(padStatus(failed)).toBe('failed')
  expect(failed.phase).toEqual({ kind: 'failed', message: problem })
  const fixed = padReducer(failed, { type: 'name', name: 'Lukasz' })
  expect(padStatus(fixed)).toBe('typed')
})

test('nothing to set: an empty pad does not start preparing', () => {
  const pad = initialPad()
  expect(padReducer(pad, { type: 'prepare' })).toBe(pad)
  expect(padReducer(run(stroke.slice(0, 2)), { type: 'prepare' }).phase.kind).toBe('drawing')
})

test('a stray failure while editing changes nothing', () => {
  const pad = run(stroke)
  expect(padReducer(pad, { type: 'failed', message: msg('objects.signature.fontFailed') })).toBe(pad)
})
