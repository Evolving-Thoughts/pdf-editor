// qa: dev-server (test hooks, /src modules or page.route)
// T39.5 and T39.12: from the Redact tool, „Wörter suchen und schwärzen …“ opens the search and „Sensible Daten finden …“ lists
// what it found by kind; the chosen hits become pending areas in one step, names keep their first letter when asked, the bar
// and the export ask about no cut, and the exported file keeps only the initials.
import { chooseTool, collectErrors, confirmRedaction, DOWNLOAD, exportDialog, pdfInput, pendingRedactions } from './browser-helper.mjs'
import { confirmExportRisks, finishExport } from './export-smoke-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('sensitive-redaction', async ({ launchBrowser, baseURL }) => {
const out = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-sensitive-')); mkdirSync(out, { recursive: true })
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), page = doc.addPage([595, 842])
const LINES = ['Name: Max Mustermann', 'IBAN DE89 3704 0044 0532 0130 00', 'Herr Mustermann kommt am Montag.', 'E-Mail max@example.de']
LINES.forEach((line, index) => page.drawText(line, { x: 72, y: 760 - index * 28, size: 14, font }))
const bytes = await doc.save()

const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true }), errors = []
collectErrors(p, errors)
const btn = name => p.getByRole('button', { name, exact: true })
try {
  await p.goto(baseURL ?? 'http://localhost:5220')
  await pdfInput(p).setInputFiles({ name: 'sensibel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
  await p.locator('.pages .page canvas[data-render-state="ready"]').first().waitFor()
  await chooseTool(p, 'Schwärzen')

  // Both ways and „Wörter schwärzen“ wait behind „Text finden“, so the bar keeps one row; „Wörter suchen und schwärzen …“ is the search.
  const find = btn('Text zum Schwärzen finden')
  await find.click()
  assert.equal(await find.getAttribute('aria-expanded'), 'true')
  await p.getByRole('group', { name: 'Text zum Schwärzen finden' }).getByRole('combobox', { name: 'Wörter schwärzen' }).waitFor()
  await btn('Wörter suchen und schwärzen …').click()
  assert.equal(await find.getAttribute('aria-expanded'), 'false', 'choosing a way closes the list')
  await p.getByRole('textbox', { name: 'Suchtext', exact: true }).waitFor()
  await p.getByRole('textbox', { name: 'Suchtext', exact: true }).press('Escape')

  // „Sensible Daten finden …“: what it looks for is said, names only when given.
  await find.click(); await p.keyboard.press('Escape')
  assert.equal(await p.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Text zum Schwärzen finden', 'Esc closes the list back to its button')
  await find.click(); await btn('Sensible Daten finden …').click()
  const dialog = p.getByRole('dialog', { name: 'Sensible Daten finden', exact: true }); await dialog.waitFor()
  assert.match(await dialog.innerText(), /ohne KI/)
  assert.match(await dialog.innerText(), /Namen findet die App nur, wenn du sie hier angibst/)
  await dialog.getByRole('textbox', { name: 'Namen, durch Komma getrennt' }).fill('Max Mustermann')
  await dialog.getByRole('combobox', { name: 'Wörter schwärzen' }).selectOption('initials')
  assert.match(await dialog.innerText(), /Länge des Balkens verrät/)
  await dialog.getByRole('button', { name: 'Suchen', exact: true }).click()
  const results = dialog.getByRole('group', { name: 'Treffer', exact: true }); await results.waitFor()
  const groups = await results.locator('fieldset legend').allInnerTexts()
  assert.deepEqual(groups, ['Namen', 'IBAN', 'E-Mail-Adressen'])
  const names = dialog.getByRole('checkbox', { name: 'Namen (2)', exact: true })
  // One hit off: the group is in between; the e-mail group off entirely.
  await dialog.getByRole('checkbox', { name: 'S. 1: Mustermann', exact: true }).uncheck()
  assert.equal(await names.evaluate(box => box.indeterminate), true)
  await dialog.getByRole('checkbox', { name: 'S. 1: Mustermann', exact: true }).check()
  assert.equal(await names.evaluate(box => box.indeterminate || !box.checked), false)
  await dialog.getByRole('checkbox', { name: 'E-Mail-Adressen (1)', exact: true }).uncheck()
  await p.screenshot({ path: join(out, 'sensitive-dialog.png') })
  await dialog.getByRole('button', { name: '3 Treffer zum Schwärzen vormerken', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  // „Max Mustermann“ → „ax“, „ustermann“; „Mustermann“ → „ustermann“; the IBAN whole: four areas, one step.
  await p.waitForFunction(() => document.querySelectorAll('.redaction-overlay').length === 4)
  assert.equal(await pendingRedactions(p), 4)
  assert.equal(await p.evaluate(() => localStorage.getItem('pdf-editor.redactWordKeep')), 'initials')
  assert.equal(await p.locator('.redaction-bar .redaction-bar-cut').count(), 0, 'initials are no cut')
  await btn('Rückgängig').click()
  await p.waitForFunction(() => document.querySelectorAll('.redaction-overlay').length === 0)
  await btn('Wiederholen').click()
  await p.waitForFunction(() => document.querySelectorAll('.redaction-overlay').length === 4)
  await p.screenshot({ path: join(out, 'sensitive-pending.png') })

  await btn('Schwärzung anwenden …').click()
  const confirm = p.getByRole('dialog', { name: 'Endgültig schwärzen?' }); await confirm.waitFor()
  await confirm.locator('.redaction-plan').waitFor({ timeout: 60_000 })
  assert.equal(await confirm.locator('.redaction-cut').count(), 0, 'no cut question in the confirmation')
  await confirmRedaction(p)
  await p.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))

  const event = p.waitForEvent('download'); await btn('Exportieren').click()
  await p.locator('.export-check .export-redaction-checked').waitFor({ timeout: 60_000 })
  assert.equal(await p.locator('.export-check .export-cut').count(), 0, 'the export asks about no cut')
  await confirmExportRisks(p); await exportDialog(p).getByRole('button', { name: DOWNLOAD }).click()
  const download = await event; await finishExport(p); await download.saveAs(join(out, 'sensibel-geschwaerzt.pdf'))
  const exported = new Uint8Array(readFileSync(join(out, 'sensibel-geschwaerzt.pdf')))
  const text = await p.evaluate(async data => {
    const { getDocument, GlobalWorkerOptions } = await import('/node_modules/pdfjs-dist/build/pdf.mjs')
    GlobalWorkerOptions.workerSrc = '/node_modules/pdfjs-dist/build/pdf.worker.min.mjs'
    const task = getDocument({ data: new Uint8Array(data) }), pdf = await task.promise
    try { return (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(' ').replace(/\s+/g, ' ') } finally { await task.destroy() }
  }, [...exported])
  console.log(`exported text: ${text}`)
  assert.match(text, /Name: M M/)
  assert.match(text, /Herr M kommt am Montag\./)
  assert.match(text, /max@example\.de/, 'the unticked e-mail stays')
  assert.doesNotMatch(text, /ustermann|DE89|3704|\bax\b/)
  assert.deepEqual(errors, [])
  console.log(`sensitive-redaction-smoke passed (${out})`)
} finally { await browser.close() }
})
