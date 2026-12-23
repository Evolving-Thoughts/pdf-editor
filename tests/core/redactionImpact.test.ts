import { expect, test } from 'vitest'
import type { CommentOverlay, EditorState, ShapeOverlay, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { Redaction } from '../../src/core/redactions'
import { commentInRedaction, commentNoteSide } from '../../src/core/comments'
import { redactedPagesSummary, redactionImpact, redactionImpactLines, redactionPlanLines, appliedCheckLines, redactedPageItems } from '../../src/core/redactionImpact'
import { say, sayText, setLocale } from '../../src/i18n'

const impactLines = (impact: Parameters<typeof redactionImpactLines>[0]) => redactionImpactLines(impact).map(line => say(line))
const planLines = (...args: Parameters<typeof redactionPlanLines>) => redactionPlanLines(...args).map(line => say(line))
const applied = (check: Parameters<typeof appliedCheckLines>[0]) => {
  const lines = appliedCheckLines(check)
  return { raster: lines.raster && say(lines.raster), residue: lines.residue && say(lines.residue), checked: lines.checked.length ? lines.checked.map(line => say(line)).join(' ') : null }
}
import type { PagePlan } from '../../src/core/redaction/removePlan'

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

test('before the dry run only comments are named; additions wait for it', () => {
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
  expect(impact.burned).toEqual([])
  expect(impact.editable).toEqual([])
  expect(impact.dropped.map(item => item.id)).toEqual(['inside'])
  expect(impact.kept.map(item => item.id)).toEqual(['outside'])
})

test('R25: after the dry run, additions in an area are taken into the page, the others on that page stay editable', () => {
  const state: EditorState = { pages: [sheet('p0'), sheet('p1')], redactions: [area()], overlays: [textbox(), signature(), textbox({ id: 'elsewhere', pageId: 'p1' })] }
  const impact = redactionImpact(state, new Set(['t1']))
  expect(impact.burned.map(item => item.key)).toEqual(['t1'])
  expect(impact.editable.map(item => item.key)).toEqual(['s1'])
  expect(impactLines(impact)).toEqual(['1 Textfeld reicht in einen Bereich und wird fest in die Seite übernommen.', '1 Ergänzung außerhalb der Bereiche bleibt bearbeitbar.'])
})

test('the dialog lines say it in whole sentences with clean plurals', () => {
  const one: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [textbox(), comment({ id: 'in', x: 150, y: 480 })] }
  expect(impactLines(redactionImpact(one, new Set(['t1'])))).toEqual([
    '1 Textfeld reicht in einen Bereich und wird fest in die Seite übernommen.',
    'Kommentar #1 „Bitte prüfen“ liegt im geschwärzten Bereich und entfällt.',
  ])
  const many: EditorState = {
    pages: [sheet('p0')], redactions: [area(), area({ id: 'r2', y: 100, height: 50 })],
    overlays: [textbox(), textbox({ id: 't2' }), signature({ y: 300 }), textbox({ id: 't3' }), textbox({ id: 't4' }), comment({ id: 'a', x: 150, y: 480 }), comment({ id: 'b', x: 150, y: 140 }), comment({ id: 'c' }), comment({ id: 'd', y: 760 })],
  }
  expect(impactLines(redactionImpact(many, new Set(['t1', 't2', 's1'])))).toEqual([
    '2 Textfelder und 1 Unterschrift reichen in die Bereiche und werden fest in die Seite übernommen.',
    '2 Ergänzungen außerhalb der Bereiche bleiben bearbeitbar.',
    'Kommentar #3 „Bitte prüfen“ und Kommentar #4 „Bitte prüfen“ liegen in geschwärzten Bereichen und entfallen.',
    '2 Kommentare bleiben als Kommentar erhalten.',
  ])
  const kept: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [comment()] }
  expect(impactLines(redactionImpact(kept, new Set()))).toEqual(['1 Kommentar bleibt als Kommentar erhalten.'])
  expect(impactLines(redactionImpact({ pages: [sheet('p0')], redactions: [area()], overlays: [] }, new Set()))).toEqual([])
})

