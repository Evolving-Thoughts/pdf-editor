// qa: dev-server (test hooks, /src modules or page.route)
// „Drucken …“ in the export dialog with a stand-in for the browser's PDF viewer: pending redactions lock it, the frame holds the
// finished export and not the original, a browser that refuses says so, and without a PDF viewer there is no button.
import { chooseTool, clickExport, collectErrors, confirmRedaction, exportDialog, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmExportRisks } from './export-smoke-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

const viewer = enabled => {
  Object.defineProperty(Navigator.prototype, 'pdfViewerEnabled', { get: () => enabled })
  window.__prints = []
  const { get, set } = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'src')
  // The headless browser downloads a PDF instead of showing it: the frame stays empty, the file is read here.
  Object.defineProperty(HTMLIFrameElement.prototype, 'src', { get, set(url) {
    if (!String(url).startsWith('blob:')) { set.call(this, url); return }
    this.printed = fetch(url).then(answer => answer.arrayBuffer())
    set.call(this, 'about:blank')
    this.addEventListener('load', () => { this.contentWindow.print = () => {
      if (window.__refusePrint) throw new DOMException('Blocked', 'SecurityError')
      window.__prints.push(this.printed)
    } }, { capture: true, once: true })
  } })
}

test('print', async ({ launchBrowser, baseURL }) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Geheimnis', { x: 60, y: 760, size: 18, font })
  const file = { name: 'brief.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
  const browser = await launchBrowser(), errors = []
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  collectErrors(page, errors)
  let downloads = 0
  page.on('download', () => { downloads++ })
  await page.addInitScript(viewer, true)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles(file)
  await pageReady(page)
  await chooseTool(page, 'Schwärzen')
  const sheet = page.locator('.pages .page').first()
  await sheet.hover({ position: { x: 40, y: 55 } })
  await page.mouse.down()
  await sheet.hover({ position: { x: 300, y: 110 } })
  await page.mouse.up()
  await page.locator('.redaction-overlay').first().waitFor()
  assert.equal(await page.getByRole('button', { name: 'Exportieren', exact: true }).getAttribute('aria-disabled'), 'true', 'a pending redaction locks every way out')
  await page.getByRole('button', { name: 'Schwärzung anwenden …' }).click()
  await confirmRedaction(page)
  await page.locator('.page-rail, nav').getByText('geschwärzt').first().waitFor()

  await clickExport(page)
  await confirmExportRisks(page)
  const print = exportDialog(page).getByRole('button', { name: 'Drucken …', exact: true })
  await page.evaluate(() => { window.__refusePrint = true })
  await print.click()
  await exportDialog(page).getByRole('alert').filter({ hasText: 'Der Browser hat den Druckdialog nicht geöffnet.' }).waitFor()
  await page.evaluate(() => { window.__refusePrint = false })
  await exportDialog(page).getByRole('button', { name: 'Drucken …', exact: true }).click()
  await page.getByRole('heading', { name: 'An den Druckdialog übergeben' }).waitFor()
  const text = await page.evaluate(async () => {
    const { getDocument, GlobalWorkerOptions } = await import('/node_modules/pdfjs-dist/build/pdf.mjs'); GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    const task = getDocument({ data: new Uint8Array(await window.__prints.at(-1)) }), pdf = await task.promise
    const items = (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join('')
    await task.destroy(); return items
  })
  assert.equal(await page.evaluate(() => window.__prints.length), 1)
  assert.ok(!text.includes('Geheimnis'), 'the redacted export is printed, not the original')
  assert.equal(await page.locator('.print-frame').count(), 1, 'the refused frame is gone')
  assert.equal(downloads, 0)
  await page.close()

  const plain = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  await plain.addInitScript(viewer, false)
  await plain.goto(baseURL)
  await pdfInput(plain).setInputFiles(file)
  await pageReady(plain)
  await clickExport(plain)
  await exportDialog(plain).getByRole('button', { name: /herunterladen$/ }).waitFor()
  assert.equal(await exportDialog(plain).getByRole('button', { name: 'Drucken …' }).count(), 0)
  assert.deepEqual(errors, [])
})
