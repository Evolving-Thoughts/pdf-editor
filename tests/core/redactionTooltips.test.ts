// A redacted word that a kept form field elsewhere repeats in its tooltip (/TU), as in the real Kindergeldantrag: the page stays
// text, and the person chooses. The cross-check stays as strict as it was: the file without these tooltips has to pass it.
import { describe, expect, test } from 'vitest'
import { PDFDict, PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction, ResidueError, type PreparedRedaction } from '../../src/core/pdf/redactDocument'
import { asksForTooltips, IDLE, publishable, redactionRun } from '../../src/core/redactionRun'
import type { Redaction } from '../../src/core/redactions'
import { withoutTooltips } from '../../src/core/redaction/tooltips'
import { verifyRedaction } from '../../src/core/redaction/verify'
import { nodeEnv } from './redactionEnv'

const WORD = 'MUELLERX', TU = PDFName.of('TU')

async function form(change: (doc: PDFDocument, dicts: PDFDict[]) => void = () => undefined) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const a = doc.addPage([600, 800]), b = doc.addPage([600, 800])
  a.drawText(`Name: ${WORD}`, { x: 40, y: 700, size: 18, font })
  a.drawText('Oeffentlich bleibt dies.', { x: 40, y: 300, size: 18, font })
  const dicts = [a, b, b].map((page, n) => {
    const field = doc.getForm().createTextField(`Feld${n}`)
    field.addToPage(page, { x: 40, y: 600 - n * 40, width: 200, height: 26 })
    return field.acroField.dict
  })
  dicts[0].set(TU, PDFString.of('Angabe zur Person'))
  dicts[1].set(TU, PDFHexString.fromText(`Anschrift von ${WORD} für Rückfragen`))
  dicts[2].set(TU, PDFString.of(`${WORD}: Telefon`))
  change(doc, dicts)
  const bytes = await doc.save(), pages = await inspectPages(bytes, 'tips')
  const marks: Redaction[] = [{ id: 'area', pageId: pages[0].id, x: 30, y: 690, width: 300, height: 30, fill: 'black' }]
  return { bytes, pages, run: (redactions = marks) => prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions }, nodeEnv()), marks }
}
/** Every object of the file as text, with the tooltips taken out into a list. */
async function read(bytes: ArrayBuffer) {
  const doc = await PDFDocument.load(new Uint8Array(bytes), { updateMetadata: false }), tips: string[] = []
  const objects = doc.context.enumerateIndirectObjects().map(([ref, object]) => {
    if (object instanceof PDFDict && object.has(TU)) { tips.push((object.lookup(TU) as PDFString).decodeText()); object.delete(TU) }
    return `${ref} ${object}`
  })
  return { tips, objects }
}
const ready = (result: PreparedRedaction) => redactionRun(redactionRun(IDLE, { type: 'start', runId: 'r', version: 1 }), { type: 'ready', runId: 'r', result })

