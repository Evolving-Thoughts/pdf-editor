import { describe, expect, test } from 'vitest'
import { fileUse, markOf, OBJECTS_TYPE, ObjectClipboard, pasteContent, pastedObjects, pastedText, pasteSpot, PasteSteps, pdfGap, plainTextOf, type Copied } from '../../src/core/clipboard'
import { EditorStore } from '../../src/core/editorStore'
import { imageLanding, InOrder, pdfLanding, whenLanded } from '../../src/core/images/arrivals'
import type { CommentOverlay, ImageOverlay, Overlay, ShapeOverlay, Textbox } from '../../src/core/model'
import { estimatedLineWidth } from '../../src/core/objectGeometry'
import { PageObjects } from '../../src/core/objectActions'
import type { DocumentPage } from '../../src/core/pages'
import { PendingRedactions, type PendingPorts } from '../../src/core/pendingRedactions'
import { DEFAULT_TEXT_STYLE, PASTE_OFFSET } from '../../src/core/textboxes'
import { msg, say } from '../../src/i18n'

const PAGE = { width: 600, height: 800 }
const box = (id: string, x: number, y: number, extra: Partial<Textbox> = {}): Textbox =>
  ({ id, pageId: 'p1', x, y, text: id, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false, ...extra })
const picture: ImageOverlay = { kind: 'image', id: 'pic', pageId: 'p1', x: 300, y: 300, width: 100, height: 50, lockAspectRatio: true, dataUrl: 'data:,', name: 'Bild', pixelWidth: 1, pixelHeight: 1 }
const marker = { kind: 'shape', shape: 'marker', id: 'mark', pageId: 'p1', x: 100, y: 200, width: 150, height: 10, rotation: 0, fill: null, strokeColor: '#ff0', strokeWidth: 2, markerPoints: [{ x: 0, y: 0 }, { x: 1, y: 0 }] } as ShapeOverlay
const note: CommentOverlay = { kind: 'comment', id: 'note', pageId: 'p1', x: 50, y: 700, note: 'Bitte prüfen', createdAt: 1 }

/** A clipboard as a paste or copy event shows it. */
function clip(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries))
  return { getData: (type: string) => data.get(type) ?? '', setData: (type: string, value: string) => { data.set(type, value) }, data }
}
const png = { type: 'image/png', name: 'shot.png' }
const pdf = { type: 'application/pdf', name: 'anlage.pdf' }
const ids = () => { let n = 0; return () => `copy${++n}` }
const copied = (overlays: Overlay[]): Copied => ({ mark: 'm', overlays, pageId: 'p1' })
const at = (item: Overlay) => ({ x: (item as Textbox).x, y: (item as Textbox).y })

