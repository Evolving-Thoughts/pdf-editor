import { expect, test } from 'vitest'
import { draftFoilItem as draftItem, filterFoil, foilEntryOf, foilJump, foilRemoves, inkBoundsOn, foilFilters, foilItems as listFoil, foilSummary, editHeights, shownFilter, openDraftsNote, shapeName, type FoilField, type FoilItem, type FoilKind } from '../../src/core/foil'
import { sayText, setLocale } from '../../src/i18n'
import type { EditorState, ImageOverlay, Overlay, ShapeOverlay, Stroke, Textbox } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'

/** The items as the panel says them (German in tests). */
const spoken = (item: FoilItem) => ({ ...item, title: sayText(item.title), detail: sayText(item.detail), ...(item.whole ? { whole: sayText(item.whole) } : {}) })
const foilItems = (...args: Parameters<typeof listFoil>) => listFoil(...args).map(spoken)
const draftFoilItem = (...args: Parameters<typeof draftItem>) => spoken(draftItem(...args))

const sheet = (id: string, extra: Partial<DocumentPage> = {}): DocumentPage =>
  ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 600, height: 800 }, unit: 1, rotation: 0, ...extra })
const textbox = (extra: Partial<Textbox> = {}): Textbox =>
  ({ id: 't1', pageId: 'p1', x: 100, y: 700, text: 'Max Mustermann', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false, ...extra })

test('a textbox is listed with its page and its text', () => {
  const state: EditorState = { pages: [sheet('p0'), sheet('p1')], overlays: [textbox()] }
  expect(foilItems(state)).toEqual([
    expect.objectContaining({ kind: 'textbox', pageIndex: 1, title: 'Textfeld „Max Mustermann“', detail: 'Seite 2', target: { type: 'overlay', ids: ['t1'] } }),
  ])
})

const note = (id: string, pageId: string, y: number, text: string): Overlay =>
  ({ kind: 'comment', id, pageId, x: 50, y, note: text, createdAt: 1 })

test('items follow the reading order, and comments keep their number', () => {
  const state: EditorState = {
    pages: [sheet('p0'), sheet('p1')],
    overlays: [note('c2', 'p1', 300, 'Zweiter Hinweis'), textbox({ pageId: 'p1', y: 500 }), note('c1', 'p0', 100, 'Bitte Zahl prüfen\nmehr'), note('c3', 'p1', 600, '  ')],
  }
  expect(foilItems(state).map(item => [item.kind, item.title, item.detail, item.number])).toEqual([
    ['comment', 'Kommentar „Bitte Zahl prüfen“', '#1 · Seite 1', 1],
    ['comment', 'Kommentar ohne Text', '#2 · Seite 2', 2],
    ['textbox', 'Textfeld „Max Mustermann“', 'Seite 2', undefined],
    ['comment', 'Kommentar „Zweiter Hinweis“', '#3 · Seite 2', 3],
  ])
})

test('a comment the title shortens keeps its whole note for the panel, lines joined', () => {
  const long = 'Bitte die Kaution prüfen, es sollten drei Monatsmieten sein'
  const state: EditorState = {
    pages: [sheet('p0')],
    overlays: [note('c1', 'p0', 600, long), note('c2', 'p0', 500, 'Bitte Zahl prüfen\n  mehr dazu'), note('c3', 'p0', 400, 'Kurz')],
  }
  expect(foilItems(state).map(item => [item.title, item.whole])).toEqual([
    ['Kommentar „Bitte die Kaution prüfen, es sollten dr…“', `Kommentar „${long}“`],
    ['Kommentar „Bitte Zahl prüfen“', 'Kommentar „Bitte Zahl prüfen mehr dazu“'],
    ['Kommentar „Kurz“', undefined],
  ])
})

const shape = (id: string, kind: ShapeOverlay['shape'], y: number): ShapeOverlay =>
  ({ kind: 'shape', shape: kind, id, pageId: 'p0', x: 10, y, width: 50, height: 20, rotation: 0, fill: null, strokeColor: '#000', strokeWidth: 1,
    ...(kind === 'marker' ? { markerPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }] } : {}) })
