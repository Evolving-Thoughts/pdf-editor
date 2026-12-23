// A document already redacted once, a page of it is deleted, then more is redacted: the images of the deleted page leave the file, but one that a kept page
// shows in full tells nothing of the deleted page and may stay. Anything less certain refuses, as before.
import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, StandardFonts, type PDFRef } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { nodeEnv } from './redactionEnv'

const n = PDFName.of, LOGO = 'q 100 0 0 50 40 300 cm /Logo Do Q ', TEXT = 'BT /F 12 Tf 50 200 Td (Herr Willi geht) Tj ET '
async function run(kept: string, options: { crop?: boolean; smask?: boolean; annot?: boolean; entries?: Record<string, unknown>; square?: boolean; link?: boolean } = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const pixels = Uint8Array.from({ length: 200 }, (_, i) => i), size = { Width: 20, Height: 10, BitsPerComponent: 8, ColorSpace: 'DeviceGray', Type: 'XObject', Subtype: 'Image' }
  const mask = options.smask ? { SMask: doc.context.register(doc.context.flateStream(pixels.map(v => 255 - v), size)) } : {}
  const logo: PDFRef = doc.context.register(doc.context.flateStream(pixels, { ...size, ...mask, ...options.entries } as never)), own = doc.context.register(doc.context.flateStream(pixels.map(v => v ^ 85), size))
  const state = doc.context.register(doc.context.obj({ Type: 'ExtGState', ca: .01 }))
  const wide = doc.context.register(doc.context.obj({ Type: 'ExtGState', LW: 200 })), block = doc.context.register(doc.context.obj({ Type: 'Font', Subtype: 'Type3', FontBBox: [0, 0, 1000, 1000], FontMatrix: [.001, 0, 0, .001, 0, 0], FirstChar: 65, LastChar: 65, Widths: [1000], Encoding: { Type: 'Encoding', Differences: [65, 'A'] }, CharProcs: { A: doc.context.register(doc.context.stream('1000 0 0 0 1000 1000 d1 0 0 1000 1000 re f')) } }))
  const form = doc.context.register(doc.context.stream('0 0 600 400 re W n /Logo Do', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 1, 1], Matrix: [100, 0, 0, 50, 40, 300], Resources: { XObject: { Logo: logo } } }))
  for (const content of [`${LOGO}/Own Do`, kept]) {
    const page = doc.addPage([600, 400]), resources = page.node.normalizedEntries().Resources
    resources.set(n('XObject'), doc.context.obj({ Logo: logo, ...(content === kept ? { Form: form } : { Own: own }) }))
    resources.set(n('Font'), doc.context.obj({ F: font.ref, T: block, Z: { Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica-Bold', FirstChar: 77, LastChar: 77, Widths: [0] } })); resources.set(n('ExtGState'), doc.context.obj({ G: state, W: wide, N: { ca: 1, CA: 1, BM: 'Normal', SMask: 'None', OP: false, op: false, OPM: 1 } }))
    page.node.set(n('Contents'), doc.context.register(doc.context.stream(content)))
    if (options.crop && content === kept) page.setCropBox(80, 0, 520, 400)
    if (options.square && content === kept) page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [30, 290, 150, 360], IC: [1, 1, 1], C: [1, 1, 1] })))
    if (options.link && content === kept) page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [40, 300, 140, 350], Border: [0, 0, 0] })))
    if (options.annot && content === kept) page.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Stamp', Rect: [50, 310, 90, 340], AP: { N: doc.context.register(doc.context.stream('1 g 0 0 40 30 re f', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 40, 30] })) } })))
  }
  const bytes = new Uint8Array(await doc.save({ useObjectStreams: false })), [, page] = await inspectPages(bytes, 'original')
  const redactions = [{ id: 'a', pageId: page.id, x: 74 - (options.crop ? 80 : 0) + (options.crop ? 40 : 0), y: 196, width: 30, height: 16, fill: 'black' }]
  const result = await prepareRedaction(bytes, { overlays: [], pages: [page], redactions, redactionApplied: true } as never, nodeEnv())
  const streams = (await PDFDocument.load(result.source.bytes)).context.enumerateIndirectObjects().flatMap(([, o]) => 'contents' in o ? [Buffer.from((o as never as { contents: Uint8Array }).contents)] : [])
  const holds = async (values: Uint8Array) => { const raw = Buffer.from((doc.context.flateStream(values) as never as { contents: Uint8Array }).contents); return streams.some(s => s.equals(raw)) }
  return { plan: result.plans[0].kind, logo: await holds(pixels), own: await holds(pixels.map(v => v ^ 85)) }
}