describe('what Strg+V brings', () => {
  test('our objects only while the clipboard names exactly them: something copied elsewhere since is newer', () => {
    const board = new ObjectClipboard(), written = clip()
    board.copy([box('a', 10, 10)], 'p1', written, 'mark-1')
    expect(board.read(written, []).kind).toBe('objects')
    // Text copied in another program afterwards replaces the clipboard: it wins over the objects still held in memory.
    expect(board.read(clip({ 'text/plain': 'aus der Mail' }), [])).toEqual({ kind: 'text', text: 'aus der Mail' })
    // An older mark (copied before, in this or another tab) is not ours any more.
    expect(board.read(clip({ [OBJECTS_TYPE]: 'mark-0', 'text/plain': 'a' }), [])).toEqual({ kind: 'text', text: 'a' })
  })

  test('the mark is found in our own type, and in the HTML where a browser drops a type of its own', () => {
    const written = clip()
    new ObjectClipboard().copy([box('a', 10, 10, { text: '<b>&' })], 'p1', written, 'mark-2')
    expect(markOf(written)).toBe('mark-2')
    expect(markOf(clip({ 'text/html': written.getData('text/html') }))).toBe('mark-2')
    expect(written.getData('text/html')).toContain('&lt;b&gt;&amp;')
    expect(markOf(clip({ 'text/html': '<p>fremd</p>' }))).toBeNull()
  })

  test('a copy leaves the words of textboxes and notes for other programs, one per line', () => {
    expect(plainTextOf([box('a', 0, 0, { text: 'Name' }), picture, note, box('e', 0, 0, { text: '  ' })])).toBe('Name\nBitte prüfen')
  })

  test('files (a screenshot, a PDF), then text, else nothing', () => {
    expect(pasteContent(clip(), [png])).toEqual({ kind: 'files', files: [png] })
    expect(pasteContent(clip(), [pdf, png])).toEqual({ kind: 'files', files: [pdf, png] })
    expect(pasteContent(clip({ 'text/plain': 'Zeile 1\nZeile 2' }), [])).toEqual({ kind: 'text', text: 'Zeile 1\nZeile 2' })
    expect(pasteContent(clip({ 'text/plain': ' \n\t' }), [])).toEqual({ kind: 'none' })
    expect(pasteContent(clip(), [{ type: 'application/zip', name: 'a.zip' }])).toEqual({ kind: 'none' })
  })

  test('a PDF is known by its type or its name; other files cannot be pasted', () => {
    expect([pdf, { type: '', name: 'Scan.PDF' }, png, { type: 'text/csv', name: 'a.csv' }].map(fileUse)).toEqual(['pdf', 'pdf', 'image', 'none'])
  })

  test('a picture that comes with words is only a picture of them (an office program copies both); a copied picture is one', () => {
    expect(pasteContent(clip({ 'text/plain': 'A1\tB1', 'text/html': '<table><tr><td>A1</td></tr></table>' }), [png]).kind).toBe('text')
    expect(pasteContent(clip({ 'text/plain': 'Logo', 'text/html': '<img src="logo.png" alt="Logo">' }), [png]).kind).toBe('files')
    expect(pasteContent(clip({ 'text/plain': 'anlage.pdf' }), [pdf]).kind).toBe('files')
  })
})

describe('where a paste goes', () => {
  const pages = ['p1', 'p2', 'p3'], middle = { pageIndex: 1, point: { x: 300, y: 400 } }
  const chosen = { pageId: 'p3', point: { x: 50, y: 60 }, sameDocument: true }

  test('under the mouse pointer, on its page', () => {
    expect(pasteSpot({ pageIndex: 0, point: { x: 10, y: 20 } }, chosen, pages, middle)).toEqual({ kind: 'pointer', pageIndex: 0, point: { x: 10, y: 20 } })
  })
  test('else at the spot chosen last, while its page and its document are the same', () => {
    expect(pasteSpot(null, chosen, pages, middle)).toEqual({ kind: 'chosen', pageIndex: 2, point: { x: 50, y: 60 } })
    expect(pasteSpot(null, { ...chosen, sameDocument: false }, pages, middle).kind).toBe('middle')
    expect(pasteSpot(null, chosen, ['p1', 'p2'], middle).kind).toBe('middle')
  })
  test('else in the middle of what is seen of the page in view', () => {
    expect(pasteSpot(null, null, pages, middle)).toEqual({ kind: 'middle', ...middle })
  })

  test('pastes onto the same point step aside; another point starts over', () => {
    const steps = new PasteSteps()
    expect(steps.next('p1', { x: 100, y: 100 })).toEqual({ x: 100, y: 100 })
    expect(steps.next('p1', { x: 100, y: 100 })).toEqual({ x: 100 + PASTE_OFFSET, y: 100 - PASTE_OFFSET })
    expect(steps.next('p1', { x: 100, y: 100 })).toEqual({ x: 100 + 2 * PASTE_OFFSET, y: 100 - 2 * PASTE_OFFSET })
    expect(steps.next('p2', { x: 100, y: 100 })).toEqual({ x: 100, y: 100 })
    expect(steps.next('p2', { x: 101, y: 100 })).toEqual({ x: 101, y: 100 })
  })

  test('pasted PDF pages come after the page of the spot; with the page manager open after its chosen page, else at the end', () => {
    expect(pdfGap(1, { open: false }, 3)).toBe(2)
    expect(pdfGap(2, { open: false }, 3)).toBe(3)
    expect(pdfGap(0, { open: true, chosen: 1 }, 3)).toBe(2)
    expect(pdfGap(0, { open: true, chosen: null }, 3)).toBe(3)
  })
})