const picture = (id: string, name: string, y: number): ImageOverlay =>
  ({ kind: 'image', id, pageId: 'p0', x: 10, y, width: 50, height: 20, lockAspectRatio: true, name, pixelWidth: 5, pixelHeight: 2, dataUrl: 'data:' })

test('symbols, shapes, markers, pictures and stamps each say what they are', () => {
  const state: EditorState = {
    pages: [sheet('p0')],
    overlays: [
      textbox({ id: 's1', pageId: 'p0', y: 790, text: '✓', font: 'zapfdingbats' }),
      shape('r', 'rect', 700), shape('e', 'ellipse', 690), shape('l', 'line', 680), shape('a', 'arrow', 670), shape('m', 'marker', 660),
      picture('i', 'scan.png', 600), picture('st', 'Stempel: ERLEDIGT', 500),
    ],
  }
  expect(foilItems(state).map(item => [item.kind, item.title])).toEqual([
    ['symbol', 'Symbol ✓'],
    ['shape', 'Rechteck'], ['shape', 'Ellipse'], ['shape', 'Linie'], ['shape', 'Pfeil'],
    ['marker', 'Markierung'],
    ['image', 'Bild „scan.png“'],
    ['stamp', 'Stempel „ERLEDIGT“'],
  ])
})

test('an item without text never shows empty quotes', () => {
  const state: EditorState = {
    pages: [sheet('p0')],
    overlays: [
      textbox({ id: 't', pageId: 'p0', y: 790, text: '' }), textbox({ id: 'w', pageId: 'p0', y: 780, text: '  \n ' }),
      textbox({ id: 's', pageId: 'p0', y: 770, text: '', font: 'zapfdingbats' }),
      picture('i', '', 600), picture('st', 'Stempel: ', 500),
    ],
  }
  const fields: FoilField[] = [{ key: 'f', label: ' ', kind: 'text', pageIndex: 0, x: 10, y: 10, value: '' }]
  expect(foilItems({ ...state, formValues: { f: 'Ja' } }, fields).map(item => item.title).sort()).toEqual([
    'Bild', 'Feld ausgefüllt', 'Stempel', 'Symbol', 'Textfeld ohne Text', 'Textfeld ohne Text',
  ])
})

const ink = (id: string, pageId: string, points: [number, number][]): Stroke =>
  ({ id, pageId, points: points.map(([x, y]) => ({ x, y })), color: '#1f3c8a', width: 2 })

test('strokes written close together count as one drawing, with the area they cover; a free line is no signature (T28.3)', () => {
  const state: EditorState = {
    pages: [sheet('p0')],
    overlays: [
      ink('a', 'p0', [[100, 100], [140, 120]]), ink('b', 'p0', [[150, 110], [190, 100]]), ink('c', 'p0', [[195, 95], [200, 125]]),
      ink('far', 'p0', [[400, 600], [450, 610]]),
    ],
  }
  const items = foilItems(state)
  expect(items.map(item => [item.kind, item.title, item.target])).toEqual([
    ['ink', 'Zeichnung', { type: 'overlay', ids: ['far'] }],
    ['ink', 'Zeichnung', { type: 'overlay', ids: ['a', 'b', 'c'] }],
  ])
  expect(items[1].bounds).toEqual({ left: 99, bottom: 94, right: 201, top: 126 })
})

test('page numbers, headers and footers are one entry per group, however many pages carry them', () => {
  const label = (id: string, pageId: string): Textbox => textbox({ id, pageId, y: 30, text: `Seite ${id}`, labelGroup: 'g1' })
  const state: EditorState = { pages: [sheet('p0'), sheet('p1'), sheet('p2')], overlays: [label('1', 'p0'), label('2', 'p1'), label('3', 'p2')] }
  expect(foilItems(state)).toEqual([expect.objectContaining({
    kind: 'label', pageIndex: 0, title: 'Seitenzahlen, Kopf- und Fußzeile', detail: 'Auf 3 Seiten', target: { type: 'overlay', ids: ['1', '2', '3'] },
  })])
})

