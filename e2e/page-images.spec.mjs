// T39.11: pages as pictures from the export dialog. Pending redactions lock it; after applying, the pictures show the redaction
// burnt in, with and without the foil. All pages come as a ZIP of PNGs at the chosen resolution, a single page as one JPG.
import { chooseTool, clickExport, collectErrors, confirmRedaction, exportSettings, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmExportRisks, finishExport } from './export-smoke-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('page-images', async ({ launchBrowser, baseURL }) => {
async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('GEHEIM-1234', { x: 60, y: 700, size: 20, font })
  doc.addPage([595, 842]).drawText('Seite zwei', { x: 60, y: 700, size: 20, font })
  return doc.save()
}
const pngSize = bytes => ({ width: new DataView(bytes.buffer, bytes.byteOffset).getUint32(16), height: new DataView(bytes.buffer, bytes.byteOffset).getUint32(20) })
function jpegSize(bytes) {
  for (let i = 2; i < bytes.length;) {
    const marker = bytes[i + 1], length = bytes[i + 2] * 256 + bytes[i + 3]
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { width: bytes[i + 7] * 256 + bytes[i + 8], height: bytes[i + 5] * 256 + bytes[i + 6] }
    i += 2 + length
  }
  return null
}

const url = baseURL ?? 'http://localhost:5191'
const browser = await launchBrowser()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
  collectErrors(page, errors)
  await page.goto(url)
  await pdfInput(page).setInputFiles({ name: 'bilder.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source()) })
  await pageReady(page)
  const btn = name => page.getByRole('button', { name, exact: true })
  const dialog = page.locator('.export-dialog')

  // A pending area over the text: the export, and with it the pictures, stays locked.
  await chooseTool(page, 'Schwärzen')
  const sheet = page.locator('.pages .page').first()
  const scale = (await sheet.boundingBox()).width / 595
  await sheet.hover({ position: { x: 50 * scale, y: 118 * scale } })
  await page.mouse.down()
  await sheet.hover({ position: { x: 260 * scale, y: 150 * scale } })
  await page.mouse.up()
  await page.locator('.redaction-overlay').first().waitFor()
  assert.equal(await btn('Exportieren').getAttribute('aria-disabled'), 'true', 'pending redactions lock the pictures too')
  await btn('Exportieren').click({ force: true })
  assert.equal(await dialog.count(), 0)

  // Applied: the text is removed from the page content.
  await btn('Schwärzung anwenden …').click()
  await confirmRedaction(page)
  await page.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))

  const pictures = async ({ chosen, format, dpi, foil = true }) => {
    await clickExport(page)
    await confirmExportRisks(page)
    await exportSettings(page)
    await dialog.getByRole('radio', { name: /^Seiten als Bilder/ }).check()
    if (chosen) {
      await dialog.getByRole('radio', { name: 'Nur diese Seiten', exact: true }).check()
      await dialog.getByLabel('Seitenzahlen', { exact: true }).fill(chosen)
    }
    await dialog.getByRole('radio', { name: format, exact: true }).check()
    await dialog.getByRole('radio', { name: new RegExp(`\\(${dpi} dpi\\)$`) }).check()
    if (!foil) await dialog.getByRole('checkbox', { name: /^Mit Folie/ }).uncheck()
    const [download] = await Promise.all([page.waitForEvent('download'), btn('Bilder speichern').click()])
    await finishExport(page)
    return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) }
  }
  /** The colour of one pixel, decoded by the browser. */
  const pixel = (bytes, x, y) => page.evaluate(async ([data, x, y]) => {
    const bitmap = await createImageBitmap(new Blob([new Uint8Array(data)], { type: 'image/png' }))
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height), context = canvas.getContext('2d')
    context.drawImage(bitmap, 0, 0)
    return [...context.getImageData(x, y, 1, 1).data.slice(0, 3)]
  }, [[...bytes], x, y])

  // All pages, PNG at 72 dpi, without the foil: a ZIP with one picture per page, the redaction black in the first.
  const all = await pictures({ format: 'PNG', dpi: 72, foil: false })
  assert.match(all.name, /^bilder-.*-Bilder\.zip$/)
  const entries = unzipSync(all.bytes)
  const names = Object.keys(entries)
  assert.equal(names.length, 2)
  assert.match(names[0], /-Seite-1\.png$/)
  assert.deepEqual(Object.values(entries).map(pngSize), [{ width: 595, height: 842 }, { width: 595, height: 842 }])
  const black = await pixel(entries[names[0]], 150, 134)
  assert.ok(black.every(value => value < 60), `the applied redaction is in the picture: ${black}`)
  assert.ok((await pixel(entries[names[0]], 400, 600)).every(value => value > 240), 'the rest of the page is white paper')

  // One chosen page as JPG at 150 dpi: a single file, no ZIP.
  const one = await pictures({ chosen: '2', format: 'JPG', dpi: 150 })
  assert.match(one.name, /-Seite-2\.jpg$/)
  assert.deepEqual(jpegSize(one.bytes), { width: 1240, height: 1754 })

  // A page list that is no page of the document is refused with a reason, nothing is saved.
  await clickExport(page)
  await confirmExportRisks(page)
  await exportSettings(page)
  await dialog.getByRole('radio', { name: /^Seiten als Bilder/ }).check()
  await dialog.getByRole('radio', { name: 'Nur diese Seiten', exact: true }).check()
  await dialog.getByLabel('Seitenzahlen', { exact: true }).fill('3')
  await btn('Bilder speichern').click()
  await dialog.getByRole('alert').filter({ hasText: 'Bitte Seitenzahlen dieses Dokuments eingeben' }).waitFor()
  await page.screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? (await import('node:os')).tmpdir()}/page-images-dialog.png` })
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click()

  assert.deepEqual(errors, [])
  console.log('PASS page images: Schwärzungen sperren, angewendete Schwärzung im Bild, ZIP mit PNG in Seitengröße, einzelne Seite als JPG, falsche Seiten abgelehnt')
} finally {
  await browser.close()
}
})
