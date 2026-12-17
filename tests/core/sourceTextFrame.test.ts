// T38: pages the app crops, turns or scales. The worker reads the source unturned and
// unscaled; the app adds what it shows (the crop) as one more limit.
import { expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { inspectPageSource, previewPageSource, type PageBounds } from '../../src/core/sourceText/mixedPdf'
import { sourceBounds } from '../../src/core/sourceText/pageBounds'
import { sourceTextRefusal } from '../../src/core/sourceText/revision'
import type { DocumentPage } from '../../src/core/pages'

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
