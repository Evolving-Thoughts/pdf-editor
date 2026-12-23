// Names a program gave to fonts, resources and marks may hold a redacted word: they become neutral, the page stays text.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import fontkit from '@pdf-lib/fontkit'
import { PDFDict, PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv, openView } from './redactionEnv'

const n = PDFName.of
async function file({ tag = 'P', font = 'F', fontName, form = 'Fm' }: { tag?: string; font?: string; fontName?: string; form?: string }) {
  const doc = await PDFDocument.create()
  doc.registerFontkit(fontkit)
  const page = doc.addPage([400, 300]), embedded = await doc.embedFont(readFileSync('node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'), { subset: false })
  const show = (text: string) => embedded.encodeText(text).toString()
  page.node.setFontDictionary(n(font), embedded.ref)
  page.node.setXObject(n(form), doc.context.register(doc.context.flateStream('0 0 5 5 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 10, 10] })))
  page.node.set(n('Contents'), doc.context.register(doc.context.stream(`/${tag} BMC BT /${font} 12 Tf 50 200 Td ${show('Akte Meier offen')} Tj ET EMC /${tag} <</MCID 0>> BDC BT /${font} 12 Tf 50 100 Td ${show('Bleibt hier')} Tj ET EMC q 1 0 0 1 300 20 cm /${form} Do Q`)))
  await doc.flush()
  if (fontName) for (const [, object] of doc.context.enumerateIndirectObjects()) if (object instanceof PDFDict) for (const key of ['BaseFont', 'FontName']) if (object.has(n(key))) object.set(n(key), n(fontName))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
async function redact(bytes: Uint8Array) {
  const pages = await inspectPages(bytes, 'original')
  // Over „Meier“ only.
  const result = await prepareRedaction(bytes, { overlays: [], pages, redactions: [{ id: 'a', pageId: pages[0].id, x: 79, y: 196, width: 32, height: 14, fill: 'black' }] } as never, nodeEnv())
  const out = new Uint8Array(result.source.bytes), view = await openView(out), text = (await view.text(0)).map(f => f.text).join(' ')
  await view.destroy()
  const doc = await PDFDocument.load(out)
  const all = doc.context.enumerateIndirectObjects().map(([, object]) => object instanceof PDFRawStream ? `${object.dict} ${object.dict.lookup(n('Subtype')) === n('Image') ? '' : new TextDecoder('latin1').decode(decodePDFRawStream(object).decode())}` : String(object)).join('\n')
  return { kind: result.plans[0].kind, text, all }
}

describe('a redacted word in a name a program gave', () => {
  it.each([
    ['a mark', { tag: 'Akte_Meier' }], ['a mark that is the word', { tag: 'Meier' }], ['a mark, escaped', { tag: 'Akte#20Me#69er' }],
    ['a font of its own', { fontName: 'ABCDEF+Meier-Hausschrift' }], ['the name content calls a font by', { font: 'Schrift_Meier' }],
    ['the name content calls a drawing by', { form: 'Logo_Meier' }], ['a drawing called just that', { form: 'Meier' }], ['nothing', {}],
  ])('leaves the file: %s', async (_, names) => {
    const { kind, text, all } = await redact(await file(names))
    expect(kind).toBe('precise')
    expect(text).toContain('Bleibt hier')
    expect(all).not.toMatch(/Meier|Me#69er/i)
  })
})