describe('where pasted objects go', () => {
  const target = (pageId: string, x: number, y: number, page = PAGE) => ({ pageId, page, centre: { x, y } })

  test('the middle of the group on the point, the layout kept', () => {
    const pasted = pastedObjects(copied([{ ...picture, x: 100, y: 100 }, { ...picture, id: 'b', x: 300, y: 200 }]), target('p2', 300, 400), ids())
    // The group spans 100..400 × 100..250: its middle (250, 175) goes to (300, 400).
    expect(pasted.kind === 'placed' && pasted.overlays.map(item => [item.pageId, at(item)])).toEqual([['p2', { x: 150, y: 325 }], ['p2', { x: 350, y: 425 }]])
    expect(pasted.kind === 'placed' && pasted.overlays.map(item => item.id)).toEqual(['copy1', 'copy2'])
  })

  test('pushed onto the page near the edge; larger than the page it shrinks', () => {
    const near = pastedObjects(copied([picture]), target('p1', 590, 10), ids())
    expect(near.kind === 'placed' && near.overlays[0]).toMatchObject({ x: 500, y: 0 })
    const small = pastedObjects(copied([{ ...picture, width: 500 }]), target('other', 100, 100, { width: 250, height: 400 }), ids())
    expect(small.kind === 'placed' && small.overlays[0]).toMatchObject({ pageId: 'other', x: 0, width: 250 })
  })

  test('a page label is plain text again; a Textmarker stays with its text and is left behind', () => {
    const label = box('label', 300, 30, { labelGroup: 'bottom-center', label: { kind: 'number' } as never, clips: [[{ x: 0, y: 0 }]] })
    const same = pastedObjects(copied([label, marker]), target('p1', 300, 400), ids())
    expect(same.kind === 'placed' && same.overlays.map(item => item.id)).toEqual(['copy1'])
    expect(same.kind === 'placed' && same.left).toBe(1)
    expect(same.kind === 'placed' && same.overlays[0]).not.toHaveProperty('labelGroup')
    expect(same.kind === 'placed' && same.overlays[0]).not.toHaveProperty('clips')
    const other = pastedObjects(copied([label, marker]), target('p2', 300, 400), ids())
    expect(other.kind === 'placed' && [other.overlays.map(item => item.pageId), other.left]).toEqual([['p2'], 1])
    expect(pastedObjects(copied([marker]), target('p2', 300, 400), ids())).toEqual({ kind: 'bound' })
  })

  test('the held objects are copies: changing the originals later does not change what is pasted', () => {
    const board = new ObjectClipboard(), original = box('a', 100, 500)
    board.copy([original], 'p1', clip())
    original.text = 'geändert'
    const pasted = board.paste(target('p2', 300, 400), ids())
    expect(pasted.kind === 'placed' && (pasted.overlays[0] as Textbox).text).toBe('a')
  })
})

describe('pasted text becomes a textbox', () => {
  const target = { pageId: 'p1', page: PAGE, centre: { x: 300, y: 400 } }

  test('in the middle of what is seen, with its line breaks, in the style of a new textbox', () => {
    const made = pastedText('Erste Zeile\r\nZweite Zeile\n', target, DEFAULT_TEXT_STYLE, () => 'new')
    expect(made).toMatchObject({ id: 'new', pageId: 'p1', text: 'Erste Zeile\nZweite Zeile', font: 'helvetica', fontSize: 14 })
    const width = estimatedLineWidth('Zweite Zeile', made)
    expect(made.x).toBeCloseTo(300 - width / 2)
    expect(made.y).toBeLessThan(400 + 14)
    expect(made.y).toBeGreaterThan(400 - 2 * 14)
  })

  test('lines no wider than the page: broken at spaces, an overlong word where it has to', () => {
    const made = pastedText(`${'Wort '.repeat(80)}\n${'x'.repeat(200)}`, target, DEFAULT_TEXT_STYLE)
    const lines = made.text.split('\n')
    expect(lines.length).toBeGreaterThan(3)
    for (const line of lines) expect(estimatedLineWidth(line, made)).toBeLessThanOrEqual(PAGE.width - 48)
    expect(lines.join('').replace(/ /g, '')).toBe('Wort'.repeat(80) + 'x'.repeat(200))
    expect(made.x).toBeGreaterThanOrEqual(0)
  })

  test('near the edge and taller than the page it stays on the page', () => {
    const made = pastedText('a\n'.repeat(200) + 'b', { ...target, centre: { x: 590, y: 790 } }, DEFAULT_TEXT_STYLE)
    expect(made.x).toBeLessThanOrEqual(PAGE.width)
    expect(made.y).toBeLessThanOrEqual(PAGE.height)
    expect(made.y).toBeGreaterThanOrEqual(0)
  })
})

