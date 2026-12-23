// The end of a word that runs off the page: never seen, but it would stay in the file as text.
import { describe, expect, test } from 'vitest'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import { nodeEnv, openView } from './redactionEnv'
import { pageContent } from './redactionRemoveContentHelpers'
import { searchDocument } from '../../src/core/search'
import { pageGlyphs } from '../../src/core/textCover'
import { redactionMarks } from '../../src/core/textRedaction'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction } from '../../src/core/pdf/redactDocument'
import { removeUnderAreas } from '../../src/core/redaction/remove'

async function page(content: string) {
  const doc = await PDFDocument.create(), p = doc.addPage([800, 800]), font = await doc.embedFont(StandardFonts.Courier)
  p.node.setFontDictionary(PDFName.of('F'), font.ref)
  p.node.set(PDFName.of('Contents'), doc.context.register(doc.context.stream(content)))
  return new Uint8Array(await doc.save({ useObjectStreams: false }))
}
/** `text` in Courier 24 (14.4 per letter), its letter number `at` starting at the point given. */
const line = (text: string, degrees: number, at: number, x: number, y: number) => {
  const c = Math.cos(degrees * Math.PI / 180), s = Math.sin(degrees * Math.PI / 180)
  return `BT /F 24 Tf ${[c, s, -s, c].map(v => v.toFixed(5)).join(' ')} ${(x - c * at * 14.4).toFixed(3)} ${(y - s * at * 14.4).toFixed(3)} Tm (${text}) Tj ET`
}
const at = (area: { x: number; y: number; width: number; height: number }) => [{ pageIndex: 0, fill: 'black' as const, ...area }]
const shown = async (bytes: Uint8Array) => [...(await pageContent(bytes)).text.matchAll(/<([\da-f]+)>|\(([^)]*)\)/g)].map(m => m[1] ? Buffer.from(m[1], 'hex').toString('latin1') : m[2]).join('')

describe('a word that runs off the page', () => {
  test.each([172.6, 173, 150, -173])('found in text at %i degrees, no letter of it stays in the file', async degrees => {
    const bytes = await page(line('der Weg il Xqyx', degrees, 14, -3, 400)), view = await openView(bytes), size = await view.size(0), read = await view.text(0)
    await view.destroy()
    const hits = searchDocument([{ pageIndex: 0, fragments: read }], 'Xqyx'), pages = await inspectPages(bytes, 'o')
    expect(hits).toHaveLength(1)
    const redactions = redactionMarks([], hits.map(hit => ({ pageId: pages[0].id, size, polygons: hit.polygons, glyphs: pageGlyphs(read, size) })), 'black')
    const result = await prepareRedaction(bytes, { overlays: [], pages, redactions } as never, nodeEnv())
    expect(result.plans[0].kind).toBe('precise')
    expect((await shown(new Uint8Array(result.source.bytes))).trim()).toBe('der Weg il')
  })
  // Seven letters are shown, however far the rest runs on.
  test.each([
    ['right', 0, 799, 400, { x: 690, y: 390, width: 110, height: 30 }], ['left', 180, 1, 400, { x: 0, y: 380, width: 110, height: 30 }],
    ['top', 90, 400, 799, { x: 380, y: 690, width: 30, height: 110 }], ['bottom', -90, 400, 1, { x: 390, y: 0, width: 30, height: 110 }],
  ] as const)('over the %s edge: the whole rest goes', async (_, degrees, x, y, area) => {
    const { bytes, plans } = await removeUnderAreas(await page(line('Wort Donaudampfschifffahrt', degrees, 12, x, y)), at(area))
    expect(plans[0].kind).toBe('precise')
    expect((await shown(bytes)).trim()).toBe('Wort')
  })
  test.each([['the text matrix', 'BT /F 2400 Tf .01 0 0 .01 700 400 Tm (Wort Donaudampf) Tj (schifffahrtsgesellschaft) Tj ET'], ['the page matrix', '.01 0 0 .01 0 0 cm BT /F 2400 Tf 70000 40000 Td (Wort Donaudampf) Tj (schifffahrtsgesellschaft) Tj ET']])('however small the units of %s are', async (_, content) => {
    const { bytes } = await removeUnderAreas(await page(content), at({ x: 773, y: 390, width: 27, height: 30 }))
    expect((await shown(bytes)).trim()).toBe('Wort')
  })
  test('other lines off the page stay, and so does everything off the page where no area reaches the edge', async () => {
    const lines = `${line('Wort Geheimnis', 0, 8, 799, 400)} ${line('Zeile daneben', 0, 8, 799, 440)}`
    expect(await shown((await removeUnderAreas(await page(lines), at({ x: 745, y: 395, width: 55, height: 20 }))).bytes)).toBe('WortZeile daneben')
    expect(await shown((await removeUnderAreas(await page(lines), at({ x: 745, y: 395, width: 40, height: 20 }))).bytes)).toBe('WorteimnisZeile daneben')
  })
})
