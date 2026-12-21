import { expect, test } from 'vitest'
import { besideParagraph, editAreas, editName, editsNamed, freeByMoving, limitsWithEdits, LOCK_MARGIN, lockArea, pageLockSummary, paragraphBoxes, paragraphLock, pushBlockers } from '../../src/core/sourceText/paragraphLocks'
import { areaOf } from '../../src/core/objectGeometry'
import type { PageRect } from '../../src/core/rects'
import { EditorStore } from '../../src/core/editorStore'
const createEditorStore = (s: EditorState) => { const store = new EditorStore(); store.restore(s); return store }
import { sourceRevisions, sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { EditorState, Overlay } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import type { Box } from '../../src/core/sourceText/space'
import type { BlockLimits } from '../../src/core/sourceText/inlineLayout'
import { say, setLocale } from '../../src/i18n'

/** The lock as people read it. */
const lockOf = (...args: Parameters<typeof paragraphLock>) => {
  const lock = paragraphLock(...args)
  return lock && { ...lock, tag: say(lock.tag), text: say(lock.text), why: say(lock.why) }
}
const named = (areas: Parameters<typeof editsNamed>[0]) => { const result = editsNamed(areas); return { ...result, text: say(result.text) } }

const page: DocumentPage = { id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0 }
const other: DocumentPage = { ...page, id: 'q', name: '2' }
const state = (overlays: Overlay[] = [], extra: Partial<EditorState> = {}, first: Partial<DocumentPage> = {}): EditorState =>
  ({ overlays, pages: [{ ...page, ...first }, other], pageSources: [], ...extra })
/** A paragraph from x 50 to 300 between two heights (page space, y up). */
const para = (bottom: number, top: number): Box => ({ left: 50, right: 300, bottom, top })
/** An area with the lock's margin around it. */
const grown = (box: PageRect): PageRect =>
  ({ left: box.left - LOCK_MARGIN, right: box.right + LOCK_MARGIN, bottom: box.bottom - LOCK_MARGIN, top: box.top + LOCK_MARGIN })
const comment = (x: number, y: number, pageId = 'p'): Overlay => ({ kind: 'comment', id: `c${x}${y}`, pageId, x, y, note: 'Hier', createdAt: 0 })

test('only the paragraph an edit lies on is locked, the others stay free', () => {
  const areas = editAreas(state([comment(100, 712)]), 'p')
  expect(lockOf(areas, para(690, 712))).toMatchObject({
    kinds: ['comment'], tag: 'Kommentar #1 darauf',
    text: 'Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Hier“ darauf liegt.',
  })
  expect(lockOf(areas, para(500, 520))).toBeNull()
})

test('an edit on another page locks nothing here', () => {
  expect(editAreas(state([comment(100, 712, 'q')]), 'p')).toEqual([])
})

test('the visible page box is the origin of edits: they are moved into source space', () => {
  const areas = editAreas(state([comment(100, 712)], {}, { box: { x: 30, y: 40, width: 595, height: 842 } }), 'p')
  expect(areas[0].box).toEqual(grown({ left: 130, right: 150, bottom: 732, top: 752 }))
  expect(lockOf(areas, para(690, 712))).toBeNull()
  expect(lockOf(areas, para(730, 750))).not.toBeNull()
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
  expect(lockOf(areas, para(605, 615))?.tag).toBe('Textfeld darauf')
  // Two lines of 10 pt: the second baseline is 12 pt lower.
  expect(lockOf(areas, para(586, 590))?.tag).toBe('Textfeld darauf')
  expect(lockOf(areas, para(560, 570))).toBeNull()
  expect(lockOf(areas, para(402, 404))?.tag).toBe('Zeichnung darauf')
  expect(lockOf(areas, para(305, 310))?.tag).toBe('Form darauf')
  expect(lockOf(areas, para(205, 210))?.tag).toBe('Stempel darauf')
  expect(lockOf(areas, para(110, 120))?.text).toBe('Diesen Absatz kannst du nicht ändern, weil eine Unterschrift darauf liegt.')
  expect(lockOf(areas, para(605, 615))?.text).toBe('Diesen Absatz kannst du nicht ändern, weil das Textfeld „Name“ darauf liegt.')
  expect(lockOf(areas, para(205, 210))?.text).toBe('Diesen Absatz kannst du nicht ändern, weil der Stempel „Erledigt“ darauf liegt.')
  expect(lockOf(areas, para(250, 260))).toBeNull()
})

test('a pending redaction locks the paragraphs it touches, with its own reason', () => {
  const marks = [{ id: 'm', pageId: 'p', x: 40, y: 695, width: 100, height: 10, fill: 'black' as const }, { id: 'n', pageId: 'q', x: 0, y: 0, width: 595, height: 842, fill: 'black' as const }]
  const areas = editAreas(state([], { redactions: marks }), 'p')
  const lock = lockOf(areas, para(690, 712))
  expect(lock).toMatchObject({ kinds: ['redaction'], tag: 'Schwärzung vorgemerkt', text: 'Diesen Absatz kannst du nicht ändern, weil darauf eine Schwärzung vorgemerkt ist.' })
  expect(lock?.why).toMatch(/Vormerkung/)
  expect(lockOf(areas, para(500, 520))).toBeNull()
})

test('several edits on one paragraph are counted and named', () => {
  const two = editAreas(state([comment(100, 712), comment(200, 712)]), 'p')
  expect(lockOf(two, para(690, 712))).toMatchObject({ tag: '2 Kommentare darauf', text: 'Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Hier“ und Kommentar #2 „Hier“ darauf liegen.' })
  const mixed = editAreas(state([comment(100, 712), { id: 't', pageId: 'p', x: 200, y: 700, text: 'x', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }]), 'p')
  expect(lockOf(mixed, para(690, 712))).toMatchObject({ tag: '2 Ergänzungen darauf', text: 'Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Hier“ und das Textfeld „x“ darauf liegen.' })
  const three = editAreas(state([comment(100, 712), comment(200, 712), comment(250, 712)]), 'p')
  expect(lockOf(three, para(690, 712))?.text).toBe('Diesen Absatz kannst du nicht ändern, weil 3 Kommentare (#1, #2 und #3) darauf liegen.')
  expect(lockOf(mixed, para(690, 712), true)?.text).toMatch(/^Diese Textstelle kannst du nicht ändern/)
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
  expect(next.space.others).toEqual([])
  expect(next.space.edits).toEqual([{ box: areas[0].box, name: areas[0].name }])
  expect(next.room).toBe(1)
  // Beside the paragraph (not below it) or nothing at all: the room stays.
  expect(limitsWithEdits(limits, block, editAreas(state([comment(400, 650)]), 'p')).room).toBe(10)
  expect(limitsWithEdits(limits, block, [])).toBe(limits)
})

test('edits on a page no longer refuse the whole page; a page redacted as an image still does', () => {
  expect(sourceTextRefusal(state([comment(100, 712)]), 'p')).toBeNull()
  expect(sourceTextRefusal(state([], { redactions: [{ id: 'm', pageId: 'p', x: 0, y: 0, width: 5, height: 5, fill: 'black' }] }), 'p')).toBeNull()
  const refusal = sourceTextRefusal(state([], {}, { redacted: true }), 'p')
  expect(refusal?.reason).toBe('redacted')
  expect(say(refusal!.text)).toBe('Auf dieser Seite kannst du den Originaltext nicht ändern, weil sie als Bild geschwärzt wurde.')
})

test('a revision on a page with edits must say what it touched, and must not touch an edit', () => {
  const s = state([comment(100, 712)]), bytes = new ArrayBuffer(4)
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes }])).toThrow(/welche Stelle/)
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes, touched: [para(500, 520), para(480, 520)] }])).not.toThrow()
  expect(() => sourceRevisions(s, [{ pageId: 'p', bytes, touched: [para(500, 520), para(500, 700)] }])).toThrow('Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Hier“ darauf liegt.')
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