describe('a picture on its way (read first, then decided with the state of that moment)', () => {
  const now = { sameDocument: true, working: false, pageThere: true }
  test('set, after laying a lifted foil back; a lock that came meanwhile is said', () => {
    expect(imageLanding(now, { kind: 'place' })).toEqual({ kind: 'set', landed: false })
    expect(imageLanding(now, { kind: 'land' })).toEqual({ kind: 'set', landed: true })
    expect(imageLanding(now, { kind: 'locked', reason: msg('lock.pageBusy') })).toEqual({ kind: 'refused', reason: msg('lock.pageBusy') })
  })
  test('dropped in silence when its document or its page went away meanwhile, or no page is shown', () => {
    expect(imageLanding({ ...now, sameDocument: false }, { kind: 'place' })).toEqual({ kind: 'dropped', why: 'otherDocument' })
    expect(imageLanding(now, { kind: 'absent' })).toEqual({ kind: 'dropped', why: 'noPage' })
    expect(imageLanding({ ...now, pageThere: false }, { kind: 'place' })).toEqual({ kind: 'dropped', why: 'pageGone' })
  })
  test('read during an export or a redaction it is held; a document gone meanwhile still drops it at once', () => {
    expect(imageLanding({ ...now, working: true }, { kind: 'absent' })).toEqual({ kind: 'held' })
    expect(imageLanding({ ...now, working: true, sameDocument: false }, { kind: 'absent' })).toEqual({ kind: 'dropped', why: 'otherDocument' })
  })

  test('a held one waits until free, then is decided with the state of that moment', async () => {
    let working = true, arrival: Parameters<typeof imageLanding>[1] = { kind: 'absent' }, sameDocument = true
    let release!: () => void
    const free = () => new Promise<void>(resolve => { release = resolve })
    const decide = () => imageLanding({ sameDocument, working, pageThere: true }, arrival)
    // Ends well: set.
    let landed = whenLanded(decide, free)
    await Promise.resolve()
    working = false; arrival = { kind: 'place' }; release()
    expect(await landed).toEqual({ kind: 'set', landed: false })
    // Ends with another lock (the export failed and the pages could not be drawn): the reason.
    working = true; arrival = { kind: 'absent' }
    landed = whenLanded(decide, free)
    await Promise.resolve()
    working = false; arrival = { kind: 'locked', reason: msg('lock.pagesFailed') }; release()
    expect(await landed).toEqual({ kind: 'refused', reason: msg('lock.pagesFailed') })
    // Another document was opened meanwhile: dropped in silence.
    working = true
    landed = whenLanded(decide, free)
    await Promise.resolve()
    working = false; sameDocument = false; arrival = { kind: 'place' }; release()
    expect(await landed).toEqual({ kind: 'dropped', why: 'otherDocument' })
  })

  test('the one behind a held one waits in its turn: the order of the queue stays', async () => {
    const order = new InOrder(), done: string[] = []
    let working = true
    let release!: () => void
    const free = () => new Promise<void>(resolve => { release = resolve })
    const first = order.run(async () => { await whenLanded(() => working ? { kind: 'held' } : { kind: 'set' }, free); done.push('first') })
    const second = order.run(async () => { done.push('second') })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(done).toEqual([])
    working = false; release()
    await Promise.all([first, second])
    expect(done).toEqual(['first', 'second'])
  })

  test('a pasted PDF: held while working, dropped for another document, refused for a lock of „Seiten einfügen“, else inserted', () => {
    const at = { sameDocument: true, working: false }
    expect(pdfLanding({ ...at, working: true }, null)).toEqual({ kind: 'held' })
    expect(pdfLanding({ ...at, sameDocument: false }, null)).toEqual({ kind: 'dropped', why: 'otherDocument' })
    expect(pdfLanding(at, msg('lock.pageBusy'))).toEqual({ kind: 'refused', reason: msg('lock.pageBusy') })
    expect(pdfLanding(at, null)).toEqual({ kind: 'insert' })
  })

  test('two quick ones are both set, in order, even when the first reads slower; a failed one holds nothing up', async () => {
    const order = new InOrder(), done: string[] = []
    const slow = order.run(async () => { await new Promise(resolve => setTimeout(resolve, 20)); done.push('first') })
    const failing = order.run(async () => { throw new Error('kaputt') })
    const quick = order.run(async () => { done.push('second') })
    await Promise.all([slow, failing.catch(() => undefined), quick])
    expect(done).toEqual(['first', 'second'])
    await expect(failing).rejects.toThrow('kaputt')
  })
})

