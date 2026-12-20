// qa: dev-server (test hooks, /src modules or page.route)
// Claude 7: the PDF.js worker cannot be loaded (connection cut on the first visit). Opening says that a part of the app is
// missing, not that the PDF is damaged; once the connection is back, the next opening works without reloading the page.
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('pdf-worker', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Seite eins', { x: 60, y: 700, size: 20, font })
const pdf = { name: 'heil.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, serviceWorkers: 'block' })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(url)
  await page.route(/pdf\.worker/, route => route.abort('internetdisconnected'))
  await pdfInput(page).setInputFiles(pdf)
  const said = page.getByText('Ein Teil der App konnte nicht geladen werden', { exact: false })
  await said.waitFor({ timeout: 30_000 })
  assert.equal(await page.getByText('beschädigt', { exact: false }).count(), 0, 'the PDF is not called damaged')

  await page.unroute(/pdf\.worker/)
  await pdfInput(page).setInputFiles(pdf)
  await pageReady(page)
  assert.equal(await page.locator('.pages .page').count(), 1)

  // The browser reports the refused worker script itself; nothing else may go wrong.
  assert.deepEqual(errors.filter(error => !/pdf\.worker|ERR_INTERNET_DISCONNECTED|Failed to load|net::/i.test(String(error))), [])
  console.log('PASS pdf-worker: fehlender PDF.js-Worker als fehlender Teil der App gesagt, nächstes Öffnen ohne Neuladen')
} finally {
  await browser.close()
}
})
