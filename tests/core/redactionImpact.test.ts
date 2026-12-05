import { expect, test } from 'vitest'
import type { CommentOverlay, EditorState, ShapeOverlay, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { Redaction } from '../../src/core/redactions'
import { commentInRedaction, commentNoteSide, redactedPagesSummary, redactionImpact, redactionImpactLines } from '../../src/core/redactionImpact'

const sheet = (id: string, extra: Partial<DocumentPage> = {}): DocumentPage =>
  ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })
const size = { width: 600, height: 800 }
const area = (extra: Partial<Redaction> = {}): Redaction => ({ id: 'r1', pageId: 'p0', x: 100, y: 400, width: 200, height: 100, fill: 'black', ...extra })
const comment = (extra: Partial<CommentOverlay> = {}): CommentOverlay =>
  ({ kind: 'comment', id: 'c1', pageId: 'p0', x: 20, y: 700, note: 'Bitte prüfen', createdAt: 1, ...extra })
const textbox = (extra: Partial<Textbox> = {}): Textbox =>
  ({ id: 't1', pageId: 'p0', x: 50, y: 600, text: 'Max', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false, ...extra })
const signature = (extra: Partial<ShapeOverlay> = {}): ShapeOverlay =>
  ({ kind: 'shape', shape: 'signature', id: 's1', pageId: 'p0', x: 50, y: 100, width: 120, height: 40, rotation: 0, fill: null, strokeColor: '#111', strokeWidth: 2,
    signature: { kind: 'strokes', strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] }, ...extra })

test('a comment far from every area stays', () => {
  expect(commentInRedaction(comment(), [area()], size)).toBe(false)
})

test('a comment whose pin touches an area falls away', () => {
  // The pin hangs 20 points down and right from its corner: 290…310 × 480…500 overlaps the area's corner.
  expect(commentInRedaction(comment({ x: 290, y: 500 }), [area()], size)).toBe(true)
})

test('a pin that only shares an edge with an area stays', () => {
  expect(commentInRedaction(comment({ x: 300, y: 520, note: '' }), [area()], size)).toBe(false)
})

test('a comment whose note beside the pin reaches into an area falls away, even with the pin outside', () => {
  // Pin at 60…80, its note starts 4 points right of it and may be 200 points wide: it reaches x = 100.
  expect(commentInRedaction(comment({ x: 60, y: 460 }), [area()], size)).toBe(true)
})

test('an empty comment has no note, so only its pin counts', () => {
  expect(commentInRedaction(comment({ x: 60, y: 460, note: '  ' }), [area()], size)).toBe(false)
})

test('near the right edge the note hangs to the left of the pin, like on the page', () => {
  expect(commentNoteSide(361, 600)).toBe('left')
  expect(commentNoteSide(360, 600)).toBe('right')
  // Pin at 400…420 is clear of the area (100…300); its note hangs left into it.
  expect(commentInRedaction(comment({ x: 400, y: 460 }), [area()], size)).toBe(true)
  expect(commentInRedaction(comment({ x: 400, y: 460 }), [area({ x: 500, width: 50 })], size)).toBe(false)
})

test('only areas of the comment’s own page count', () => {
  expect(commentInRedaction(comment({ x: 290, y: 500 }), [area({ pageId: 'p1' })], size)).toBe(false)
})

test('the impact names what becomes part of the image, which comments fall away and which stay', () => {
  const state: EditorState = {
    pages: [sheet('p0'), sheet('p1')],
    redactions: [area()],
    overlays: [
      textbox(), signature(),
      comment({ id: 'inside', x: 150, y: 480 }), comment({ id: 'outside' }),
      textbox({ id: 'elsewhere', pageId: 'p1' }), comment({ id: 'other-page', pageId: 'p1', x: 150, y: 480 }),
    ],
  }
  const impact = redactionImpact(state)
  expect(impact.pageIds).toEqual(['p0'])
  expect(impact.burned.map(item => item.kind)).toEqual(['textbox', 'signature'])
  expect(impact.dropped.map(item => item.id)).toEqual(['inside'])
  expect(impact.kept.map(item => item.id)).toEqual(['outside'])
  expect(impact.burnedByPage).toEqual(new Map([['p0', 2]]))
})