describe('cut and paste on the undo stack', () => {
  const ports: PendingPorts = { prepare: () => null, begin: () => ({ sameState: () => true, finish: () => undefined }), async applyWithView() {} }
  const page = (id: string): DocumentPage => ({ id, name: id, sourceId: 's', sourceIndex: 0, box: { x: 0, y: 0, ...PAGE }, unit: 1, rotation: 0 })
  function setUp(overlays: Overlay[]) {
    const store = new EditorStore()
    store.restore({ overlays: structuredClone(overlays), pages: [page('p1'), page('p2')], pageSources: [], redactions: [] })
    return { store, objects: new PageObjects(store, new PendingRedactions(store, ports)) }
  }

  test('Strg+X is one step „Ausschneiden“; undo brings the objects back', () => {
    const { store, objects } = setUp([box('a', 10, 10), picture, box('b', 50, 50)])
    expect(objects.remove(['a', 'pic'], 'cut')).toMatchObject({ done: true, after: { kind: 'none', removed: ['a', 'pic'] } })
    expect(say(store.undoLabel!)).toBe(say(msg('objects.undo.cut')))
    expect(store.state.overlays.map(item => item.id)).toEqual(['b'])
    store.undo()
    expect(store.state.overlays.map(item => item.id)).toEqual(['a', 'pic', 'b'])
    expect(store.canUndo).toBe(false)
  })

  test('one object cut is one step with the same name', () => {
    const { store, objects } = setUp([picture])
    objects.remove(['pic'], 'cut')
    expect(say(store.undoLabel!)).toBe(say(msg('objects.undo.cut')))
  })

  test('a paste is one step „Einfügen“, chosen afterwards; undo takes all of it away', () => {
    const { store, objects } = setUp([box('a', 100, 500), picture])
    const board = new ObjectClipboard()
    board.copy(store.state.overlays, 'p1', clip())
    const pasted = board.paste({ pageId: 'p2', page: PAGE, centre: { x: 300, y: 400 } }, ids())
    if (pasted.kind !== 'placed') throw new Error('not placed')
    expect(objects.place('paste', { kind: 'overlay', overlays: pasted.overlays })).toEqual({ done: true, after: { kind: 'chosen', ids: ['copy1', 'copy2'], pageIndex: 1, placed: 'paste' } })
    expect(say(store.undoLabel!)).toBe(say(msg('objects.undo.paste')))
    expect(store.state.overlays).toHaveLength(4)
    store.undo()
    expect(store.state.overlays.map(item => item.id)).toEqual(['a', 'pic'])
  })
})

test('a copied form field is not pasted where fields are refused (signed, XFA, still checking): the reason is said (Gemini review 7)', () => {
  const clipboard = new ObjectClipboard(), held = clip()
  const formField = { kind: 'field', field: 'text', id: 'f', pageId: 'p1', x: 100, y: 100, width: 200, height: 16, name: 'Name', value: 'Ada' } as Overlay
  clipboard.copy([formField, box('t', 50, 50)], 'p1', held)
  const target = { pageId: 'p2', page: PAGE, centre: { x: 300, y: 400 } }
  expect(clipboard.paste({ ...target, fieldsRefused: msg('fields.refusal.xfa') }, ids())).toEqual({ kind: 'refused', reason: msg('fields.refusal.xfa') })
  expect(clipboard.paste({ ...target, fieldsRefused: null }, ids())).toMatchObject({ kind: 'placed' })
  // Without a field among them the objects go anywhere.
  clipboard.copy([box('t', 50, 50)], 'p1', held)
  expect(clipboard.paste({ ...target, fieldsRefused: msg('fields.refusal.signed') }, ids())).toMatchObject({ kind: 'placed' })
})
