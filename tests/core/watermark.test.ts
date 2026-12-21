import 'fake-indexeddb/auto'
import { afterEach, expect, test } from 'vitest'
import { PDFDocument, PDFName, PDFDict, StandardFonts, degrees } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { CommandStack } from '../../src/core/commands'
import { EditorStore } from '../../src/core/editorStore'
import { foilItems } from '../../src/core/foil'
import { isWatermark, type EditorState, type Textbox } from '../../src/core/model'
import type { MeasureText } from '../../src/core/pageLabels'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import { cropPage, rotatePages, pageSize, type DocumentPage } from '../../src/core/pages'
import { loadDraft, saveDraft } from '../../src/core/persistence/drafts'
import { selectableItems } from '../../src/core/selection'
import { editAreas, paragraphLock } from '../../src/core/sourceText/paragraphLocks'
import { currentWatermark, planWatermarks, watermarkArea, watermarkCommand, watermarkMiddle, watermarkOverlays, watermarkText, type WatermarkConfig } from '../../src/core/watermark'
import { openDraftDb } from './vault/testVault'

const measure: MeasureText = (text, _font, size) => text.length * size * 0.6
const config = (overrides: Partial<WatermarkConfig> = {}): WatermarkConfig =>
  ({ text: 'Nur zur Vorlage', withDate: false, range: '', angle: 45, fontSize: 40, color: '#808080', opacity: 0.3, ...overrides })
const page = (id: string, width = 600, height = 800, rotation = 0): DocumentPage =>
  ({ id, name: id, sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width, height }, unit: 1, rotation })
const make = (pages: DocumentPage[], settings = config()) => {
  const text = watermarkText(settings, '17.12.2026')
  return watermarkOverlays(planWatermarks(pages, settings, text, measure), settings, text)
}
const middleOf = (box: Textbox) => watermarkMiddle({ x: box.x, y: box.y, rotation: box.rotation ?? 0, width: measure(box.text, 'helvetica', box.fontSize) }, box.fontSize)

test('the date is added on request', () => {
  expect(watermarkText({ text: ' Entwurf ', withDate: false }, '17.12.2026')).toBe('Entwurf')
  expect(watermarkText({ text: 'Entwurf', withDate: true }, '17.12.2026')).toBe('Entwurf · 17.12.2026')
})

test('the line sits in the middle of every page as it is seen: portrait, landscape and turned', () => {
  const pages = [page('a'), page('b', 800, 600), page('c', 600, 800, 90)]
  const marks = make(pages)
  for (const [index, mark] of marks.entries()) {
    const size = pageSize(pages[index]), middle = middleOf(mark)
    expect(middle.x).toBeCloseTo(size.width / 2, 6)
    expect(middle.y).toBeCloseTo(size.height / 2, 6)
    expect(mark.rotation).toBe(315)
  }
})

test('only the chosen pages get one, and an angle of 0 lies flat', () => {
  const marks = make(['a', 'b', 'c'].map(id => page(id)), config({ range: '2', angle: 0 }))
  expect(marks.map(mark => mark.pageId)).toEqual(['b'])
  expect(marks[0].rotation).toBe(0)
})

test('a line too big for a page or settings out of range are refused', () => {
  expect(() => make([page('a', 200, 200)], config({ fontSize: 80 }))).toThrow(/passt auf Seite 1 nicht/)
  expect(() => make([page('a')], config({ text: '  ' }))).toThrow(/Text/)
  expect(() => make([page('a')], config({ opacity: 0 }))).toThrow(/Deckkraft/)
  expect(() => make([page('a')], config({ fontSize: 500 }))).toThrow(/Größe/)
  expect(() => make([page('a')], config({ color: 'rot' }))).toThrow(/Farbe/)
})

test('setting, changing and removing are one undo step each, and a change replaces the watermark', () => {
  const pages = ['a', 'b'].map(id => page(id))
  const state: EditorState = { pages, overlays: [] }, stack = new CommandStack(state)
  stack.execute(watermarkCommand(state.overlays, make(pages)))
  expect(state.overlays).toHaveLength(2)
  stack.execute(watermarkCommand(state.overlays, make(pages, config({ text: 'Kopie', color: '#C0392B' }))))
  expect(state.overlays.map(overlay => (overlay as Textbox).text)).toEqual(['Kopie', 'Kopie'])
  expect(currentWatermark(state.overlays)).toMatchObject({ text: 'Kopie', color: '#c0392b', opacity: 0.3, angle: 45, fontSize: 40 })
  stack.execute(watermarkCommand(state.overlays, null))
  expect(state.overlays).toEqual([])
  stack.undo()
  expect(state.overlays.map(overlay => (overlay as Textbox).text)).toEqual(['Kopie', 'Kopie'])
  stack.undo()
  expect(state.overlays.map(overlay => (overlay as Textbox).text)).toEqual(['Nur zur Vorlage', 'Nur zur Vorlage'])
  stack.undo()
  expect(state.overlays).toEqual([])
})

test('a turned page keeps its watermark in the middle', () => {
  const pages = [page('a')]
  const state: EditorState = { pages, overlays: make(pages) }
  rotatePages(state, ['a'], true).apply(state)
  const size = pageSize(state.pages![0]), middle = middleOf(state.overlays[0] as Textbox)
  expect(middle.x).toBeCloseTo(size.width / 2, 6)
  expect(middle.y).toBeCloseTo(size.height / 2, 6)
})

