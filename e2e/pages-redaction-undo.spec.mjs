// Codex r4 1: an applied redaction undone inside the page manager (Strg+Z) brings its areas back as pending; „Extrahieren“
// must then refuse like the export, never save the page with the words still in it.
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('pages-redaction-undo', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Kontonummer 12345678 bleibt geheim.', { x: 60, y: 700, font, size: 14 })
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
  collectErrors(p, errors)
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'geheim.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  await chooseTool(p, 'Schwärzen')
  const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 595
  await p.mouse.move(box.x + 55 * k, box.y + (842 - 718) * k); await p.mouse.down()
  await p.mouse.move(box.x + 300 * k, box.y + (842 - 695) * k, { steps: 4 }); await p.mouse.up()
  await p.locator('.redaction-overlay.selected').waitFor()
  await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  await p.getByRole('dialog', { name: 'Endgültig schwärzen?' }).locator('.redaction-plan').waitFor({ timeout: 60_000 })
  await confirmRedaction(p)
  await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))
  await p.keyboard.press('Escape')

  await togglePages(p)
  await p.locator('.page-manager-row').first().waitFor()
  await p.locator('.page-manager-row').first().click()
  await p.keyboard.press('Control+z')
  // The undo is real: the area is pending again.
  await p.waitForFunction(() => /Bereich/.test(document.querySelector('.redaction-bar .redaction-state strong')?.textContent ?? '') || !!document.querySelector('.redaction-overlay'), null, { timeout: 15_000 })
  let downloaded = false
  p.on('download', () => { downloaded = true })
  await p.getByRole('button', { name: 'Extrahieren', exact: true }).click()
  await p.getByText(/Vorgemerkte Schwärzungen zuerst anwenden oder verwerfen/).first().waitFor({ timeout: 15_000 })
  await p.waitForTimeout(1000)
  assert.equal(downloaded, false, 'nothing is saved while redactions are pending')
  assert.deepEqual(errors, [])
  console.log('PASS pages-redaction-undo: an applied redaction undone in the page manager blocks „Extrahieren“ with the export\'s reason, nothing is downloaded.')
} finally { await browser.close() }
})