test('a lock names which edits lie on the paragraph, comments by the number their pin shows', () => {
  const s = state([comment(100, 400, 'q'), { ...comment(100, 712), note: 'Bitte prüfen, ob der Betrag wirklich stimmt' }, comment(400, 300)])
  const lock = lockOf(editAreas(s, 'p'), para(690, 712))!
  // Comments are numbered in reading order across the document: the one on page 2 comes later.
  expect(lock.blockers.map(area => area.id)).toEqual(['c100712'])
  expect(lock.blockers[0].name).toEqual({ kind: 'comment', number: 1, excerpt: 'Bitte prüfen, ob der Be…' })
  expect(say(editName(lock.blockers[0]))).toBe('Kommentar #1')
  expect(lock.text).toBe('Diesen Absatz kannst du nicht ändern, weil Kommentar #1 „Bitte prüfen, ob der Be…“ darauf liegt.')
  const empty = lockOf(editAreas(state([{ ...comment(100, 712), note: ' ' }]), 'p'), para(690, 712))!
  expect(empty.text).toBe('Diesen Absatz kannst du nicht ändern, weil Kommentar #1 darauf liegt.')
  const marks = [{ id: 'm', pageId: 'p', x: 40, y: 695, width: 100, height: 10, fill: 'black' as const }]
  expect(say(editName(lockOf(editAreas(state([], { redactions: marks }), 'p'), para(690, 712))!.blockers[0]))).toBe('Schwärzung')
})

