// qa: dev-server (test hooks, /src modules or page.route)
// Claude review 3, finding 4: when the export worker's file is missing (404 after an update, offline), the export check, the
// export itself and the redaction's dry run say what opening says: a part of the app did not load, reload the page.
import { chooseTool, clickExport, collectErrors, DOWNLOAD, exportDialog, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('app-part', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const MISSING = /Ein Teil der App konnte nicht geladen werden.*Bitte lade die Seite neu/
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Kontonummer 12345678 bleibt geheim.', { x: 60, y: 700, font, size: 14 })
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  collectErrors(p, errors)
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'teil.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  // From now on the export worker's file is gone.
  await p.route(/export\.worker/, route => route.fulfill({ status: 404, body: 'not found' }))

  await chooseTool(p, 'Schwärzen')
  const page = p.locator('.pages .page').first(), box = await page.boundingBox(), k = box.width / 595
  await p.mouse.move(box.x + 55 * k, box.y + (842 - 718) * k); await p.mouse.down()
  await p.mouse.move(box.x + 300 * k, box.y + (842 - 695) * k, { steps: 4 }); await p.mouse.up()
  await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  const confirm = p.getByRole('dialog', { name: 'Endgültig schwärzen?' })
  await confirm.locator('.redaction-failed').waitFor({ timeout: 30_000 })
  assert.match((await confirm.locator('.redaction-failed').innerText()).replace(/\s+/g, ' '), MISSING)
  await confirm.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await p.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).click()

  await clickExport(p)
  const dialog = exportDialog(p)
  await dialog.getByText(MISSING).first().waitFor({ timeout: 30_000 })
  // Confirmed like any failed check, the export itself says the same.
  for (const box of await dialog.getByRole('checkbox').all()) if (!await box.isChecked()) await box.check()
  await dialog.getByRole('button', { name: DOWNLOAD }).click()
  await p.getByText(MISSING).nth(1).waitFor({ timeout: 30_000 })
  assert.doesNotMatch((await dialog.innerText()).replace(/\s+/g, ' '), /Die Prüfung konnte nicht abgeschlossen werden/)
  assert.deepEqual(errors, [])
  console.log('PASS app-part: with the export worker missing, the redaction dry run, the export check and the export say that a part of the app did not load and to reload.')
} finally { await browser.close() }
})