describe('after a page was deleted', () => {
  it('an image the kept page shows in full stays, the other images of the deleted page go', async () => {
    expect(await run(LOGO + TEXT)).toEqual({ plan: 'precise', logo: true, own: false })
  })
  it('things drawn beside it or before it change nothing', async () => {
    expect(await run(`1 0 0 rg 0 0 600 400 re f ${LOGO}0 0 600 100 re f 0 0 0 rg ${TEXT}`)).toMatchObject({ logo: true })
  })
  it('text beside it, small text below it, a changed line width and a link on it change nothing', async () => {
    expect(await run(`${LOGO}/W gs BT /F 12 Tf 200 320 Td (Firma) Tj -150 -45 Td [(An) -200 (schrift)] TJ ET ${TEXT}`, { link: true })).toMatchObject({ logo: true })
  })
  it.each([
    ['in a tagged paragraph', `/P <</MCID 0>> BDC ${LOGO}EMC ${TEXT}`], ['as an artifact', `/Artifact <</Type /Pagination>> BDC ${LOGO}EMC ${TEXT}`],
    ['within the frame of the page', `q 0 0 600 400 re W* n ${LOGO}Q ${TEXT}`], ['with a frame of its own', `q 40 300 100 50 re W n ${LOGO}Q ${TEXT}`],
    ['with invisible text on it', `${LOGO}BT 3 Tr /F 12 Tf 50 310 Td (Logo) Tj ET ${TEXT.replace('BT', 'BT 0 Tr')}`],
    ['after a graphics state that changes nothing', `/N gs ${LOGO}${TEXT}`],
  ])('an image %s is shown in full', async (_, kept) => { expect(await run(kept)).toMatchObject({ logo: true, own: false }) })
  it.each<[string, string, Parameters<typeof run>[1]?]>([
    ['under a letter with a thick outline', `${LOGO}q 1 G 1 Tr 200 w BT /F 12 Tf 80 260 Td (l) Tj ET Q ${TEXT}`],
    ['under a letter wider than the font says', `${LOGO}1 g BT /Z 150 Tf -38 270 Td (M) Tj ET 0 g ${TEXT}`],
    ['cut by a frame', `q 40 300 90 50 re W n ${LOGO}Q ${TEXT}`],
    ['cut by a frame that goes on after its W', `q 0 0 600 400 re W* 30 290 200 90 re n ${LOGO}Q ${TEXT}`],
    ['on a layer with a stray name', `/X /OC /L BDC ${LOGO}EMC ${TEXT}`],
    ['cut by a triangle', `q 0 0 m 600 0 l 0 600 l h W n ${LOGO}Q ${TEXT}`],
    ['cut by a turned frame', `q .7 .7 -.7 .7 0 0 cm 0 0 600 400 re W n .714 -.714 .714 .714 0 0 cm ${LOGO}Q ${TEXT}`],
    ['with a layer of its own', LOGO + TEXT, { entries: { OC: { Type: 'OCG', Name: 'Aus' } } }],
    ['as a stencil in the current colour', `1 g ${LOGO}0 g ${TEXT}`, { entries: { ImageMask: true, ColorSpace: null, BitsPerComponent: 1 } }],
    ['under a line whose width a graphics state sets', `${LOGO}/W gs 1 G 0 230 m 600 230 l S ${TEXT}`],
    ['under blocks that are letters of a drawn font', `${LOGO}1 g BT /T 70 Tf 0 290 Td (AAA) Tj ET 0 g ${TEXT}`],
    ['under huge letters', `${LOGO}1 g BT /F 300 Tf 0 250 Td (I) Tj ET 0 g ${TEXT}`],
    ['under text that starts far away', `${LOGO}1 g BT /F 40 Tf 300 310 Td [(M) 9000 (MMM)] TJ ET 0 g ${TEXT}`],
    ['under a form', `${LOGO}/Form Do ${TEXT}`],
    ['under a square of a note without a picture', LOGO + TEXT, { square: true }],
    ['as a hairline', `q 100 0 0 0.01 40 300 cm /Logo Do Q ${TEXT}`],
    ['as a dot', `q 0.01 0 0 0.01 40 300 cm /Logo Do Q ${TEXT}`],
    ['cut by a clip', `q 0 0 100 400 re W n ${LOGO}Q ${TEXT}`],
    ['almost transparent', `q /G gs ${LOGO}Q ${TEXT}`],
    ['painted over in part', `${LOGO}1 g 60 310 20 20 re f 0 g ${TEXT}`],
    ['crossed by a thick line', `${LOGO}30 w 0 280 m 600 280 l S ${TEXT}`],
    ['on a layer', `/OC /L BDC ${LOGO}EMC ${TEXT}`],
    ['reaching over the edge of the page', `q 100 0 0 50 -40 300 cm /Logo Do Q ${TEXT}`],
    ['squeezed to a line', `q 100 0 0 0 40 300 cm /Logo Do Q ${TEXT}`],
    ['only inside a form', `/Form Do ${TEXT}`],
    ['cut by the crop', LOGO + TEXT, { crop: true }],
    ['with a mask of its own', LOGO + TEXT, { smask: true }],
    ['under a stamp', LOGO + TEXT, { annot: true }],
    ['listed but not drawn', TEXT],
  ])('refuses when the kept page shows it %s', async (_, kept, options) => {
    // Listed but not drawn: it leaves with the unused names of the page, so nothing is in the way.
    if (!kept.includes('Do')) return expect(await run(kept, options)).toMatchObject({ logo: false })
    await expect(run(kept, options)).rejects.toThrow(/nicht unterstützt/)
  })
})
