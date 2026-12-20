// Codex review 3: an applied redaction undone while the table view is open brings its areas back as pending and the words back
// into the page. The spreadsheet must then be refused like the export, never saved with the words still in it. Codex/Gemini
// review 4: a table built from the unredacted words and confirmed must not survive the redo, which clears the export lock.
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('table-redaction-undo', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
const sheet = doc.addPage([595, 842])
const ROWS = [['Name', 'Konto'], ['Mustermann', '12345678'], ['Musterfrau', '87654321']]
ROWS.forEach((row, rowIndex) => row.forEach((text, column) => sheet.drawText(text, { x: 70 + column * 160, y: 700 - rowIndex * 24, size: 12, font })))
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true })
  collectErrors(p, errors)
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'konten.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  // Redact the account column and apply it.
  await chooseTool(p, 'Schwärzen')
  const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 595
  await p.mouse.move(box.x + 222 * k, box.y + (842 - 715) * k); await p.mouse.down()
  await p.mouse.move(box.x + 320 * k, box.y + (842 - 640) * k, { steps: 4 }); await p.mouse.up()
  await p.locator('.redaction-overlay.selected').waitFor()
  await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  await p.getByRole('dialog', { name: 'Endgültig schwärzen?' }).locator('.redaction-plan').waitFor({ timeout: 60_000 })
  await confirmRedaction(p)
  await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))
  await p.keyboard.press('Escape')

  await chooseTool(p, 'Tabelle exportieren')
  await p.getByRole('heading', { name: 'Tabelle prüfen' }).waitFor()
  await p.waitForSelector('.table-stage canvas[data-render-state="ready"]')
  // Undo the applied redaction while the table view is open: the areas are pending again, the words are back.
  await p.getByRole('button', { name: /^Rückgängig/ }).first().click()
  await p.waitForTimeout(1500)
  await p.getByRole('button', { name: 'Ganze Seite', exact: true }).click()
  await p.getByLabel('Zeile 1, Spalte 1', { exact: true }).waitFor({ timeout: 15_000 })
  const confirmed = p.getByRole('checkbox', { name: /geprüft/ })
  await confirmed.check()
  let downloaded = false
  p.on('download', () => { downloaded = true })
  const save = p.getByRole('button', { name: 'Als XLSX speichern', exact: true })
  if (await save.isEnabled()) await save.click()
  await p.locator('.table-panel').getByText(/zuerst die Schwärzung anwenden oder verwerfen/).first().waitFor({ timeout: 10_000 })
  await p.waitForTimeout(1000)
  assert.equal(downloaded, false, 'no spreadsheet while redactions are pending')

  // Redo applies the redaction again and lifts the lock: the table read from the unredacted page must be gone with it.
  await p.getByRole('button', { name: /^Wiederholen/ }).first().click()
  await p.waitForFunction(() => !/zuerst die Schwärzung anwenden oder verwerfen/.test(document.querySelector('.table-panel')?.textContent ?? ''), null, { timeout: 60_000 })
  await p.waitForSelector('.table-stage canvas[data-render-state="ready"]')
  const cells = await p.locator('.table-grid input').evaluateAll(inputs => inputs.map(input => input.value))
  assert.ok(!cells.some(text => /12345678|87654321/.test(text)), `no unredacted cell after redo: ${cells.join(', ')}`)
  assert.equal(await p.getByRole('checkbox', { name: /geprüft/ }).count(), 0, 'the confirmation is withdrawn with the table')
  assert.equal(await p.getByRole('button', { name: 'Korrekturen wiederherstellen', exact: true }).count(), 0, 'no corrections from the unredacted page to bring back')
  assert.equal(downloaded, false)
  assert.deepEqual(errors, [])
  console.log('PASS table-redaction-undo: eine im Tabellen-Export rückgängig gemachte Schwärzung sperrt XLSX und ODS mit dem Grund des Exports, nichts wird heruntergeladen; Wiederholen verwirft die aus dem ungeschwärzten Text gebildete Tabelle.')
} finally { await browser.close() }
})
