// T39.8: a watermark through its dialog, on a portrait and a turned page: undo, change, Text ändern underneath, saving and
// opening again, export (text in the page, in the middle as seen).
import { chooseTool, clickExport, collectErrors, draftEntry, fileMenu, openDrafts, pageReady, pdfInput, saveDraft, savedStatus } from './browser-helper.mjs'
import { confirmDefaultExport } from './export-smoke-helper.mjs'
import { checkInPdf, finishSource, openInline, setInlineText } from './source-inline-helper.mjs'
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test } from './smoke-fixtures.mjs'

test('watermark', async ({ launchBrowser, baseURL }) => {
async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  // The paragraph lies right across the middle, where the watermark goes.
  doc.addPage([595, 842]).drawText('Middle paragraph under the watermark.', { x: 120, y: 420, size: 14, font })
  const turned = doc.addPage([400, 600])
  turned.setRotation(degrees(90))
  return doc.save()
}
/** The watermark in the exported file: its start, its turn and the size of the page as seen. */
const marks = async bytes => {
  const task = getDocument({ data: bytes.slice() })
  const pdf = await task.promise, found = []
  for (let number = 1; number <= pdf.numPages; number++) {
    const page = await pdf.getPage(number), viewport = page.getViewport({ scale: 1 })
    for (const item of (await page.getTextContent()).items) {
      if (!item.str.startsWith('Nur zur')) continue
      const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
      const [ax, ay] = viewport.convertToViewportPoint(item.transform[4] + item.transform[0], item.transform[5] + item.transform[1])
      const angle = Math.atan2(-(ay - y), ax - x), width = item.width
      // The middle of the line, half its width along it and a third of a letter up.
      const up = 0.36 * Math.hypot(item.transform[2], item.transform[3])
      const cx = x + Math.cos(angle) * width / 2 - Math.sin(angle) * up, cy = y - Math.sin(angle) * width / 2 - Math.cos(angle) * up
      found.push({ page: number, text: item.str, angle: Math.round(angle * 180 / Math.PI), cx, cy, width: viewport.width, height: viewport.height })
    }
  }
  await task.destroy()
  return found
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
const errors = []
collectErrors(page, errors)
try {
  await page.goto(baseURL ?? 'http://localhost:5199')
  await pdfInput(page).setInputFiles({ name: 'watermark.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source()) })
  await pageReady(page)

  const dialog = () => page.getByRole('dialog', { name: 'Wasserzeichen', exact: true })
  const openDialog = async () => {
    await fileMenu(page, 'Wasserzeichen …')
    await dialog().getByTestId('watermark-preview').waitFor()
  }
  const layers = page.locator('.page .watermark-layer')

  // Setting: the preview shows the line, the dialog says honestly that it can be removed.
  await openDialog()
  assert.match(await dialog().innerText(), /lässt sich mit etwas Aufwand wieder entfernen/)
  await dialog().getByLabel('Text', { exact: true }).fill('Nur zur Vorlage')
  assert.equal(await dialog().getByTestId('watermark-preview').textContent(), 'Nur zur Vorlage')
  await dialog().getByLabel('Deckkraft (%)').fill('40')
  assert.equal(await dialog().getByRole('button', { name: 'Wasserzeichen entfernen' }).count(), 0, 'nothing to remove yet')
  await dialog().getByRole('button', { name: 'Auf 2 Seiten setzen', exact: true }).click()
  await layers.first().waitFor()
  assert.equal(await layers.first().evaluate(svg => getComputedStyle(svg).pointerEvents), 'none', 'the watermark is not picked on the page')
  assert.equal(await layers.first().locator('text').getAttribute('fill-opacity'), '0.4')

  // One undo step each way.
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
  await layers.first().waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click()
  await layers.first().waitFor()

  // Changing: the dialog opens with the watermark's settings and replaces it.
  await openDialog()
  assert.equal(await dialog().getByLabel('Text', { exact: true }).inputValue(), 'Nur zur Vorlage')
  assert.equal(await dialog().getByLabel('Deckkraft (%)').inputValue(), '40')
  await dialog().getByLabel('Größe (pt)').fill('40')
  await dialog().getByRole('button', { name: 'Auf 2 Seiten ändern', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('dialog[open]'))
  assert.equal(await layers.first().locator('text').getAttribute('font-size'), '40')
  assert.equal(await page.locator('.page[data-page-index="0"] .watermark-layer').count(), 1, 'changing replaces, it does not stack')

  // Text ändern: the paragraph under the watermark is free and changes.
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-block-outline').first().waitFor()
  assert.equal(await page.locator('.source-block-locked').count(), 0, 'the watermark locks no paragraph')
  assert.equal(await page.locator('.source-correction .source-refuse').count(), 0, 'nor the page')
  await openInline(page, 'Middle paragraph')
  await setInlineText(page, 'Middle paragraph changed under it.')
  await checkInPdf(page)
  await finishSource(page)
  await layers.first().waitFor()

  // Saved and opened again: the watermark is back, and its dialog knows it.
  await saveDraft(page)
  await savedStatus(page).waitFor()
  await page.reload()
  await openDrafts(page)
  await draftEntry(page, /^watermark\.pdf/).click()
  await pageReady(page)
  await layers.first().waitFor()
  await openDialog()
  assert.equal(await dialog().getByLabel('Text', { exact: true }).inputValue(), 'Nur zur Vorlage')
  await dialog().getByRole('button', { name: 'Abbrechen', exact: true }).click()

  // Export: written into both pages, in the middle of each page as seen, also the turned one.
  const [download] = await Promise.all([page.waitForEvent('download'), (async () => {
    await clickExport(page)
    await confirmDefaultExport(page)
  })()])
  const found = await marks(new Uint8Array(readFileSync(await download.path())))
  assert.deepEqual(found.map(item => [item.page, item.text, item.width, item.height, item.angle]), [[1, 'Nur zur Vorlage', 595, 842, 45], [2, 'Nur zur Vorlage', 600, 400, 45]])
  for (const item of found) {
    assert.ok(Math.abs(item.cx - item.width / 2) <= 3 && Math.abs(item.cy - item.height / 2) <= 3, `centred on page ${item.page}: ${JSON.stringify(item)}`)
  }
  const reading = getDocument({ data: new Uint8Array(readFileSync(await download.path())) }), exported = await reading.promise
  const text = (await (await exported.getPage(1)).getTextContent()).items.map(item => item.str).join(' ')
  assert.match(text, /Middle paragraph changed under it\./, 'the changed text is in the export too')
  await reading.destroy()

  // Removing is one step too.
  await openDialog()
  await dialog().getByRole('button', { name: 'Wasserzeichen entfernen', exact: true }).click()
  await layers.first().waitFor({ state: 'detached' })
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
  await layers.first().waitFor()

  assert.deepEqual(errors, [])
  console.log('PASS watermark: Vorschau, Setzen, Rückgängig, Ändern, Text ändern darunter, Speichern und Öffnen, Export mittig, Entfernen')
} finally {
  await browser.close()
}
})
