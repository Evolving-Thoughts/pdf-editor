import { expect, test } from 'vitest'
import { editAreas, limitsWithEdits, pageLockSummary, paragraphBoxes, paragraphLock } from '../../src/core/sourceText/paragraphLocks'
import { sourceRevisions, sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { EditorState, Overlay } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { Box } from '../../src/core/sourceText/space'
import type { BlockLimits } from '../../src/core/sourceText/inlineLayout'

const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
const other: DocumentPage = { ...page, id: 'q', name: '2' }
const state = (overlays: Overlay[] = [], extra: Partial<EditorState> = {}, first: Partial<DocumentPage> = {}): EditorState =>
  ({ overlays, pages: [{ ...page, ...first }, other], pageSources: [], ...extra })
/** A paragraph from x 50 to 300 between two heights (page space, y up). */
const para = (bottom: number, top: number): Box => ({ left: 50, right: 300, bottom, top })
const comment = (x: number, y: number, pageId = 'p'): Overlay => ({ kind: 'comment', id: `c${x}${y}`, pageId, x, y, note: 'Hier', createdAt: 0 })

test('only the paragraph an edit lies on is locked, the others stay free', () => {
  const areas = editAreas(state([comment(100, 712)]), 'p')
  expect(paragraphLock(areas, para(690, 712))).toMatchObject({
    kinds: ['comment'], tag: 'Kommentar darauf',
    text: 'Diesen Absatz kannst du nicht ändern, weil ein Kommentar darauf liegt.',
  })
  expect(paragraphLock(areas, para(500, 520))).toBeNull()
})

test('an edit on another page locks nothing here', () => {
  expect(editAreas(state([comment(100, 712, 'q')]), 'p')).toEqual([])
})

test('the visible page box is the origin of edits: they are moved into source space', () => {
  const areas = editAreas(state([comment(100, 712)], {}, { box: { x: 30, y: 40, width: 595, height: 842 } }), 'p')
  expect(areas[0].box).toEqual({ left: 130, right: 150, bottom: 732, top: 752 })
  expect(paragraphLock(areas, para(690, 712))).toBeNull()
  expect(paragraphLock(areas, para(730, 750))).not.toBeNull()
})

test('textboxes, drawings, shapes, images, stamps and signatures cover their own area', () => {
  const overlays: Overlay[] = [
    { id: 't', pageId: 'p', x: 60, y: 600, text: 'Name\nStraße 1', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false },
    { id: 's', pageId: 'p', points: [{ x: 60, y: 400 }, { x: 120, y: 410 }], color: '#111111', width: 2 },
    { kind: 'shape', shape: 'rect', id: 'r', pageId: 'p', x: 60, y: 300, width: 40, height: 20, rotation: 0, fill: null, strokeColor: '#000000', strokeWidth: 2 },
    { kind: 'image', id: 'i', pageId: 'p', x: 60, y: 200, width: 40, height: 20, lockAspectRatio: true, name: 'Stempel: Erledigt', pixelWidth: 4, pixelHeight: 2, dataUrl: 'data:' },
    { kind: 'shape', shape: 'signature', id: 'u', pageId: 'p', x: 60, y: 100, width: 80, height: 30, rotation: 0, fill: null, strokeColor: '#000000', strokeWidth: 1, signature: { kind: 'strokes', strokes: [] } },
  ]
  const areas = editAreas(state(overlays), 'p')
  expect(paragraphLock(areas, para(605, 615))?.tag).toBe('Textfeld darauf')
  // Two lines of 10 pt: the second baseline is 12 pt lower.
  expect(paragraphLock(areas, para(586, 590))?.tag).toBe('Textfeld darauf')
  expect(paragraphLock(areas, para(560, 570))).toBeNull()
  expect(paragraphLock(areas, para(402, 404))?.tag).toBe('Zeichnung darauf')
  expect(paragraphLock(areas, para(305, 310))?.tag).toBe('Form darauf')
  expect(paragraphLock(areas, para(205, 210))?.tag).toBe('Stempel darauf')
  expect(paragraphLock(areas, para(110, 120))?.text).toBe('Diesen Absatz kannst du nicht ändern, weil eine Unterschrift darauf liegt.')
  expect(paragraphLock(areas, para(250, 260))).toBeNull()
})

test('a pending redaction locks the paragraphs it touches, with its own reason', () => {
  const marks = [{ id: 'm', pageId: 'p', x: 40, y: 695, width: 100, height: 10, fill: 'black' as const }, { id: 'n', pageId: 'q', x: 0, y: 0, width: 595, height: 842, fill: 'black' as const }]
  const areas = editAreas(state([], { redactions: marks }), 'p')
  const lock = paragraphLock(areas, para(690, 712))
  expect(lock).toMatchObject({ kinds: ['redaction'], tag: 'Schwärzung vorgemerkt', text: 'Diesen Absatz kannst du nicht ändern, weil darauf eine Schwärzung vorgemerkt ist.' })
  expect(lock?.why).toMatch(/Vormerkung/)
  expect(paragraphLock(areas, para(500, 520))).toBeNull()
})

test('several edits on one paragraph are counted and named', () => {
  const two = editAreas(state([comment(100, 712), comment(200, 712)]), 'p')
  expect(paragraphLock(two, para(690, 712))).toMatchObject({ tag: '2 Kommentare darauf', text: 'Diesen Absatz kannst du nicht ändern, weil 2 Kommentare darauf liegen.' })
  const mixed = editAreas(state([comment(100, 712), { id: 't', pageId: 'p', x: 200, y: 700, text: 'x', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }]), 'p')
  expect(paragraphLock(mixed, para(690, 712))).toMatchObject({ tag: '2 Ergänzungen darauf', text: 'Diesen Absatz kannst du nicht ändern, weil 2 Ergänzungen darauf liegen (Kommentar und Textfeld).' })
  expect(paragraphLock(mixed, para(690, 712), 'Diese Textstelle')?.text).toMatch(/^Diese Textstelle kannst du nicht ändern/)
})

test('the page summary says whether some or all paragraphs are locked', () => {
  const areas = editAreas(state([comment(100, 712)]), 'p')
  expect(pageLockSummary(areas, [para(690, 712), para(500, 520)])).toEqual({ locked: 1, total: 2 })
  expect(pageLockSummary(areas, [para(690, 712)])).toEqual({ locked: 1, total: 1 })
  expect(pageLockSummary([], [para(690, 712)])).toEqual({ locked: 0, total: 1 })
})

test('growth stops before an edit below the paragraph: it is an obstacle and the room shrinks', () => {
  const limits: BlockLimits = { room: 10, pinned: [], slots: [para(690, 712)], space: { limits: [{ left: 0, right: 595, bottom: 0, top: 842 }], leading: 20, bandBottom: -3, bandTop: 10, others: [] } }
  const block = { lastBaseline: 693, leading: 20, left: 50, right: 300 }
  // A comment pin 40 pt below: its top is at 650, the next baselines are 673, 653, …
  const areas = editAreas(state([comment(100, 650)]), 'p')
  const next = limitsWithEdits(limits, block, areas)
  expect(next.space.others).toEqual([areas[0].box])
  expect(next.room).toBe(1)
  // Beside the paragraph (not below it) or nothing at all: the room stays.
  expect(limitsWithEdits(limits, block, editAreas(state([comment(400, 650)]), 'p')).room).toBe(10)
  expect(limitsWithEdits(limits, block, [])).toBe(limits)
})

test('edits on a page no longer refuse the whole page; a redacted page still does', () => {
  expect(sourceTextRefusal(state([comment(100, 712)]), 'p')).toBeNull()
  expect(sourceTextRefusal(state([], { redactions: [{ id: 'm', pageId: 'p', x: 0, y: 0, width: 5, height: 5, fill: 'black' }] }), 'p')).toBeNull()
  expect(sourceTextRefusal(state([], {}, { redacted: true }), 'p')).toMatchObject({ reason: 'redacted', text: 'Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie geschwärzt wurde.' })
})

test('a revision on a page with edits must say what it touched, and must not touch an edit', () => {
  const s = state([comment(100, 712)]), bytes = new ArrayBuffer(4)
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes }])).toThrow(/welche Stelle/)
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes, touched: [para(500, 520), para(480, 520)] }])).not.toThrow()
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes, touched: [para(500, 520), para(500, 700)] }])).toThrow('Diesen Absatz kannst du nicht ändern, weil ein Kommentar darauf liegt.')
  // Without edits on the page nothing more is needed than before.
  expect(() => sourceRevisions(state(), [{ pageId: 'p', bytes }])).not.toThrow()
})

test('an analysis gives one box per paragraph and per single text fragment', () => {
  const run = (id: string, baseline: number, groupId?: string) => ({ id, pageIndex: 0, text: 'abc', fontName: 'F', fontSize: 10, x: 50, baseline, width: 30, selection: { characters: [], groupId } })
  const boxes = paragraphBoxes({
    blocks: [{ id: 'g', slots: [{ left: 50, right: 200, bottom: 697, top: 710 }, { left: 50, right: 180, bottom: 677, top: 690 }] }],
    runs: [run('a', 700, 'g'), run('b', 680, 'g'), run('f', 500), { ...run('x', 400), selection: undefined }],
  })
  expect(boxes).toEqual([
    { id: 'g', fragment: false, box: { left: 50, right: 200, bottom: 677, top: 710 } },
    { id: 'f', fragment: true, box: { left: 50, right: 80, bottom: 497.5, top: 509.5 } },
  ])
})