test('a watermark locks no paragraph for Text ändern, while a textbox in the same place does', () => {
  const pages = [page('a')]
  const mark = make(pages)[0]
  const paragraph = { left: 100, right: 500, bottom: 380, top: 420 }
  expect(watermarkArea({ ...mark, rotation: mark.rotation!, width: measure(mark.text, 'helvetica', 40) }, 40).left).toBeLessThan(paragraph.right)
  const withMark: EditorState = { pages, overlays: [mark] }
  expect(editAreas(withMark, 'a')).toEqual([])
  expect(paragraphLock(editAreas(withMark, 'a'), paragraph)).toBeNull()
  const plain: Textbox = { id: 'box', pageId: 'a', x: mark.x, y: mark.y, rotation: mark.rotation, text: mark.text, font: 'helvetica', fontSize: 40, bold: true, italic: false, underline: false }
  const withBox: EditorState = { pages, overlays: [plain] }
  expect(paragraphLock(editAreas(withBox, 'a'), paragraph)).not.toBeNull()
})

test('a watermark is not picked on the page and is one thing on the foil', () => {
  const pages = ['a', 'b', 'c'].map(id => page(id))
  const state: EditorState = { pages, overlays: make(pages) }
  expect(selectableItems(state.overlays)).toEqual([])
  const items = foilItems(state)
  expect(items).toHaveLength(1)
  expect(items[0]).toMatchObject({ kind: 'watermark', pageIndex: 0, target: { type: 'overlay', ids: state.overlays.map(overlay => overlay.id) } })
})

afterEach(async () => {
  await new Promise<void>(resolve => { const request = indexedDB.deleteDatabase('pdf-editor-vault'); request.onsuccess = request.onerror = request.onblocked = () => resolve() })
})

test('a saved draft opens again with its watermark, which the dialog can read', async () => {
  const pages = [page('a')], overlays = make(pages, config({ withDate: true }))
  const db = await openDraftDb()
  await saveDraft(db, { id: 'w', name: 'a.pdf', createdAt: 1, pdfBytes: new ArrayBuffer(1), pages, overlays })
  const store = new EditorStore()
  store.restore((await loadDraft(db, 'w'))!)
  db.close()
  expect(store.state.overlays).toEqual(overlays)
  expect(store.state.overlays.every(isWatermark)).toBe(true)
  expect(currentWatermark(store.state.overlays)).toMatchObject({ text: 'Nur zur Vorlage', withDate: true })
  expect((store.state.overlays[0] as Textbox).text).toBe('Nur zur Vorlage · 17.12.2026')
})

async function samplePdf() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([400, 600]).drawText('hoch', { x: 50, y: 500, size: 12, font })
  const rotated = doc.addPage([400, 600])
  rotated.setRotation(degrees(90))
  doc.addPage([400, 600]).drawText('zugeschnitten', { x: 100, y: 300, size: 12, font })
  return doc.save()
}

/** The watermark's text as PDF.js reads it, with its start in displayed coordinates (y down) and its turn. */
async function found(bytes: Uint8Array) {
  const task = getDocument({ data: bytes.slice() })
  const pdf = await task.promise, result = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const pdfPage = await pdf.getPage(number), viewport = pdfPage.getViewport({ scale: 1 })
    for (const item of (await pdfPage.getTextContent()).items) {
      if (!('str' in item) || !item.str.startsWith('Nur')) continue
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
      const [dx, dy] = viewport.convertToViewportPoint(item.transform[4] + item.transform[0], item.transform[5] + item.transform[1])
      result.push({ page: number, text: item.str, x, y, angle: Math.round(Math.atan2(-(dy - y), dx - x) * 180 / Math.PI), width: viewport.width, height: viewport.height })
    }
  }
  await task.destroy()
  return result
}

test('the export writes the text into the pages, in the middle as seen, also on turned and cropped pages', async () => {
  const bytes = await samplePdf()
  const state: EditorState = { overlays: [], pages: await inspectPages(bytes, 'a.pdf') }
  cropPage(state, state.pages![2].id, { left: 40, right: 40, top: 100, bottom: 100 }).apply(state)
  const pages = state.pages!
  const helveticaBold = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold)
  const real: MeasureText = (text, _font, size) => helveticaBold.widthOfTextAtSize(text, size)
  const settings = config({ fontSize: 30 })
  const text = watermarkText(settings, '')
  const planned = planWatermarks(pages, settings, text, real)
  const out = await exportPageDocument(bytes, [], pages, watermarkOverlays(planned, settings, text))
  const items = await found(out)
  expect(items.map(item => [item.page, item.text, item.width, item.height])).toEqual([[1, text, 400, 600], [2, text, 600, 400], [3, text, 320, 400]])
  for (const [index, item] of items.entries()) {
    // The start of the line is where the plan put it, and the line rises at 45°: so its middle is the middle of the page.
    expect(item.x).toBeCloseTo(planned[index].x, 0)
    expect(item.height - item.y).toBeCloseTo(planned[index].y, 0)
    expect(item.angle).toBe(45)
    const middle = watermarkMiddle(planned[index], 30)
    expect(middle.x).toBeCloseTo(item.width / 2, 6)
    expect(middle.y).toBeCloseTo(item.height / 2, 6)
  }
  // See-through: the page draws it through a graphics state with the chosen opacity.
  const written = await PDFDocument.load(out)
  const states = written.getPage(0).node.Resources()!.lookup(PDFName.of('ExtGState'), PDFDict)
  const alphas = states.values().map(value => (written.context.lookup(value) as PDFDict).get(PDFName.of('ca'))?.toString())
  expect(alphas).toContain('0.3')
})
