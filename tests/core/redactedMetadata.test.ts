// Gemini review 12 (metadata): the document info the person set, or the original's, does not reach a redacted export.
import { expect, test } from 'vitest'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { EditorStore } from '../../src/core/editorStore'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { applyRedactionResult } from '../../src/core/redactions'
import { snapshotDocument } from '../../src/core/pdf/documentOutput'
import { extractPages, runExport } from '../../src/core/pdf/exportPipeline'
import { metadataBase, readMetadata, setMetadataCommand } from '../../src/core/pdf/metadata'
import { nodeEnv } from './redactionEnv'

async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Mieterin Erika Mustermann', { x: 72, y: 700, size: 12, font })
  doc.setTitle('Mietvertrag Mustermann')
  doc.setAuthor('Erika Mustermann')
  return doc.save()
}

const noEncoder = async () => { throw new Error('no images here') }

test('applying a redaction clears the document info set before it, undoably; the redacted export carries none of it', async () => {
  const bytes = await source(), pages = await inspectPages(bytes, 'fixture'), store = new EditorStore()
  store.restore({ pages, pageSources: [], overlays: [], redactions: [{ id: 'r', pageId: pages[0].id, x: 150, y: 125, width: 120, height: 25, fill: 'black' }] })
  // The dialog writes fields it found in two versions, and what the person typed.
  store.dispatch(setMetadataCommand(undefined, { fields: { title: 'Mietvertrag Mustermann', subject: 'Erika Mustermann, Hauptstraße 1' } }))
  const prepared = await prepareRedaction(bytes, store.state, nodeEnv())
  store.dispatch(applyRedactionResult(store.state, prepared))
  expect(store.state.metadata).toBeUndefined()
  const exported = await runExport({ ...snapshotDocument(bytes, store.state), size: { mode: 'none' } }, noEncoder)
  const info = await readMetadata(exported.original)
  expect(JSON.stringify(info.fields)).not.toMatch(/Mustermann/)
  const extracted = await readMetadata(await extractPages(snapshotDocument(bytes, store.state), [store.state.pages![0].id]))
  expect(JSON.stringify(extracted.fields)).not.toMatch(/Mustermann/)
  store.undo()
  expect(store.state.metadata?.fields.subject).toBe('Erika Mustermann, Hauptstraße 1')
})

test('removing technical details survives the redaction: it only takes more away', async () => {
  const bytes = await source(), pages = await inspectPages(bytes, 'fixture'), store = new EditorStore()
  store.restore({ pages, pageSources: [], overlays: [], redactions: [{ id: 'r', pageId: pages[0].id, x: 150, y: 125, width: 120, height: 25, fill: 'black' }], metadata: { fields: { title: null }, removeTechnical: true } })
  store.dispatch(applyRedactionResult(store.state, await prepareRedaction(bytes, store.state, nodeEnv())))
  expect(store.state.metadata).toEqual({ fields: {}, removeTechnical: true })
})

test('after a redaction the info dialog starts from nothing, not from the unredacted original', async () => {
  const bytes = await source()
  expect((await metadataBase(bytes, false)).fields.author.info).toBe('Erika Mustermann')
  const redacted = await metadataBase(bytes, true)
  expect(JSON.stringify(redacted)).not.toMatch(/Mustermann/)
  expect(redacted.fields.title).toEqual({})
})