describe('redacted words in tooltips of fields that stay', () => {
  test('the page stays text; both files differ in nothing but these tooltips', async () => {
    const { run } = await form(), result = await run()
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(result.tooltips).toMatchObject({ words: [WORD], fields: 2, pages: [2] })
    const without = await read(result.source.bytes), kept = await read(result.tooltips!.kept)
    expect(without.tips).toEqual(['Angabe zur Person'])
    expect(kept.tips).toEqual(['Angabe zur Person', `Anschrift von ${WORD} für Rückfragen`, `${WORD}: Telefon`])
    expect(kept.objects).toEqual(without.objects)
    const strict = async (bytes: ArrayBuffer) => (await verifyRedaction(new Uint8Array(bytes), [], { texts: [WORD], structural: true })).findings.filter(f => f.kind === 'canary').length
    expect([await strict(result.source.bytes), await strict(result.tooltips!.kept) > 0]).toEqual([0, true])
  })
  test('a tooltip of a parent field counts once, with the pages of its kids', async () => {
    const { run } = await form((doc, dicts) => {
      const parent = doc.context.register(doc.context.obj({ T: PDFString.of('Gruppe'), TU: PDFString.of(`Block ${WORD}`), Kids: [] })), node = doc.context.lookup(parent, PDFDict)
      const refs = dicts.slice(0, 2).map(dict => doc.context.enumerateIndirectObjects().find(([, object]) => object === dict)![0])
      node.set(PDFName.of('Kids'), doc.context.obj(refs))
      dicts.forEach(dict => dict.delete(TU)); dicts.slice(0, 2).forEach(dict => dict.set(PDFName.of('Parent'), parent))
      doc.getForm().acroForm.dict.set(PDFName.of('Fields'), doc.context.obj([parent]))
    })
    const result = await run()
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(result.tooltips).toMatchObject({ fields: 1, pages: [1, 2] })
  })
  test('the question is not a way around the cross-check: the same word in a field value still stops the run, then only the tooltips are asked about', async () => {
    const { run, marks } = await form(doc => { doc.getForm().getTextField('Feld1').setText(WORD) })
    const error = await run().then(() => null, (problem: unknown) => problem) as ResidueError
    expect(error).toBeInstanceOf(ResidueError)
    expect(error.residues.map(residue => residue.name)).toEqual(['Feld1'])
    const result = await run([...marks, ...error.residues[0].places.map((p, n): Redaction => ({ id: `r${n}`, pageId: p.pageId, x: p.x, y: p.y, width: p.width, height: p.height, fill: 'black' }))])
    expect(result.tooltips).toMatchObject({ fields: 1, pages: [2] })
  })
  test('a word is left out only where it stands inside a longer one, and every wording is shown', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const add = (n: string, tip: string) => { const field = doc.getForm().createTextField(n); field.acroField.dict.set(TU, PDFHexString.fromText(tip)) }
    const words = ['Kind', 'Kindesmissbrauch']
    add('a', 'Verdacht auf Kindesmissbrauch')
    expect((await withoutTooltips(await doc.save(), words))!.kept).toMatchObject({ words: ['Kindesmissbrauch'], texts: ['Verdacht auf Kindesmissbrauch'] })
    add('b', 'Name vom Kind')
    expect((await withoutTooltips(await doc.save(), words))!.kept).toMatchObject({ words: ['Kindesmissbrauch', 'Kind'], texts: ['Verdacht auf Kindesmissbrauch', 'Name vom Kind'] })
  })
  test('other capitals, a text object of its own, UTF-8, and a field directly in the page: all go with the choice', async () => {
    const { run } = await form((doc, dicts) => {
      dicts[0].set(TU, PDFString.of(`Feld ${WORD.toLowerCase()}`))
      dicts[1].set(TU, doc.context.register(PDFString.of(`Anschrift ${WORD}`)))
      dicts[2].set(TU, PDFHexString.of(Buffer.from(`\uFEFF${WORD} Müllerin`, 'utf8').toString('hex')))
      doc.getPage(1).node.Annots()!.push(doc.context.obj({ Type: 'Annot', Subtype: 'Widget', FT: 'Tx', T: PDFString.of('direkt'), Rect: [40, 400, 240, 426], TU: PDFString.of(`Direkt ${WORD}`) }))
    })
    const result = await run()
    expect(result.plans.map(plan => plan.kind)).toEqual(['precise'])
    expect(result.tooltips).toMatchObject({ fields: 4, pages: [1, 2] })
    expect(result.tooltips!.texts).toContain(`${WORD} Müllerin`)
    expect(Buffer.from(result.source.bytes).toString('latin1').toLowerCase()).not.toContain(WORD.toLowerCase())
  })
  test('a text object something else still uses stays', async () => {
    const doc = await PDFDocument.create()
    doc.addPage()
    const shared = doc.context.register(PDFString.of(WORD)), field = doc.getForm().createTextField('a').acroField.dict
    field.set(TU, shared); field.set(PDFName.of('V'), shared)
    const out = await PDFDocument.load((await withoutTooltips(await doc.save(), [WORD]))!.bytes)
    expect(out.getForm().getTextField('a').getText()).toBe(WORD)
  })
  test('two boxes of one field count as one', async () => {
    const doc = await PDFDocument.create(), page = doc.addPage(), field = doc.getForm().createTextField('a')
    field.addToPage(page, { x: 10, y: 10 }); field.addToPage(page, { x: 10, y: 90 })
    for (const widget of field.acroField.getWidgets()) widget.dict.set(TU, PDFString.of(WORD))
    expect((await withoutTooltips(await doc.save(), [WORD]))!.kept).toMatchObject({ fields: 1, pageIndices: [0] })
  })
  test('no question without such a tooltip', async () => {
    const { run } = await form((_, dicts) => { dicts.forEach(dict => dict.set(TU, PDFString.of('Angabe'))) })
    expect((await run()).tooltips).toBeUndefined()
  })
  test('nothing is published before the choice, and each choice gives its own file', async () => {
    const { run } = await form(), result = await run(), open = ready(result)
    expect([asksForTooltips(open), publishable(open, 1)]).toEqual([true, null])
    const remove = redactionRun(open, { type: 'tooltips', choice: 'remove' }), keep = redactionRun(remove, { type: 'tooltips', choice: 'keep' })
    expect(publishable(remove, 1)!.source.bytes).toBe(result.source.bytes)
    expect(publishable(keep, 1)!.source).toEqual({ id: result.source.id, bytes: result.tooltips!.kept })
    expect(publishable(keep, 2)).toBeNull()
    // Another state of the document asks again.
    expect(redactionRun(keep, { type: 'changed', version: 2 })).toBe(IDLE)
    expect(publishable(ready({ ...result, tooltips: undefined }), 1)).not.toBeNull()
  })
})