test('filled native fields on an affected page become part of the image too', () => {
  const state: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [], formValues: { name: 'Erika' } }
  const fields = [{ key: 'name', label: 'Name', kind: 'text' as const, value: '', pageIndex: 0, x: 10, y: 10 }]
  expect(redactionImpact(state, fields).burned.map(item => item.kind)).toEqual(['field'])
})

test('the dialog lines say it in whole sentences with clean plurals', () => {
  const one: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [textbox(), comment({ id: 'in', x: 150, y: 480 })] }
  expect(redactionImpactLines(redactionImpact(one))).toEqual([
    '1 Textfeld wird Teil des Bildes.',
    'Kommentar #1 „Bitte prüfen“ liegt im geschwärzten Bereich und entfällt.',
  ])
  const many: EditorState = {
    pages: [sheet('p0')], redactions: [area(), area({ id: 'r2', y: 100, height: 50 })],
    overlays: [textbox(), textbox({ id: 't2' }), signature({ y: 300 }), comment({ id: 'a', x: 150, y: 480 }), comment({ id: 'b', x: 150, y: 140 }), comment({ id: 'c' }), comment({ id: 'd', y: 760 })],
  }
  expect(redactionImpactLines(redactionImpact(many))).toEqual([
    '2 Textfelder und 1 Unterschrift werden Teil des Bildes.',
    'Kommentar #3 „Bitte prüfen“ und Kommentar #4 „Bitte prüfen“ liegen in geschwärzten Bereichen und entfallen.',
    '2 Kommentare bleiben als Kommentar erhalten.',
  ])
  const kept: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [comment()] }
  expect(redactionImpactLines(redactionImpact(kept))).toEqual(['1 Kommentar bleibt als Kommentar erhalten.'])
  expect(redactionImpactLines(redactionImpact({ pages: [sheet('p0')], redactions: [area()], overlays: [] }))).toEqual([])
})

test('three kinds read as a list', () => {
  const state: EditorState = {
    pages: [sheet('p0')], redactions: [area()],
    overlays: [textbox(), signature({ y: 300 }), { kind: 'image', id: 'i', pageId: 'p0', x: 10, y: 10, width: 20, height: 20, lockAspectRatio: true, name: 'Logo', pixelWidth: 2, pixelHeight: 2, dataUrl: 'data:' }],
  }
  expect(redactionImpactLines(redactionImpact(state))[0]).toBe('1 Textfeld, 1 Unterschrift und 1 Bild werden Teil des Bildes.')
})

test('the export names redacted pages and what was burned into them', () => {
  expect(redactedPagesSummary([sheet('p0')])).toBe('')
  expect(redactedPagesSummary([sheet('p0', { redacted: true })])).toBe('1 Seite geschwärzt')
  expect(redactedPagesSummary([sheet('p0', { redacted: true, burned: 1 }), sheet('p1')])).toBe('1 Seite geschwärzt · 1 Ergänzung fest in die Seite übernommen')
  expect(redactedPagesSummary([sheet('p0', { redacted: true, burned: 2 }), sheet('p1', { redacted: true, burned: 1 })])).toBe('2 Seiten geschwärzt · 3 Ergänzungen fest in die Seite übernommen')
})

test('dropped comments are named by the number their pin shows and the start of their note', () => {
  const at = (id: string, y: number, note = 'Bitte prüfen') => comment({ id, x: 150, y, note })
  // #1 stays (top of the page), the others lie in the area.
  const one: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [comment({ id: 'top', y: 790 }), at('in', 480, 'IBAN stimmt nicht mit dem Vertrag überein')] }
  expect(redactionImpactLines(redactionImpact(one))).toContain('Kommentar #2 „IBAN stimmt nicht mit d…“ liegt im geschwärzten Bereich und entfällt.')
  const blank: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [at('in', 480, '')] }
  expect(redactionImpactLines(redactionImpact(blank))).toEqual(['Kommentar #1 liegt im geschwärzten Bereich und entfällt.'])
  const four: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [at('a', 490), at('b', 480), at('c', 470), at('d', 460)] }
  expect(redactionImpactLines(redactionImpact(four))).toEqual(['4 Kommentare im geschwärzten Bereich entfallen: #1, #2, #3 und #4.'])
})