test('three kinds read as a list', () => {
  const state: EditorState = {
    pages: [sheet('p0')], redactions: [area()],
    overlays: [textbox(), signature({ y: 300 }), { kind: 'image', id: 'i', pageId: 'p0', x: 10, y: 10, width: 20, height: 20, lockAspectRatio: true, name: 'Logo', pixelWidth: 2, pixelHeight: 2, dataUrl: 'data:' }],
  }
  expect(impactLines(redactionImpact(state, new Set(['t1', 's1', 'i'])))[0]).toBe('1 Textfeld, 1 Unterschrift und 1 Bild reichen in die Bereiche und werden fest in die Seite übernommen.')
})

test('a free line reaching into an area is named a drawing, a signature a signature (T28.3)', () => {
  const line = { id: 'k1', pageId: 'p0', points: [{ x: 120, y: 420 }, { x: 180, y: 450 }], color: '#1f3c8a', width: 2 }
  const state: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [signature({ y: 300 }), line] }
  expect(impactLines(redactionImpact(state, new Set(['k1'])))[0]).toBe('1 Zeichnung reicht in einen Bereich und wird fest in die Seite übernommen.')
  expect(impactLines(redactionImpact(state, new Set(['k1', 's1'])))[0]).toBe('1 Unterschrift und 1 Zeichnung reichen in die Bereiche und werden fest in die Seite übernommen.')
})

test('the dry run result reads as one sentence for the precise pages and one per fallback reason', () => {
  const ids = ['p0', 'p1', 'p2', 'p3', 'p4']
  const precise = (pageId: string): PagePlan => ({ kind: 'precise', pageId, removed: { glyphs: 1, images: 0, paths: 0, annotations: 0 } })
  expect(planLines([precise('p0')], ids)).toEqual(['1 Seite wird genau geschwärzt. Text und Bilder daneben bleiben erhalten.'])
  expect(planLines([precise('p0'), { kind: 'raster', pageId: 'p2', reason: 'shared-object' }], ids, new Set(['p0', 'p2'])).at(-1)).toBe('Formularfelder auf Seite 3 lassen sich danach nicht mehr ausfüllen.')
  expect(planLines([precise('p0'), precise('p1'), { kind: 'raster', pageId: 'p3', reason: 'type3-geometry' }, { kind: 'raster', pageId: 'p2', reason: 'inline-image' }, { kind: 'raster', pageId: 'p4', reason: 'inline-image' }], ids)).toEqual([
    '2 Seiten werden genau geschwärzt. Text und Bilder daneben bleiben erhalten.',
    'Seiten 3 und 5 werden zum Bild: Sie enthalten eingebettete Bilder, die die App nicht einzeln bearbeiten kann. Text auf diesen Seiten ist danach nicht mehr markier- oder durchsuchbar.',
    'Seite 4 wird zum Bild: Sie enthält eine Schrift, deren Zeichen die App nicht sicher vermessen kann. Text auf dieser Seite ist danach nicht mehr markier- oder durchsuchbar.',
  ])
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
  expect(impactLines(redactionImpact(one))).toContain('Kommentar #2 „IBAN stimmt nicht mit d…“ liegt im geschwärzten Bereich und entfällt.')
  const blank: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [at('in', 480, '')] }
  expect(impactLines(redactionImpact(blank))).toEqual(['Kommentar #1 liegt im geschwärzten Bereich und entfällt.'])
  const four: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [at('a', 490), at('b', 480), at('c', 470), at('d', 460)] }
  expect(impactLines(redactionImpact(four))).toEqual(['4 Kommentare im geschwärzten Bereich entfallen: #1, #2, #3 und #4.'])
})

test('the export check says which pages became an image, only those, and what the verification found', () => {
  expect(applied(null)).toEqual({ raster: null, residue: null, checked: null })
  expect(applied({ checked: [0], residue: [], raster: [] })).toEqual({ raster: null, residue: null, checked: 'Gegenprüfung: Unter den geschwärzten Bereichen auf Seite 1 steht nichts mehr.' })
  expect(applied({ checked: [0, 1, 3], residue: [], raster: [1, 3] })).toEqual({
    raster: 'Seiten 2 und 4 wurden zum Bild.', residue: null,
    checked: 'Gegenprüfung: Unter den geschwärzten Bereichen auf Seiten 1, 2 und 4 steht nichts mehr.',
  })
  expect(applied({ checked: [0, 1], residue: [1], raster: [1] })).toEqual({
    raster: 'Seite 2 wurde zum Bild.', residue: 'Die Gegenprüfung findet auf Seite 2 wieder Inhalte unter einem geschwärzten Bereich.',
    checked: 'Gegenprüfung: Unter den geschwärzten Bereichen auf Seite 1 steht nichts mehr.',
  })
})

