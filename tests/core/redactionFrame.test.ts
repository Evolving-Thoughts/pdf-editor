// T38 review: a page redacted precisely, then turned or cropped, then redacted again.
// Every stored area must lie in the frame the redaction names, the older ones too.
import { expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { checkAppliedRedactions } from '../../src/core/pdf/redactionPipeline'
import { sourceBounds } from '../../src/core/sourceText/pageBounds'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage } from '../../src/core/pages'
import { nodeEnv } from './redactionEnv'

async function letter() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  page.drawText('The account number is 12345678 and it is closed now.\nPlease keep this letter for your own records.', { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  page.drawText('Kind regards, the bank.', { x: 50, y: 680, font, size: 12 })
  return doc.save()
}
const mark = (pageId: string, id: string, x: number, y: number, width: number, height: number) => ({ id, pageId, x, y, width, height, fill: 'black' as const })
const round = <T extends object>(value: T) => JSON.parse(JSON.stringify(value, (_, v) => typeof v === 'number' ? Math.round(v * 1000) / 1000 : v)) as T

/** First redaction over „is“ (source 172..228 × 756..770) on the unturned page, then `change`, then a second redaction. */
async function twice(change: (page: DocumentPage) => DocumentPage, second: { x: number; y: number; width: number; height: number }) {
  const bytes = await letter(), pages = await inspectPages(bytes, 'letter.pdf'), id = pages[0].id
  const first = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [mark(id, 'a', 172, 756, 56, 14)] }, nodeEnv())
  const changed = first.replacements.map(change)
  const again: EditorState = { overlays: [], pages: changed, pageSources: [first.source], redactions: [mark(id, 'b', second.x, second.y, second.width, second.height)] }
  const done = await prepareRedaction(bytes, again, nodeEnv())
  const state: EditorState = { overlays: [], pages: done.replacements, pageSources: [done.source] }
  return { page: done.replacements[0], bounds: sourceBounds(state, id), check: await checkAppliedRedactions({ original: bytes, state }) }
}

test('after turning the page, the first areas are stored in the new frame and still guard the same source spot', async () => {
  // Turned 90° clockwise: shown (u, v) = (source y, 595 − source x).
  const { page, bounds, check } = await twice(p => ({ ...p, rotation: 90 }), { x: 676, y: 495, width: 16, height: 50 })
  expect(page.redaction!.frame.rotation).toBe(page.rotation)
  expect(round(page.redaction!.areas[0])).toMatchObject({ x: 756, y: 367, width: 14, height: 56 })
  expect(round(bounds.keepOut)).toContainEqual({ left: 172, right: 228, bottom: 756, top: 770 })
  expect(check).toMatchObject({ checked: [0], residue: [] })
})

test('after cropping the page, the first areas are stored in the new frame and still guard the same source spot', async () => {
  const box = { x: 40, y: 600, width: 500, height: 200 }
  const { page, bounds, check } = await twice(p => ({ ...p, box, cropped: true }), { x: 10, y: 76, width: 50, height: 16 })
  expect(page.redaction!.frame.box).toEqual(page.box)
  expect(round(page.redaction!.areas[0])).toMatchObject({ x: 132, y: 156, width: 56, height: 14 })
  expect(round(bounds.keepOut)).toContainEqual({ left: 172, right: 228, bottom: 756, top: 770 })
  expect(check).toMatchObject({ checked: [0], residue: [] })
})

test('the export check verifies a page turned or cropped after redacting instead of leaving it out', async () => {
  for (const change of [(p: DocumentPage) => ({ ...p, rotation: 270 }), (p: DocumentPage) => ({ ...p, box: { x: 40, y: 600, width: 500, height: 200 }, cropped: true })]) {
    const bytes = await letter(), pages = await inspectPages(bytes, 'letter.pdf'), id = pages[0].id
    const done = await prepareRedaction(bytes, { overlays: [], pages, pageSources: [], redactions: [mark(id, 'a', 172, 756, 56, 14)] }, nodeEnv())
    const state: EditorState = { overlays: [], pages: done.replacements.map(change), pageSources: [done.source] }
    expect(await checkAppliedRedactions({ original: bytes, state })).toMatchObject({ checked: [0], residue: [] })
  }
})

test('counter-test: on a page turned or cropped since, content under a stored area is still found', async () => {
  // The area was stored on the unturned page over „is“, but nothing was removed there.
  const bytes = await letter(), [page] = await inspectPages(bytes, 'letter.pdf')
  const redaction = { as: 'raster' as const, reason: 'inline-image' as const, areas: [{ x: 172, y: 756, width: 56, height: 14, fill: 'black' as const }], frame: { box: page.box, unit: page.unit, rotation: page.rotation } }
  for (const changed of [{ ...page, rotation: 90 }, { ...page, box: { x: 40, y: 600, width: 500, height: 200 }, cropped: true }]) {
    const state: EditorState = { overlays: [], pages: [{ ...changed, redacted: true, redaction }], pageSources: [] }
    expect(await checkAppliedRedactions({ original: bytes, state })).toMatchObject({ checked: [0], residue: [0] })
  }
})