test('pending redactions and pages whose original text was changed are on the foil too', () => {
  const state: EditorState = {
    pages: [sheet('p0'), sheet('p1', { sourceId: 'rev-1', revisionOf: 'original' })],
    redactions: [{ id: 'x1', pageId: 'p0', x: 20, y: 400, width: 100, height: 20, fill: 'black' }],
    overlays: [],
  }
  expect(foilItems(state)).toEqual([
    expect.objectContaining({ kind: 'redaction', pageIndex: 0, title: 'Schwärzung vorgemerkt', detail: 'Seite 1', target: { type: 'redaction', id: 'x1' }, at: { x: 20, y: 420 } }),
    expect.objectContaining({ kind: 'retext', pageIndex: 1, title: 'Originaltext geändert', detail: 'Seite 2', target: { type: 'page', id: 'p1' } }),
  ])
})

const field = (extra: Partial<FoilField>): FoilField =>
  ({ key: 'k', label: 'Name des Mieters', kind: 'text', value: '', pageIndex: 0, x: 100, y: 50, ...extra })

test('a form field counts once it holds something other than what the PDF brought', () => {
  const state: EditorState = {
    pages: [sheet('p0')], overlays: [],
    formValues: { name: 'Max Mustermann', same: 'alt', box: true, radio: 'ja' },
  }
  const widgets = [
    field({ key: 'name' }),
    field({ key: 'same', value: 'alt', label: 'Unverändert' }),
    field({ key: 'box', kind: 'checkbox', value: false, label: 'Einverstanden', y: 100 }),
    field({ key: 'radio', kind: 'radio', label: 'Haustiere', y: 200 }), field({ key: 'radio', kind: 'radio', label: 'Haustiere', y: 220 }),
  ]
  expect(foilItems(state, widgets).map(item => [item.kind, item.title, item.detail, item.at])).toEqual([
    ['field', '„Name des Mieters“ ausgefüllt', 'Seite 1 · Max Mustermann', { x: 100, y: 750 }],
    ['field', '„Einverstanden“ ausgefüllt', 'Seite 1 · angekreuzt', { x: 100, y: 700 }],
    ['field', '„Haustiere“ ausgefüllt', 'Seite 1 · ja', { x: 100, y: 600 }],
  ])
})

const items = (...kinds: FoilKind[]) => kinds.map((kind, index) =>
  ({ key: String(index), kind, pageIndex: 0, at: { x: 0, y: 0 }, title: '', detail: '', target: { type: 'page', id: 'p' } }) as FoilItem)

test('the export summary counts each kind once, in words that fit the number', () => {
  expect(foilSummary(items('comment', 'retext', 'ink', 'field'))).toBe('1 Feld ausgefüllt · 1 Zeichnung · 1 Kommentar · 1 Originaltext geändert')
  expect(foilSummary(items('field', 'field', 'textbox', 'textbox', 'textbox', 'ink', 'ink', 'stamp', 'stamp', 'image', 'image', 'symbol', 'symbol')))
    .toBe('2 Felder ausgefüllt · 3 Textfelder · 2 Zeichnungen · 2 Symbole · 2 Bilder · 2 Stempel')
  expect(foilSummary(items('shape', 'marker', 'marker', 'label', 'redaction', 'redaction', 'retext', 'retext')))
    .toBe('2 Originaltexte geändert · 1 Form · 2 Markierungen · 1 Seitenbeschriftung · 2 Schwärzungen vorgemerkt')
  expect(foilSummary([])).toBe('')
})

test('an open paragraph change is on the foil as „offen“ with its text (the reason stands at the paragraph), and counts as nothing for the export', () => {
  const open = draftFoilItem({ key: 'k', pageIndex: 1, at: { x: 50, y: 700 }, text: 'Die Miete beträgt 870 Euro monatlich zuzüglich Nebenkosten.', status: { kind: 'open' } })
  expect(open).toMatchObject({ kind: 'draft', title: 'Originaltext · offen', target: { type: 'draft', key: 'k' } })
  expect(open.detail).toBe('Seite 2 · „Die Miete beträgt 870 Euro monatlich zu…“')
  expect(draftFoilItem({ key: 'k', pageIndex: 0, at: { x: 0, y: 0 }, text: 'x', status: { kind: 'checking' } }).title).toBe('Originaltext · wird geprüft')
  expect(foilSummary([open])).toBe('')
})