test('edits are named in one sentence part: one, two, or counted', () => {
  const areas = editAreas(state([comment(100, 712), { id: 't', pageId: 'p', x: 200, y: 700, text: 'Max', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }, comment(300, 712)]), 'p')
  expect(named(areas.slice(0, 1))).toEqual({ text: 'Kommentar #1 „Hier“', many: false })
  expect(named(areas.slice(0, 2))).toEqual({ text: 'Kommentar #1 „Hier“ und das Textfeld „Max“', many: true })
  expect(named(areas)).toEqual({ text: '3 Ergänzungen', many: true })
})

test('in English the lock reads as its own sentences, not German parts put together', () => {
  const areas = editAreas(state([comment(100, 712), { id: 't', pageId: 'p', x: 200, y: 700, text: 'Max', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }]), 'p')
  const marks = [{ id: 'm', pageId: 'p', x: 40, y: 695, width: 100, height: 10, fill: 'black' as const }]
  try {
    setLocale('en')
    expect(lockOf(areas.slice(0, 1), para(690, 712))).toMatchObject({ tag: 'Comment #1 on it', text: 'You cannot change this paragraph because comment #1 “Hier” lies on it.' })
    expect(lockOf(areas, para(690, 712), true)?.text).toBe('You cannot change this piece of text because comment #1 “Hier” and the text box “Max” lie on it.')
    expect(lockOf(editAreas(state([], { redactions: marks }), 'p'), para(690, 712))).toMatchObject({ tag: 'Redaction pending', text: 'You cannot change this paragraph because a redaction is pending on it.' })
  } finally { setLocale('de') }
})

/** Paragraph from x 50 to 300, y 690–712, on a page with text from x 50 to 545 below it. */
const free = { box: para(690, 712), page: { left: 0, right: 595, bottom: 0, top: 842 } }

test('a place beside the paragraph: right of it at its top, inside the page, clear of text and edits', () => {
  const at = besideParagraph(free.box, free.page, [])!
  expect(at.left).toBeGreaterThan(300 + 1)
  expect(at.top).toBe(712)
  // Text right of the paragraph: the pin goes to its left margin instead.
  const right = { left: 310, right: 545, bottom: 680, top: 720 }
  const left = besideParagraph(free.box, free.page, [right])!
  expect(left.left + 20).toBeLessThan(50 - 1)
  expect(left.left).toBeGreaterThanOrEqual(0)
  // Nowhere beside it: no place.
  expect(besideParagraph({ ...free.box, left: 5, right: 590 }, free.page, [])).toBeNull()
  // Below the top line: slides down along the paragraph when the top is taken.
  const corner = { left: 305, right: 340, bottom: 700, top: 720 }
  const lower = besideParagraph(free.box, free.page, [corner])!
  expect(lower.top - 20).toBeGreaterThanOrEqual(free.box.bottom - 20)
  expect(lower.top).toBeLessThanOrEqual(700 - 1)
})

