// T38: pages the app crops, turns or scales. The worker reads the source unturned and
// unscaled; the app adds what it shows (the crop) as one more limit.
import { expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { inspectPageSource, previewPageSource, type PageBounds } from '../../src/core/sourceText/mixedPdf'
import { sourceBounds, sourcePointToShown } from '../../src/core/sourceText/pageBounds'
import { sourceTextRefusal } from '../../src/core/sourceText/revision'
import { editAreas, paragraphBoxes, paragraphLock } from '../../src/core/sourceText/paragraphLocks'
import { exportPageDocument, inspectPages } from '../../src/core/pdf/pageOperations'
import type { DocumentPage, PageSource } from '../../src/core/pages'
import { sourceRevision } from './singleCommands'

async function letter() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  page.drawText('The account number is closed now.\nPlease keep this letter for your records.', { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  return doc.save()
}
async function change(bytes: Uint8Array, replacement: (text: string) => string, bounds: PageBounds) {
  const analysis = await inspectPageSource(bytes, 0, bounds), run = analysis.runs.find(r => r.paragraph)!
  try { await previewPageSource(bytes, { digest: analysis.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, replacement(run.paragraph!.text), {}, bounds); return 'accepted' }
  catch (error) { return (error as Error).message }
}
const page = (p: Partial<DocumentPage>): DocumentPage => ({ id: 'p', name: '1', sourceId: 'original', sourceIndex: 0, box: { x: 0, y: 0, width: 595, height: 842 }, unit: 1, rotation: 0, ...p })

test('a cropped page can be changed, inside what the crop shows', async () => {
  const cropped = page({ cropped: true, box: { x: 30, y: 730, width: 400, height: 80 } })
  expect(sourceTextRefusal({ overlays: [], pages: [cropped] }, 'p')).toBeNull()
  const bounds = sourceBounds({ overlays: [], pages: [cropped] }, 'p')
  expect(bounds.frame).toEqual({ left: 30, right: 430, bottom: 730, top: 810 })
  const bytes = await letter(), grow = (text: string) => `${text} Thank you for staying with us for so many good years.`
  expect(await change(bytes, grow, {})).toBe('accepted')
  // The third line would stand below the crop, unseen.
  expect(await change(bytes, grow, bounds)).toMatch(/nichts verändert/)
  expect(await change(bytes, text => text.replace('closed now', 'closed'), bounds)).toBe('accepted')
})

test('a turned and scaled page can be changed; edits on it lock the paragraph they lie on in source space', async () => {
  const turned = page({ rotation: 90, unit: 2 })
  expect(sourceTextRefusal({ overlays: [], pages: [turned] }, 'p')).toBeNull()
  // A comment pin on the shown page (1684 × 1190 pt, turned clockwise), placed over the first line.
  const shown = sourcePointToShown(turned, 60, 762)
  expect(shown).toEqual({ x: 1524, y: 1070 })
  const state = { overlays: [{ id: 'c', kind: 'comment' as const, pageId: 'p', x: shown.x, y: shown.y, note: 'Bitte prüfen', createdAt: 0 }], pages: [turned] }
  const [area] = editAreas(state, 'p')
  expect(area.box.left).toBeLessThan(60)
  expect(area.box.top).toBeGreaterThan(762)
  expect(area.box.right - area.box.left).toBeLessThan(20) // a pin keeps its size on screen: half of it in source points
  const analysis = await inspectPageSource(await letter(), 0, sourceBounds(state, 'p'))
  const locked = paragraphBoxes(analysis).filter(item => paragraphLock([area], item.box))
  expect(locked).toHaveLength(1)
})

test('a correction of a turned page is exported turned, with the new text', async () => {
  const bytes = await letter(), pages = await inspectPages(bytes, 'letter.pdf')
  const turned = [{ ...pages[0], rotation: 90 }]
  const analysis = await inspectPageSource(bytes, 0, sourceBounds({ overlays: [], pages: turned }, turned[0].id)), run = analysis.runs.find(r => r.paragraph)!
  const revision = await previewPageSource(bytes, { digest: analysis.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, run.paragraph!.text.replace('closed now', 'closed'))
  const state = { overlays: [], pages: turned, pageSources: [] as PageSource[] }
  sourceRevision(state, turned[0].id, revision.slice().buffer as ArrayBuffer).apply(state)
  const out = await exportPageDocument(bytes, state.pageSources, state.pages as DocumentPage[], [])
  expect((await PDFDocument.load(out)).getPage(0).getRotation().angle).toBe(90)
  expect((await inspectPageSource(out, 0)).runs[0].text).toMatch(/^The account number is closed\. /)
})