test('a paragraph being typed is on the foil too, and open changes are named as not exported', () => {
  const typing = draftFoilItem({ key: 'k', pageIndex: 0, at: { x: 0, y: 0 }, text: 'Neuer Text', status: { kind: 'editing' } })
  expect(typing).toMatchObject({ kind: 'draft', title: 'Originaltext · wird geändert', detail: 'Seite 1 · „Neuer Text“' })
  expect(openDraftsNote(0)).toBe('')
  expect(openDraftsNote(1)).toBe('1 offene Änderung aus „Text ändern“ ist noch nicht in der PDF und kommt nicht in den Export.')
  expect(openDraftsNote(3)).toMatch(/^3 offene Änderungen .* kommen nicht in den Export\.$/)
})

test('every kind of shape has a German name for screen readers and the foil', () => {
  expect((['rect', 'ellipse', 'line', 'arrow', 'marker', 'signature'] as const).map(shapeName))
    .toEqual(['Rechteck', 'Ellipse', 'Linie', 'Pfeil', 'Markierung', 'Unterschrift'])
})

test('text being typed names the entry before it reaches the document', () => {
  const state: EditorState = { pages: [sheet('p0')], overlays: [textbox({ pageId: 'p0', text: '' }), note('c1', 'p0', 100, '')] }
  const typed = new Map([['t1', 'Max'], ['c1', 'Bitte prüfen']])
  expect(foilItems(state, [], typed).map(item => item.title)).toEqual(['Textfeld „Max“', 'Kommentar „Bitte prüfen“'])
  expect(foilItems(state).map(item => item.title)).toEqual(['Textfeld ohne Text', 'Kommentar ohne Text'])
})

test('the rail marks how far down a page its edits lie, close ones as one mark (T25.3)', () => {
  const item = (pageIndex: number, y: number) => ({ pageIndex, at: { x: 0, y } })
  // A4 pages: an edit near the top, one in the middle, two a few points apart near the bottom; one on page 2.
  const heights = editHeights([item(0, 800), item(0, 421), item(0, 100), item(0, 96), item(1, 842)], [842, 842])
  expect(heights.get(0)).toEqual([0.05, 0.5, 0.881])
  expect(heights.get(1)).toEqual([0])
  expect(heights.has(2)).toBe(false)
})

test('an edit off the page (dragged past the edge) is marked at the edge', () => {
  expect(editHeights([{ pageIndex: 0, at: { x: 0, y: 900 } }, { pageIndex: 0, at: { x: 0, y: -20 } }], [842]).get(0)).toEqual([0, 1])
})

test('the panel filters by kind of edit: text, signature, drawing, shape, redaction, comment (T26.14, T28.3)', () => {
  const list = items('textbox', 'field', 'retext', 'draft', 'ink', 'signature', 'shape', 'image', 'stamp', 'marker', 'redaction', 'comment', 'symbol', 'label')
  expect(foilFilters(list)).toEqual([
    { category: 'text', label: 'Text', count: 6 },
    { category: 'signature', label: 'Unterschrift', count: 1 },
    { category: 'drawing', label: 'Zeichnung', count: 1 },
    { category: 'shape', label: 'Form', count: 4 },
    { category: 'redaction', label: 'Schwärzung', count: 1 },
    { category: 'comment', label: 'Kommentar', count: 1 },
  ])
  expect(filterFoil(list, 'signature').map(item => item.kind)).toEqual(['signature'])
  expect(filterFoil(list, 'drawing').map(item => item.kind)).toEqual(['ink'])
  expect(filterFoil(list, 'all')).toBe(list)
})

test('a filter is offered only where it can narrow the list', () => {
  expect(foilFilters(items('textbox', 'field'))).toEqual([])
  expect(foilFilters([])).toEqual([])
  expect(foilFilters(items('comment', 'textbox')).map(option => option.category)).toEqual(['text', 'comment'])
})

test('redacted pages count as redactions', () => {
  const redacted = items('redaction')
  expect(foilFilters(items('textbox'), redacted).map(option => [option.category, option.count])).toEqual([['text', 1], ['redaction', 1]])
})

test('a filter whose last entry went shows everything again', () => {
  expect(shownFilter('comment', foilFilters(items('textbox', 'comment')))).toBe('comment')
  expect(shownFilter('comment', foilFilters(items('textbox', 'redaction')))).toBe('all')
  expect(shownFilter('text', foilFilters(items('textbox')))).toBe('all')
})

