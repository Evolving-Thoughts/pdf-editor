// Gemini review 12 (structures): what the secure composition of a redacted document leaves out besides the page content.
import { expect, test } from 'vitest'
import { PDFDocument, PDFName, PDFRawStream, PDFString, decodePDFRawStream } from 'pdf-lib'
import { composePages, inspectPages } from '../../src/core/pdf/pageOperations'

const SECRET = 'GEHEIM-ANHANG'

/** Every object of the file as text, streams decoded: what a reader of the file could find. */
async function everything(bytes: Uint8Array) {
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  return doc.context.enumerateIndirectObjects().map(([, object]) => {
    if (!(object instanceof PDFRawStream)) return object.toString()
    let data = object.contents
    try { data = decodePDFRawStream(object).decode() } catch { /* raw */ }
    return `${object.dict.toString()}\n${Buffer.from(data).toString('latin1')}`
  }).join('\n')
}

test.each([
  ['a page thumbnail', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('Thumb'), doc.context.register(doc.context.stream(SECRET, { Width: 1, Height: 1, ColorSpace: 'DeviceGray', BitsPerComponent: 8 })))],
  ['an associated file (/AF)', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('AF'), doc.context.obj([{ Type: 'Filespec', F: PDFString.of('a.xml'), EF: { F: doc.context.register(doc.context.stream(SECRET, { Type: 'EmbeddedFile' })) } }]))],
  ['article beads (/B)', (doc: PDFDocument, page: PDFDocument['catalog']) => {
    const thread = doc.context.register(doc.context.obj({ Type: 'Thread', I: { Title: PDFString.of(SECRET) } }))
    page.set(PDFName.of('B'), doc.context.obj([doc.context.obj({ Type: 'Bead', T: thread, R: [0, 0, 10, 10] })]))
  }],
  ['a page date (/LastModified)', (_doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('LastModified'), PDFString.of(SECRET))],
  ['a sound annotation', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Sound', Rect: [0, 0, 10, 10], Sound: doc.context.register(doc.context.stream(SECRET, { Type: 'Sound', R: 8000 })) }]))],
  ['a movie annotation', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Movie', Rect: [0, 0, 10, 10], Movie: { F: PDFString.of(SECRET) } }]))],
  ['a 3D annotation', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: '3D', Rect: [0, 0, 10, 10], '3DD': doc.context.register(doc.context.stream(SECRET, { Type: '3D', Subtype: 'U3D' })) }]))],
  ['the name of a link (/NM)', (doc: PDFDocument, page: PDFDocument['catalog']) => page.set(PDFName.of('Annots'), doc.context.obj([{ Type: 'Annot', Subtype: 'Link', Rect: [0, 0, 10, 10], NM: PDFString.of(SECRET) }]))],
])('the secure composition leaves out %s', async (_name, add) => {
  const doc = await PDFDocument.create(), page = doc.addPage([300, 300])
  add(doc, page.node)
  const bytes = await doc.save({ useObjectStreams: false })
  expect(await everything(bytes)).toContain(SECRET)
  const output = await composePages(bytes, [], await inspectPages(bytes, 'x'), { secure: true })
  expect(await everything(output)).not.toContain(SECRET)
})
