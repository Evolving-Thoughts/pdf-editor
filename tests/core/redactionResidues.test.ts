// Claude review 3, finding 1: a redacted word that a kept form field or comment elsewhere still holds. The cross-check stays as
// strict as before (nothing is applied), but it says where the word is, and redacting those places too lets the run pass.
import { expect, test } from 'vitest'
import { PDFDocument, PDFString, StandardFonts } from 'pdf-lib'
import { inspectPages } from '../../src/core/pdf/pageOperations'
import { prepareRedaction, ResidueError, VERIFICATION_FAILED } from '../../src/core/pdf/redactDocument'
import type { Redaction } from '../../src/core/redactions'
import { say } from '../../src/i18n'
import { nodeEnv } from './redactionEnv'

const WORD = 'MUELLERX'

async function documentWith(variant: 'fieldvalue' | 'comment' | 'pagecomment') {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const a = doc.addPage([600, 800]), b = doc.addPage([600, 800])
  a.drawText(`Name: ${WORD}`, { x: 40, y: 700, size: 18, font })
  a.drawText('Oeffentlich bleibt dies.', { x: 40, y: 300, size: 18, font })
  if (variant === 'fieldvalue') { const field = doc.getForm().createTextField('Kunde'); field.setText(WORD); field.addToPage(b, { x: 40, y: 600, width: 200, height: 26 }) }
  if (variant === 'comment') b.node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [40, 600, 60, 620], Contents: PDFString.of(`Notiz ${WORD}`) })))
  // A comment in the content of page 2: no field or comment holds it, so nothing can be named.
  if (variant === 'pagecomment') { b.drawText('Seite zwei', { x: 40, y: 700, size: 18, font }); b.pushOperators(); const ctx = doc.context; b.node.set(doc.context.obj('Contents') as never, ctx.register(ctx.flateStream(`% ${WORD}\nq Q`))) }
  const bytes = await doc.save(), pages = await inspectPages(bytes, 'residue')
  const marks: Redaction[] = [{ id: 'area', pageId: pages[0].id, x: 30, y: 690, width: 300, height: 30, fill: 'black' }]
  return { bytes, pages, marks }
}
const run = (bytes: Uint8Array, pages: Awaited<ReturnType<typeof documentWith>>['pages'], redactions: Redaction[]) =>
  prepareRedaction(bytes, { pages, pageSources: [], overlays: [], redactions }, nodeEnv())

test('a redacted word kept as a field value on another page is named with the field and its page, and nothing is applied', async () => {
  const { bytes, pages, marks } = await documentWith('fieldvalue')
  const error = await run(bytes, pages, marks).then(() => null, (problem: unknown) => problem)
  expect(error).toBeInstanceOf(ResidueError)
  const residue = (error as ResidueError)
  expect(residue.residues).toEqual([{ kind: 'field', name: 'Kunde', places: [expect.objectContaining({ pageId: pages[1].id, pageNumber: 2 })] }])
  expect(say(residue.msg, 'de')).toContain('im Formularfeld „Kunde“ auf Seite 2')
  expect(say(residue.msg, 'de')).not.toContain('unter den Bereichen')
  expect(say(residue.msg, 'en')).toContain('in the form field “Kunde” on page 2')
  const place = residue.residues[0].places[0]
  // The widget's rectangle, its border included.
  expect(place).toMatchObject({ x: 39.5, y: 599.5, width: 201, height: 27 })
})

test('a redacted word in a comment on another page is named as a comment there', async () => {
  const { bytes, pages, marks } = await documentWith('comment')
  const error = await run(bytes, pages, marks).then(() => null, (problem: unknown) => problem)
  expect(error).toBeInstanceOf(ResidueError)
  expect((error as ResidueError).residues).toEqual([{ kind: 'comment', name: 'Text', places: [expect.objectContaining({ pageId: pages[1].id, x: 40, y: 600, width: 20, height: 20 })] }])
  expect(say((error as ResidueError).msg, 'de')).toContain('in einem Kommentar auf Seite 2')
})

for (const variant of ['fieldvalue', 'comment'] as const)
  test(`redacting the named places too (${variant}) passes the same cross-check`, async () => {
    const { bytes, pages, marks } = await documentWith(variant)
    const error = await run(bytes, pages, marks).then(() => null, (problem: unknown) => problem) as ResidueError
    const more = error.residues.flatMap(r => r.places.map((p, n): Redaction => ({ id: `residue-${n}`, pageId: p.pageId, x: p.x, y: p.y, width: p.width, height: p.height, fill: 'black' })))
    const prepared = await run(bytes, pages, [...marks, ...more])
    expect(prepared.plans.length).toBe(2)
    const text = Buffer.from(new Uint8Array(prepared.source.bytes)).toString('latin1')
    expect(text.includes(WORD)).toBe(false)
  })

test('a word the app cannot place stays the refusal it was', async () => {
  const { bytes, pages, marks } = await documentWith('pagecomment')
  const error = await run(bytes, pages, marks).then(() => null, (problem: unknown) => problem)
  expect(error).not.toBeInstanceOf(ResidueError)
  expect((error as { msg?: unknown }).msg).toBe(VERIFICATION_FAILED)
})