test('a free line and a signature never share a filter: drawings get their own only when there are some (T28.3)', () => {
  expect(foilFilters(items('ink', 'textbox')).map(option => option.label)).toEqual(['Text', 'Zeichnung'])
  expect(foilFilters(items('signature', 'textbox')).map(option => option.label)).toEqual(['Text', 'Unterschrift'])
  expect(foilFilters(items('ink', 'signature')).map(option => [option.label, option.count])).toEqual([['Unterschrift', 1], ['Zeichnung', 1]])
  expect(foilSummary(items('ink', 'signature'))).toBe('1 Unterschrift · 1 Zeichnung')
})

test('in English the foil names the same edits with the same values', () => {
  const state: EditorState = { pages: [sheet('p0')], overlays: [textbox({ pageId: 'p0' })] }
  setLocale('en')
  try {
    expect(foilItems(state).map(item => [item.title, item.detail])).toEqual([['Text box “Max Mustermann”', 'Page 1']])
    expect(foilSummary(items('field', 'comment', 'comment'))).toBe('1 field filled in · 2 comments')
    expect(openDraftsNote(2)).toMatch(/^2 open changes from “Edit text”/)
  } finally {
    setLocale('de')
  }
})

test('a checkbox, made or of the form, is marked as one, so the list does not show it like a text field', async () => {
  const { makeField } = await import('../../src/core/formFields/fields')
  const box = makeField({ field: 'checkbox', pageId: 'p0', x: 10, y: 10, width: 12, height: 12, name: 'Mitglied' })
  const line = makeField({ field: 'text', pageId: 'p0', x: 10, y: 100, width: 150, height: 18, name: 'Name' })
  const native: FoilField[] = [{ key: 'ja', label: 'ja', kind: 'checkbox', pageIndex: 0, x: 10, y: 300, value: false }, { key: 'n', label: 'Ort', kind: 'text', pageIndex: 0, x: 10, y: 400, value: '' }]
  const items = listFoil({ pages: [sheet('p0')], overlays: [box, line], formValues: { ja: true, n: 'Tübingen' } }, native)
  expect(items.map(item => [item.target.type === 'field' ? item.target.key : item.key === box.id ? 'box' : 'line', item.checkbox ?? false]).sort())
    .toEqual([['box', true], ['ja', true], ['line', false], ['n', false]])
})

test('a jump from the list: one edit chosen, a drawing as a whole, a watermark not on the page', () => {
  const state: EditorState = { pages: [sheet('p0')], overlays: [
    textbox({ id: 't', pageId: 'p0' }),
    { id: 's1', pageId: 'p0', points: [{ x: 10, y: 10 }, { x: 20, y: 10 }], color: '#000', width: 2 } as Stroke,
    { id: 's2', pageId: 'p0', points: [{ x: 10, y: 14 }, { x: 20, y: 14 }], color: '#000', width: 2 } as Stroke,
  ], redactions: [{ id: 'r', pageId: 'p0', x: 0, y: 0, width: 5, height: 5, fill: 'black' }] }
  const items = listFoil(state)
  const entry = (id: string) => foilEntryOf(items, id)!
  expect(foilJump(entry('t'))).toEqual({ select: 't', drawing: null, what: 'other' })
  expect(foilJump(entry('r'))).toEqual({ select: 'r', drawing: null, what: 'other' })
  const ink = entry('s2')
  expect(ink).toBe(entry('s1'))
  expect(foilJump(ink)).toEqual({ select: null, drawing: ['s1', 's2'], what: 'ink' })
  expect(foilRemoves(ink)).toEqual(['s1', 's2'])
  expect(foilRemoves(entry('r'))).toEqual(['r'])
  expect(inkBoundsOn(items, 0)).toEqual([ink.bounds])
  expect(inkBoundsOn(items, 1)).toEqual([])
  expect(foilEntryOf(items, 'none')).toBeUndefined()
  const watermark: FoilItem = { ...items[0], kind: 'watermark' }
  expect(foilJump(watermark).select).toBeNull()
  expect(foilRemoves({ ...items[0], target: { type: 'page', id: 'p0' } })).toBeNull()
})
