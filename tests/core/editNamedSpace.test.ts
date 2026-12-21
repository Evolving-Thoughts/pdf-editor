// A changed line too close to an edit on the page: the sentence names the edit (Textfeld, Bild, Unterschrift, Kommentar …).
import { expect, test } from 'vitest'
import { blockedBy, type BlockSpace } from '../../src/core/sourceText/space'
import { editAreas, limitsWithEdits, type EditArea } from '../../src/core/sourceText/paragraphLocks'
import type { EditorState, Overlay } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { PageRect } from '../../src/core/rects'
import { say } from '../../src/i18n'

const PAGE: PageRect = { left: 0, right: 595, bottom: 0, top: 842 }
/** One line of a paragraph from x 60 to 300, baseline 700 (page space, y up). */
const old: PageRect = { left: 60, right: 300, bottom: 697, top: 711 }
const base: BlockSpace = { limits: [PAGE], whole: old, leading: 14, bandBottom: -3, bandTop: 11, others: [] }
const withEdits = (...edits: EditArea[]): BlockSpace => ({ ...base, edits: edits.map(({ box, name }) => ({ box, name })) })
const edit = (kind: EditArea['kind'], box: PageRect, excerpt?: string, number?: number): EditArea => ({ id: kind, kind, box, name: { kind, excerpt, number } })
/** The changed line, now reaching to x 320. */
const grown: PageRect = { ...old, right: 320 }
const why = (space: BlockSpace, rect: PageRect, before: PageRect | undefined) => { const m = blockedBy(space, rect, before); return m && say(m) }
const whyEn = (space: BlockSpace, rect: PageRect, before: PageRect | undefined) => { const m = blockedBy(space, rect, before); return m && say(m, 'en') }

const right = { left: 322, right: 400, bottom: 690, top: 715 }
test.each(([
  [edit('textbox', right, 'Name'), 'Die geänderte Zeile käme zu nah an das Textfeld „Name“.', 'The changed line would come too close to the text box “Name”.'],
  [edit('image', right, 'logo.png'), 'Die geänderte Zeile käme zu nah an das Bild „logo.png“.', 'The changed line would come too close to the image “logo.png”.'],
  [edit('signature', right), 'Die geänderte Zeile käme zu nah an eine Unterschrift.', 'The changed line would come too close to a signature.'],
  [edit('comment', right, 'Bitte prüfen', 2), 'Die geänderte Zeile käme zu nah an Kommentar #2 „Bitte prüfen“.', 'The changed line would come too close to comment #2 “Bitte prüfen”.'],
  [edit('stamp', right, 'Geprüft'), 'Die geänderte Zeile käme zu nah an den Stempel „Geprüft“.', 'The changed line would come too close to the stamp “Geprüft”.'],
  [edit('stamp', right), 'Die geänderte Zeile käme zu nah an einen Stempel.', 'The changed line would come too close to a stamp.'],
  [edit('field', right, 'plz'), 'Die geänderte Zeile käme zu nah an das Formularfeld „plz“.', 'The changed line would come too close to the form field “plz”.'],
  [edit('redaction', right), 'Die geänderte Zeile käme zu nah an eine vorgemerkte Schwärzung.', 'The changed line would come too close to a pending redaction.'],
] as [EditArea, string, string][]).map(([area, de, en]) => [area.kind, area, de, en] as const))('a changed line too close to a %s names it', (_, area, de, en) => {
  expect(why(withEdits(area), grown, old)).toBe(de)
  expect(whyEn(withEdits(area), grown, old)).toBe(en)
})

test('an edit the line already overlapped may not be reached further into, and is named', () => {
  const area = edit('textbox', { left: 295, right: 340, bottom: 700, top: 705 }, 'Name')
  expect(why(withEdits(area), grown, old)).toBe('Die geänderte Zeile würde weiter als bisher in das Textfeld „Name“ hineinragen.')
})

test('an extra line that runs into an edit below names it', () => {
  const line: PageRect = { left: 60, right: 200, bottom: 680, top: 694 }
  const area = edit('signature', { left: 60, right: 100, bottom: 670, top: 678 })
  expect(why(withEdits(area), line, undefined)).toBe('Für die zusätzliche Absatzzeile ist kein Platz, weil eine Unterschrift im Weg liegt.')
})

test('other content in the way is still said as before, and before any edit', () => {
  const text: PageRect = { left: 322, right: 400, bottom: 697, top: 711 }
  expect(why({ ...base, others: [text] }, grown, old)).toBe('Die Korrektur würde den geschützten Abstand zu benachbartem Text, Bild, Link, Formularfeld oder einer Grafik unterschreiten.')
  expect(why({ ...withEdits(edit('textbox', right, 'Name')), others: [text] }, grown, old)).toMatch(/geschützten Abstand/)
  expect(why(withEdits(edit('textbox', { left: 330, right: 400, bottom: 690, top: 715 }, 'Name')), grown, old)).toBeUndefined()
})

test('the edits of a page reach the rules with their names (limitsWithEdits)', () => {
  const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
  const box: Overlay = { id: 't', pageId: 'p', x: 322, y: 700, text: 'Name', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }
  const state: EditorState = { overlays: [box], pages: [page], pageSources: [] }
  const limits = limitsWithEdits({ room: 3, pinned: [], slots: [old], space: base }, { lastBaseline: 700, leading: 14, left: 60, right: 320 }, editAreas(state, 'p'))
  expect(why(limits.space, grown, old)).toBe('Die geänderte Zeile käme zu nah an das Textfeld „Name“.')
})