test('moving the comments beside the paragraph is one undoable command, and then nothing locks it', () => {
  const store = createEditorStore(state([{ ...comment(100, 712), note: 'Bitte prüfen' }, comment(400, 300)]))
  const lock = lockOf(editAreas(store.state, 'p'), para(690, 712))!
  const command = freeByMoving(store.state, 'p', lock.blockers, para(690, 712), [])!
  expect(command).not.toBeNull()
  store.dispatch(command)
  expect(lockOf(editAreas(store.state, 'p'), para(690, 712))).toBeNull()
  const moved = store.state.overlays.find(o => o.id === 'c100712') as Extract<Overlay, { kind: 'comment' }>
  expect(moved.note).toBe('Bitte prüfen')
  expect(moved.x).toBeGreaterThan(300)
  store.undo()
  expect(lockOf(editAreas(store.state, 'p'), para(690, 712))).not.toBeNull()
})

test('only comments can be moved aside, and only when each finds a place', () => {
  const tb: Overlay = { id: 't', pageId: 'p', x: 60, y: 700, text: 'x', font: 'helvetica', fontSize: 10, bold: false, italic: false, underline: false }
  const s = state([tb])
  expect(freeByMoving(s, 'p', lockOf(editAreas(s, 'p'), para(690, 712))!.blockers, para(690, 712), [])).toBeNull()
  const c = state([comment(100, 712)])
  expect(freeByMoving(c, 'p', lockOf(editAreas(c, 'p'), para(690, 712))!.blockers, para(690, 712), [{ left: 0, right: 595, bottom: 0, top: 842 }])).toBeNull()
})

test('the moved pin respects the page box origin (source space → shown page)', () => {
  const s = state([comment(100, 712)], {}, { box: { x: 30, y: 40, width: 595, height: 842 } })
  const box = { left: 130, right: 300, bottom: 730, top: 752 }
  const store = createEditorStore(s)
  store.dispatch(freeByMoving(s, 'p', lockOf(editAreas(s, 'p'), box)!.blockers, box, [])!)
  const area = editAreas(store.state, 'p')[0].box
  expect(area.left).toBeGreaterThan(300)
  expect(area.right).toBeLessThanOrEqual(30 + 595)
})

test('push blockers: the edits that alone keep the paragraphs below from moving', () => {
  const areas = editAreas(state([comment(100, 712), comment(100, 300)]), 'p')
  expect(pushBlockers(areas, subset => subset.some(area => area.id === 'c100300')).map(area => area.id)).toEqual(['c100300'])
  expect(pushBlockers(areas, () => false)).toEqual([])
})

test('a signature over the first of two paragraphs locks only that one, though its edge reaches the band of the next (T28.4)', () => {
  // The critique: lines of 11 pt Helvetica 16 pt apart, baselines 708 … 676 and 660 … 628; the full-font band reaches 0.931
  // of the size above a baseline and 0.225 below. The signature, centred on (150, 690), is 170 × 40 pt.
  const band = (first: number, last: number): Box => ({ left: 70, right: 520, bottom: last - 0.225 * 11, top: first + 0.931 * 11 })
  const signature: Overlay = { kind: 'shape', shape: 'signature', id: 'u', pageId: 'p', x: 65, y: 670, width: 170, height: 40, rotation: 0, fill: null, strokeColor: '#1f3c8a', strokeWidth: 1.3, signature: { kind: 'strokes', strokes: [] } }
  const areas = editAreas(state([signature]), 'p')
  expect(lockOf(areas, band(708, 676))?.tag).toBe('Unterschrift darauf')
  expect(lockOf(areas, band(660, 628))).toBeNull()
  expect(pageLockSummary(areas, [band(708, 676), band(660, 628)])).toEqual({ locked: 1, total: 2 })
})

