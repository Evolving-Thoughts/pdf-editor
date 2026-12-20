// T38: „Text ändern“ on precisely redacted pages. The applied areas are hard limits:
// nothing new under them, nothing moved into them; the export check still runs.
import { expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { removeUnderAreas } from '../../src/core/redaction/remove'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { inspectPageSource, previewPageSource, type PageBounds } from '../../src/core/sourceText/mixedPdf'
import { sourceBounds, shownToSource, sourceToShown } from '../../src/core/sourceText/pageBounds'
import { sourceTextRefusal } from '../../src/core/sourceText/revision'
import { checkAppliedRedactions } from '../../src/core/pdf/redactionPipeline'
import type { EditorState } from '../../src/core/model'
import type { DocumentPage, PageRedaction } from '../../src/core/pages'
import { say, setLocale } from '../../src/i18n'
import { sourceRevision } from './singleCommands'

const BOX = { x: 0, y: 0, width: 595, height: 842 }
/** Over „is“ in the first line, and below the closing line where pushed text would go. */
const AREAS = [{ x: 172, y: 756, width: 56, height: 14, fill: 'black' as const }, { x: 40, y: 640, width: 300, height: 20, fill: 'black' as const }]

async function letter() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
  page.drawText('The account number is 12345678 and it is closed now.\nPlease keep this letter for your own records.', { x: 50, y: 760, font, size: 12, lineHeight: 16 })
  page.drawText('Kind regards, the bank.', { x: 50, y: 680, font, size: 12 })
  return doc.save()
}
/** The letter as a precise redaction leaves it, and the page as the editor holds it. */
async function redacted() {
  const removal = await removeUnderAreas(await letter(), AREAS.map(a => ({ ...a, pageIndex: 0 })))
  const bytes = (await cleanFonts(removal.bytes)).bytes
  const redaction: PageRedaction = { as: 'precise', areas: AREAS, frame: { box: BOX, unit: 1, rotation: 0 } }
  const page: DocumentPage = { id: 'p', name: '1', sourceId: 'redacted', sourceIndex: 0, box: BOX, unit: 1, rotation: 0, redacted: true, redaction }
  const state: EditorState = { overlays: [], pages: [page], pageSources: [{ id: 'redacted', bytes: bytes.slice().buffer as ArrayBuffer }] }
  return { bytes, state, bounds: sourceBounds(state, 'p') }
}
async function edit(bytes: Uint8Array, start: string, change: (text: string) => string, bounds: PageBounds, way = {}) {
  const analysis = await inspectPageSource(bytes, 0, bounds), run = analysis.runs.find(r => r.paragraph && r.text.startsWith(start))!
  return previewPageSource(bytes, { digest: analysis.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, change(run.paragraph!.text), way, bounds)
}
const reason = async (promise: Promise<unknown>) => { try { await promise; return 'accepted' } catch (error) { return say((error as { msg: Parameters<typeof say>[0] }).msg) } }

test('a precisely redacted page can be changed; a page redacted as an image cannot', async () => {
  const { state } = await redacted()
  expect(sourceTextRefusal(state, 'p')).toBeNull()
  const image = { ...state.pages![0], redaction: { ...state.pages![0].redaction!, as: 'raster' as const } }
  expect(sourceTextRefusal({ ...state, pages: [image] }, 'p')?.reason).toBe('redacted')
  expect(sourceTextRefusal({ ...state, pages: [{ ...image, redaction: undefined }] }, 'p')?.reason).toBe('redacted')
})

test('the areas go to the worker in source space, through the frame they were drawn in', () => {
  const frame = { box: { x: 10, y: 20, width: 400, height: 600 }, unit: 2, rotation: 90 }
  const shown = { left: 100, right: 160, bottom: 40, top: 70 }
  expect(sourceToShown(frame, shownToSource(frame, shown))).toEqual(shown)
  const page: DocumentPage = { id: 'p', name: '1', sourceId: 's', sourceIndex: 0, box: frame.box, unit: 2, rotation: 90, redacted: true,
    redaction: { as: 'precise', areas: [{ x: 100, y: 40, width: 60, height: 30, fill: 'black' }], frame } }
  // Turned clockwise: shown x runs up the source page, shown y runs from its right edge leftwards; halved by UserUnit 2.
  expect(sourceBounds({ overlays: [], pages: [page] }, 'p').keepOut).toEqual([{ left: 375, right: 390, bottom: 70, top: 100 }])
  expect(sourceBounds({ overlays: [], pages: [{ ...page, redaction: { ...page.redaction!, as: 'raster' } }] }, 'p').keepOut).toBeUndefined()
})

test('a keep-out area stops growth and pushing even where nothing is painted', async () => {
  const bytes = await letter(), grow = (text: string) => `${text} Thank you very much for staying with us for so long.`
  const below: PageBounds = { keepOut: [{ left: 40, right: 340, bottom: 720, top: 738 }] }
  expect(await reason(edit(bytes, 'The account', grow, {}))).toBe('accepted')
  expect(await reason(edit(bytes, 'The account', grow, below))).toMatch(/nichts verändert/)
  // „Absätze darunter nachrücken“: the closing line would move into an area below it.
  const more = (text: string) => `${text} We thank you for many good years and wish you all the best.`
  const under: PageBounds = { keepOut: [{ left: 40, right: 340, bottom: 640, top: 660 }] }
  expect(await reason(edit(bytes, 'The account', more, {}, { push: 32 }))).toBe('accepted')
  expect(await reason(edit(bytes, 'The account', more, under, { push: 32 }))).toMatch(/nichts verändert/)
})

test('text on the redacted page changes; a paragraph whose letters at an area would move is refused', async () => {
  const { bytes, bounds } = await redacted()
  const after = await edit(bytes, 'Kind', text => text.replace('Kind regards', 'Regards'), bounds)
  expect((await inspectPageSource(after, 0, bounds)).runs.map(r => r.text)).toContain('Regards, the bank.')
  // Setting the first line anew moves the letter left of the area (the rest of a cut word) into it.
  expect(await reason(edit(bytes, 'The account', text => text.replace('closed now', 'closed'), bounds))).toMatch(/geschwärzten Bereich würde sich verschieben/)
})

test('nothing grows under an applied area', async () => {
  const { bytes, bounds } = await redacted()
  const long = (text: string) => `${text} We thank you for many good years and wish you all the best.`
  expect(await reason(edit(await letter(), 'Kind', long, {}))).toBe('accepted')
  expect(await reason(edit(bytes, 'Kind', long, bounds))).toMatch(/nichts verändert/)
})

test('after a change the export check still runs on the page and finds nothing under the areas', async () => {
  const { bytes, state, bounds } = await redacted()
  const after = await edit(bytes, 'Kind', text => text.replace('Kind regards', 'Regards'), bounds)
  sourceRevision(state, 'p', after.slice().buffer as ArrayBuffer).apply(state)
  expect(state.pages![0]).toMatchObject({ redacted: true, revisionOf: 'redacted' })
  const check = await checkAppliedRedactions({ original: bytes, state })
  expect(check).toMatchObject({ checked: [0], residue: [] })
})

test('a page with many areas still works; beyond the limit the refusal says why, in German and English', async () => {
  const bytes = await letter(), grid = (n: number) => Array.from({ length: n }, (_, i) => {
    const x = 20 + (i % 100) * 5.5, y = 20 + Math.floor(i / 100) % 100 * 5
    return { left: x, right: x + 3, bottom: y, top: y + 3 }
  })
  await expect(inspectPageSource(bytes, 0, { keepOut: grid(5000) })).resolves.toBeTruthy()
  const tooMany = { keepOut: grid(10_001) }
  expect(await reason(inspectPageSource(bytes, 0, tooMany))).toMatch(/^Auf dieser Seite liegen mehr als 10\.000 geschwärzte Bereiche\./)
  setLocale('en')
  try { expect(await reason(inspectPageSource(bytes, 0, tooMany))).toMatch(/^This page has more than 10,000 redacted areas\./) } finally { setLocale('de') }
})