test('the panel names each redacted page as „genau geschwärzt“ or „als Bild geschwärzt“', () => {
  const frame = { box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0 }
  expect(redactedPageItems([
    sheet('p0', { redacted: true, redaction: { as: 'precise', areas: [], frame } }),
    sheet('p1'),
    sheet('p2', { redacted: true, redaction: { as: 'raster', reason: 'inline-image', areas: [], frame } }),
    sheet('p3', { redacted: true }),
  ]).map(item => [sayText(item.title), item.detail && sayText(item.detail), item.target])).toEqual([
    ['Seite 1', 'Genau geschwärzt', { type: 'page', id: 'p0' }],
    ['Seite 3', 'Als Bild geschwärzt', { type: 'page', id: 'p2' }],
    // Redacted before T26.4: the page was always rebuilt as an image.
    ['Seite 4', 'Als Bild geschwärzt', { type: 'page', id: 'p3' }],
  ])
})

test('in English the same lines read in English, the engine reason too', () => {
  setLocale('en')
  try {
    const state: EditorState = { pages: [sheet('p0')], redactions: [area()], overlays: [textbox(), signature({ y: 300 })] }
    expect(impactLines(redactionImpact(state, new Set(['t1', 's1'])))[0]).toBe('1 text box and 1 signature reach into the areas and are written into the page for good.')
    expect(applied({ checked: [0, 1, 3], residue: [], raster: [1, 3] }).raster).toBe('Pages 2 and 4 became images.')
    expect(redactedPagesSummary([sheet('p0', { redacted: true, burned: 2 })])).toBe('1 page redacted · 2 additions written into the page')
    expect(planLines([{ kind: 'raster', pageId: 'p0', reason: 'inline-image' }], ['p0'])[0]).toMatch(/^Page 1 becomes an image: .* Text on this page can no longer be selected or searched afterwards\.$/)
  } finally { setLocale('de') }
})

test('T39.4: form fields an area touches are named before applying and go; the others stay editable', async () => {
  const { makeField } = await import('../../src/core/formFields/fields')
  const field = (name: string, x: number, y: number, pageId = 'p0') => ({ ...makeField({ field: 'text', pageId, x, y, width: 80, height: 18, name }), id: name })
  const state: EditorState = {
    pages: [sheet('p0'), sheet('p1')], redactions: [area()],
    overlays: [field('Name', 150, 450), field('Ort', 120, 700), field('Andere Seite', 150, 450, 'p1')],
  }
  const before = redactionImpact(state)
  expect(before.fields.map(item => item.name)).toEqual(['Name'])
  expect(impactLines(before)).toEqual(['Das Formularfeld „Name“ liegt im geschwärzten Bereich und entfällt.'])
  const after = redactionImpact(state, new Set())
  expect(after.editable.map(item => item.key)).toEqual(['Ort'])
  expect(impactLines(after)).toEqual(['1 Ergänzung außerhalb der Bereiche bleibt bearbeitbar.', 'Das Formularfeld „Name“ liegt im geschwärzten Bereich und entfällt.'])
  const many = { ...state, overlays: ['A', 'B', 'C', 'D'].map(name => field(name, 150, 420)) }
  expect(impactLines(redactionImpact(many))).toEqual(['4 Formularfelder liegen in geschwärzten Bereichen und entfallen.'])
  expect(impactLines(redactionImpact({ ...state, overlays: many.overlays.slice(0, 2) }))).toEqual(['Die Formularfelder „A“ und „B“ liegen in geschwärzten Bereichen und entfallen.'])
  setLocale('en')
  try { expect(impactLines(before)).toEqual(['The form field “Name” lies in the redacted area and is removed.']) } finally { setLocale('de') }
})