test('a signature’s box already holds its line width: its area is that box, not wider (T28.4)', () => {
  const signature: Overlay = { kind: 'shape', shape: 'signature', id: 'u', pageId: 'p', x: 65, y: 670, width: 170, height: 40, rotation: 0, fill: null, strokeColor: '#1f3c8a', strokeWidth: 1.3, signature: { kind: 'strokes', strokes: [] } }
  expect(editAreas(state([signature]), 'p')[0].box).toEqual(grown({ left: 65, right: 235, bottom: 670, top: 710 }))
  // A drawn rectangle's stroke lies on its edge, half of it outside.
  const rect: Overlay = { kind: 'shape', shape: 'rect', id: 'r', pageId: 'p', x: 60, y: 300, width: 40, height: 20, rotation: 0, fill: null, strokeColor: '#000000', strokeWidth: 2 }
  expect(editAreas(state([rect]), 'p')[0].box).toEqual(grown({ left: 59, right: 101, bottom: 299, top: 321 }))
})

test('an edit locks a paragraph only where it reaches more than a small tolerance into it (T28.4)', () => {
  const box = (bottom: number, top: number, left = 100, right = 200): Overlay => ({ kind: 'shape', shape: 'rect', id: `r${bottom}${left}`, pageId: 'p', x: left, y: bottom, width: right - left, height: top - bottom, rotation: 0, fill: '#ffff00', strokeColor: null, strokeWidth: 0 })
  const paragraph = para(690, 712)
  // Reaching 1.5 pt into the band from above, from below or from the side: not covered.
  expect(lockOf(editAreas(state([box(710.5, 740)]), 'p'), paragraph)).toBeNull()
  expect(lockOf(editAreas(state([box(660, 691.5)]), 'p'), paragraph)).toBeNull()
  expect(lockOf(editAreas(state([box(695, 705, 298.5, 340)]), 'p'), paragraph)).toBeNull()
  // 3 pt into it: covered.
  expect(lockOf(editAreas(state([box(709, 740)]), 'p'), paragraph)).not.toBeNull()
  // A thin line across the middle of the paragraph covers it, however thin.
  expect(lockOf(editAreas(state([box(700, 700.5)]), 'p'), paragraph)).not.toBeNull()
})

test('the lock is at least as large as the area, for every kind and turned ones too (E3)', () => {
  const overlays: Overlay[] = [
    comment(100, 712),
    { id: 't', pageId: 'p', x: 60, y: 600, text: 'Name\nStraße 1', font: 'helvetica', fontSize: 10, bold: true, italic: false, underline: false, rotation: 30 },
    { id: 's', pageId: 'p', points: [{ x: 60, y: 400 }, { x: 120, y: 410 }], color: '#111111', width: 2 },
    { kind: 'shape', shape: 'rect', id: 'r', pageId: 'p', x: 60, y: 300, width: 40, height: 20, rotation: 45, fill: null, strokeColor: '#000000', strokeWidth: 2 },
    { kind: 'image', id: 'i', pageId: 'p', x: 60, y: 200, width: 40, height: 20, rotation: 120, lockAspectRatio: true, name: 'Bild', pixelWidth: 4, pixelHeight: 2, dataUrl: 'data:' },
  ]
  for (const overlay of overlays) {
    const area = areaOf(overlay)!, lock = lockArea(overlay)!
    expect(LOCK_MARGIN).toBeGreaterThan(0)
    expect(lock.left).toBeLessThanOrEqual(area.left)
    expect(lock.bottom).toBeLessThanOrEqual(area.bottom)
    expect(lock.right).toBeGreaterThanOrEqual(area.right)
    expect(lock.top).toBeGreaterThanOrEqual(area.top)
  }
})
