// qa: dev-server (test hooks, /src modules or page.route)
// Claude r3 3: on a first visit the request for the PDF.js worker hangs (weak connection, captive portal). „PDF wird geöffnet …“
// offers „Öffnen abbrechen“: it ends the opening at once, on the start page and over an open document, which stays. Once the
// connection is back, the next opening works without reloading the page. (The deadline itself is a unit test, loadPdfWorker.)
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('pdf-worker-hang', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'

const pdfFile = async (name, pages) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (let index = 0; index < pages; index++) doc.addPage([595, 842]).drawText(`Seite ${index + 1}`, { x: 60, y: 700, size: 20, font })
  return { name, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
}
const one = await pdfFile('eins.pdf', 1), two = await pdfFile('zwei.pdf', 2)

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(url)
  const hang = () => page.route(/pdf\.worker/, () => undefined)
  const opening = page.getByRole('status').filter({ hasText: 'PDF wird geöffnet …' })
  const cancel = page.getByRole('button', { name: 'Öffnen abbrechen', exact: true })

  // On the start page.
  await hang()
  await pdfInput(page).setInputFiles(one)
  await opening.waitFor()
  await page.waitForTimeout(1500)
  assert.equal(await opening.count(), 1, 'still opening: the worker does not arrive')
  await cancel.click()
  await opening.waitFor({ state: 'detached', timeout: 2000 })
  assert.equal(await page.getByRole('alert').count(), 0, 'cancelling is no failure')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'PDF öffnen', 'focus goes back to „PDF öffnen“')
  assert.equal(await page.locator('.pages .page').count(), 0)

  await page.unroute(/pdf\.worker/)
  await pdfInput(page).setInputFiles(one)
  await pageReady(page)
  assert.equal(await page.locator('.pages .page').count(), 1)

  // Over an open document: it stays.
  await hang()
  await pdfInput(page).setInputFiles(two)
  await opening.waitFor()
  await cancel.click()
  await opening.waitFor({ state: 'detached', timeout: 2000 })
  assert.equal(await page.getByRole('alert').count(), 0, 'cancelling is no failure')
  assert.equal(await page.locator('.pages .page').count(), 1, 'the open document stays')
  assert.equal(await page.locator('.pages canvas[data-render-state="ready"]').count(), 1, 'and is shown')
  await page.waitForFunction(() => !!document.activeElement?.closest('.pages .page'), null, { timeout: 2000 })

  await page.unroute(/pdf\.worker/)
  await pdfInput(page).setInputFiles(two)
  await page.waitForFunction(() => document.querySelectorAll('.pages .page').length === 2, null, { timeout: 20_000 })
  await pageReady(page)

  assert.deepEqual(errors.filter(error => !/pdf\.worker|Failed to load|net::/i.test(String(error))), [])
  console.log('PASS pdf-worker-hang: hängender PDF.js-Worker, „Öffnen abbrechen“ beendet das Öffnen sofort, offenes Dokument bleibt')
} finally {
  await browser.close()
}
})
