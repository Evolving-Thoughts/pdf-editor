import { describe, expect, it } from 'vitest'
import { PDFDocument, PDFName, PDFOperator, PDFOperatorNames as Ops } from 'pdf-lib'
import { pageSegments } from '../../src/core/formFields/vectors'

async function pageWithForm(formDict: Record<string, unknown> = {}) {
  const doc = await PDFDocument.create(), page = doc.addPage([600, 800]), { context } = doc
  const form = context.flateStream('2 w 50 100 m 250 100 l S', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 600, 800], Resources: {}, Matrix: [1, 0, 0, 1, 0, 10], ...formDict })
  page.node.setXObject(PDFName.of('F1'), context.register(form))
  page.pushOperators(PDFOperator.of(Ops.DrawObject, [PDFName.of('F1')]))
  return doc
}

describe('pageSegments', () => {
  it('reads the lines a compressed form XObject draws, in page space', async () => {
    const doc = await PDFDocument.load(await (await pageWithForm()).save())
    expect(await pageSegments(doc, 0)).toEqual([{ x0: 50, y0: 110, x1: 250, y1: 110, width: 2 }])
  })

  it('draws no lines from a form whose bytes live in another file', async () => {
    const doc = await PDFDocument.load(await (await pageWithForm({ F: 'outside.bin' })).save())
    expect(await pageSegments(doc, 0)).toEqual([])
  })
})
