import { PDFDocument, PDFName, PDFDict } from 'pdf-lib'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { expect, test } from 'vitest'
import { findGlyphSources, inspectPageSource, previewPageSource } from '../../src/core/sourceText/mixedPdf'
// @ts-expect-error plain JS fixture builder shared with scripts/make-fixtures.mjs
import { FIRST_PAGE_TEXT, twoSubsetsPdf } from '../../scripts/fixtures/two-subsets.mjs'

async function editFirstPage(bytes: Uint8Array, replacement: string) {
  const a = await inspectPageSource(bytes, 0)
  const run = a.runs.find(r => r.paragraph?.text === FIRST_PAGE_TEXT)!
  return previewPageSource(bytes, { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, replacement)
}
async function pageText(bytes: Uint8Array, pageNumber: number) {
  const task = getDocument({ data: bytes.slice() }), pdf = await task.promise
  const content = await (await pdf.getPage(pageNumber)).getTextContent()
  await task.destroy()
  return content.items.map(i => ('str' in i ? i.str : '')).join('')
}
const fontKeys = async (bytes: Uint8Array, index: number) =>
  ((await PDFDocument.load(bytes)).getPages()[index].node.Resources()!.lookup(PDFName.of('Font'), PDFDict)).keys().map(k => k.toString())

test('a character missing in the paragraph subset is taken from another subset of the same typeface', async () => {
  const bytes: Uint8Array = await twoSubsetsPdf()
  const result = await editFirstPage(bytes, 'Die Ost-West-Straße ist lang und breit.')
  expect(await pageText(result, 1)).toBe('Die Ost-West-Straße ist lang und breit.')
  expect(await fontKeys(result, 0)).toHaveLength(2)
  expect(await fontKeys(result, 1)).toHaveLength(1)
  expect(await pageText(result, 2)).toBe(await pageText(bytes, 2))
  // The changed paragraph stays one paragraph and can be changed again.
  const again = await inspectPageSource(result, 0)
  expect(again.runs.filter(r => r.paragraph?.text === 'Die Ost-West-Straße ist lang und breit.').length).toBeGreaterThan(0)
  const run = again.runs.find(r => r.paragraph?.text === 'Die Ost-West-Straße ist lang und breit.')!
  const second = await previewPageSource(result, { digest: again.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, 'Die Ost-West-Straße ist breit und lang.')
  expect(await pageText(second, 1)).toBe('Die Ost-West-Straße ist breit und lang.')
  expect(await fontKeys(second, 0)).toHaveLength(2)
})
test('a subset with the same name but other outlines is not used: the change is refused', async () => {
  const bytes: Uint8Array = await twoSubsetsPdf({ other: true })
  await expect(editFirstPage(bytes, 'Die Ost-West-Straße ist lang und breit.')).rejects.toThrow(/fehlt in der Originalschrift dieses Absatzes und auch in derselben Schrift anderswo/)
})
test('a character no subset of the typeface has is refused as before', async () => {
  const bytes: Uint8Array = await twoSubsetsPdf()
  await expect(editFirstPage(bytes, 'Die Ost-West-Strasse ist lang – und breit.')).rejects.toThrow(/„–“ fehlt/)
})
test('the inline editor learns which missing characters another subset lends, with outline and width', async () => {
  const bytes: Uint8Array = await twoSubsetsPdf()
  const a = await inspectPageSource(bytes, 0)
  const run = a.runs.find(r => r.paragraph?.text === FIRST_PAGE_TEXT)!
  const reply = await findGlyphSources(bytes, { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, ['ß', '–'])
  expect(reply.absent).toEqual(['–'])
  expect(reply.found.map(([c]) => c)).toEqual(['ß'])
  const font = reply.fonts[reply.found[0][1]]
  expect(font.name).toBe('BBBBBB+NotoSans-Regular')
  expect(font.insertable.map(([c]) => c)).toEqual(['ß'])
  const code = font.insertable[0][1]
  expect(font.outlines.find(([k]) => k === code)?.[1]).toMatch(/^M/)
  expect(font.advances.find(([k]) => k === code)?.[1]).toBeGreaterThan(400)
})
test.each([
  ['a Form XObject', { forms: 1 }],
  ['Form XObjects nested three deep', { forms: 3 }],
  ['a Form XObject whose resources lead back to itself', { forms: 2, cycle: true }],
])('a subset found only in %s lends its character', async (_, options) => {
  const bytes: Uint8Array = await twoSubsetsPdf(options)
  expect(await pageText(bytes, 2)).toBe('Grüße aus der Hauptstraße')
  const a = await inspectPageSource(bytes, 0)
  const run = a.runs.find(r => r.paragraph?.text === FIRST_PAGE_TEXT)!
  const reply = await findGlyphSources(bytes, { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, ['ß'])
  expect(reply.found.map(([c]) => c)).toEqual(['ß'])
  const result = await editFirstPage(bytes, 'Die Ost-West-Straße ist lang und breit.')
  expect(await pageText(result, 1)).toBe('Die Ost-West-Straße ist lang und breit.')
  expect(await fontKeys(result, 0)).toHaveLength(2)
  expect(await pageText(result, 2)).toBe(await pageText(bytes, 2))
})
test('forms nested deeper than the search goes are not looked into', async () => {
  const bytes: Uint8Array = await twoSubsetsPdf({ forms: 14 })
  expect(await pageText(bytes, 2)).toBe('Grüße aus der Hauptstraße')
  const a = await inspectPageSource(bytes, 0)
  const run = a.runs.find(r => r.paragraph?.text === FIRST_PAGE_TEXT)!
  const reply = await findGlyphSources(bytes, { digest: a.digest, runId: run.id, expectedText: run.text, scope: 'paragraph' }, ['ß'])
  expect(reply.absent).toEqual(['ß'])
})
