// Codex/Gemini review 4: history that removes pages while the table view shows the last one must not leave the view on a page
// that no longer exists (it crashed reading its size). The review starts over on a page that is there.
import { chooseTool, closePages, collectErrors, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('table-pages-undo', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
for (const label of ['Erste', 'Zweite']) doc.addPage([595, 842]).drawText(`${label} Seite`, { x: 70, y: 700, size: 12, font })
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
try {
  const p = await browser.newPage({ viewport: { width: 1500, height: 1000 } })
  collectErrors(p, errors)
  p.on('dialog', dialog => void dialog.accept())
  const button = name => p.getByRole('button', { name, exact: true })
  await p.goto(base)
  await pdfInput(p).setInputFiles({ name: 'zwei.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(p)
  // Delete page 2 and undo it: the redo below removes it again while the table view shows it.
  await togglePages(p)
  await p.locator('.page-manager-row').nth(1).click()
  await button('Seite löschen').click(); await button('1 Seite löschen').click()
  await p.waitForFunction(() => document.querySelectorAll('.page-manager-row').length === 1)
  await button('Rückgängig').click()
  await p.waitForFunction(() => document.querySelectorAll('.page-manager-row').length === 2)
  await closePages(p)
  await pageReady(p)

  await chooseTool(p, 'Tabelle exportieren')
  await p.getByRole('heading', { name: 'Tabelle prüfen' }).waitFor()
  if (await button('Nächste Seite').isEnabled()) await button('Nächste Seite').click()
  await p.locator('.table-source-bar').getByText('Seite 2 von 2').waitFor()
  await p.getByRole('button', { name: /^Wiederholen/ }).first().click()
  await p.locator('.table-source-bar').getByText('Seite 1 von 1').waitFor({ timeout: 30_000 })
  assert.deepEqual(errors, [])
  console.log('PASS table-pages-undo: entfernt Wiederholen die gezeigte Seite, beginnt die Tabellenansicht auf einer vorhandenen Seite neu.')
} finally { await browser.close() }
})
