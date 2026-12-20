// qa: dev-server (test hooks, /src modules or page.route)
// T39.7: „Teilen …“ in the export dialog with a stand-in for navigator.share. The share way passes the same clearance as the
// download: pending redactions lock the export, an open point of the check and a missing password stop it, a closed share
// sheet is no failure, and the shared file is the encrypted export. Without file sharing there is no „Teilen …“.
import { chooseTool, clickExport, collectErrors, exportProtect, pageReady, pdfInput } from './browser-helper.mjs'
import { confirmExportRisks } from './export-smoke-helper.mjs'
import { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('share', async ({ launchBrowser, baseURL }) => {
async function source() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Mietvertrag zum Teilen', { x: 60, y: 760, size: 18, font })
  // A permissions dictionary counts as a signature: the check asks before the export (T17).
  doc.catalog.set(PDFName.of('Perms'), doc.context.obj({}))
  return doc.save()
}

const shareStandIn = () => {
  window.__shareCalls = 0
  window.__shareMode = 'ok'
  // Like iOS Safari: the sheet opens only in the task of the press itself ('strict').
  document.addEventListener('click', () => { window.__pressed = true; setTimeout(() => { window.__pressed = false }, 0) }, true)
  navigator.canShare = ({ files } = {}) => !!files?.length && files.every(file => file.type === 'application/pdf')
  navigator.share = async ({ files }) => {
    window.__shareCalls++
    if (window.__shareMode === 'abort') throw new DOMException('Share canceled', 'AbortError')
    if (window.__shareMode === 'strict' && !window.__pressed) throw new DOMException('Must be handling a user gesture', 'NotAllowedError')
    // A locked phone: the sheet never answers.
    if (window.__shareMode === 'hang') return new Promise(() => {})
    const file = files[0], bytes = new Uint8Array(await file.arrayBuffer())
    window.__shared = { name: file.name, type: file.type, head: String.fromCharCode(...bytes.slice(0, 5)), encrypted: new TextDecoder('latin1').decode(bytes).includes('/Encrypt') }
  }
}

const url = baseURL ?? 'http://localhost:5191'
const browser = await launchBrowser()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  collectErrors(page, errors)
  await page.addInitScript(shareStandIn)
  await page.goto(url)
  await pdfInput(page).setInputFiles({ name: 'mietvertrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source()) })
  await pageReady(page)
  const exportButton = page.getByRole('button', { name: 'Exportieren', exact: true })
  const dialog = page.locator('.export-dialog')
  const share = dialog.getByRole('button', { name: 'Teilen …', exact: true })
  const calls = () => page.evaluate(() => window.__shareCalls)

  // Pending redactions lock every export, so sharing cannot start with them either.
  await chooseTool(page, 'Schwärzen')
  
  const sheet = page.locator('.pages .page').first()
  await sheet.hover({ position: { x: 40, y: 160 } })
  await page.mouse.down()
  await sheet.hover({ position: { x: 300, y: 260 } })
  await page.mouse.up()
  await page.locator('.redaction-overlay').first().waitFor()
  assert.equal(await exportButton.getAttribute('aria-disabled'), 'true', 'pending redactions lock the export')
  await exportButton.click({ force: true })
  assert.equal(await dialog.count(), 0, 'no export dialog, so no share, while redactions are pending')
  await page.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).click()
  await page.locator('.redaction-overlay').first().waitFor({ state: 'detached' })

  // The check asks about the signature: sharing waits like the download.
  await clickExport(page)
  await page.locator('.export-check .export-confirm input').first().waitFor()
  assert.equal(await share.isDisabled(), true, 'sharing waits for the open point of the check')
  assert.equal(await dialog.getByRole('button', { name: /herunterladen$/ }).isDisabled(), true)
  await confirmExportRisks(page)
  assert.equal(await share.isDisabled(), false)

  // A missing password stops sharing before anything is handed over.
  await exportProtect(page).check()
  await share.click()
  await dialog.getByRole('alert').filter({ hasText: 'Bitte ein Export-Passwort eingeben.' }).waitFor()
  assert.equal(await calls(), 0)
  await dialog.getByLabel('Export-Passwort', { exact: true }).fill('teilen-geheim')
  await dialog.getByLabel('Passwort wiederholen', { exact: true }).fill('teilen-geheim')

  // Closing the share sheet is no failure: the file waits, ready to share or download.
  await page.evaluate(() => { window.__shareMode = 'abort' })
  await share.click()
  await page.waitForFunction(() => window.__shareCalls === 1)
  await dialog.getByRole('heading', { name: 'Export vorbereitet', exact: true }).waitFor()
  assert.equal(await dialog.getByRole('alert').count(), 0, 'a closed share sheet shows no error')
  assert.equal(await dialog.getByRole('button', { name: /herunterladen$/ }).isDisabled(), false)

  // Shared: the encrypted export under its export name; the dialog says where it went.
  await page.evaluate(() => { window.__shareMode = 'ok' })
  await share.click()
  const done = page.getByRole('dialog', { name: /^Fertig – gespeichert als / })
  await done.waitFor()
  assert.match(await done.innerText(), /An die gewählte App übergeben, mit Passwort geschützt\./)
  const shared = await page.evaluate(() => window.__shared)
  assert.deepEqual(shared, { name: 'mietvertrag-bearbeitet.pdf', type: 'application/pdf', head: '%PDF-', encrypted: true })
  assert.equal(await calls(), 2)
  await done.getByRole('button', { name: 'Schließen', exact: true }).click()

  // Encrypting uses up the press, so the browser refuses the sheet; the next press shares the file kept encrypted at once
  // instead of encrypting again and failing forever (Codex 9, Gemini 3).
  await clickExport(page)
  await confirmExportRisks(page)
  await exportProtect(page).check()
  await dialog.getByLabel('Export-Passwort', { exact: true }).fill('teilen-geheim')
  await dialog.getByLabel('Passwort wiederholen', { exact: true }).fill('teilen-geheim')
  await page.evaluate(() => { window.__shareMode = 'strict'; window.__shared = null })
  await share.click()
  await dialog.getByText('Tippe noch einmal auf „Teilen …“.', { exact: false }).waitFor()
  assert.equal(await calls(), 3)
  await share.click()
  await done.waitFor()
  assert.equal(await calls(), 4)
  assert.equal((await page.evaluate(() => window.__shared))?.encrypted, true, 'the second press shares the encrypted file')
  await done.getByRole('button', { name: 'Schließen', exact: true }).click()

  // A sheet that never answers (phone locked meanwhile): „Abbrechen“ closes the dialog and the editor is usable again (Codex 10, Gemini 2).
  await clickExport(page)
  await confirmExportRisks(page)
  await page.evaluate(() => { window.__shareMode = 'hang' })
  await share.click()
  await page.waitForFunction(() => window.__shareCalls === 5)
  await dialog.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('.workspace')?.hasAttribute('inert'), null, { timeout: 5000 })
  assert.notEqual(await exportButton.getAttribute('aria-disabled'), 'true', 'the export is available again')
  assert.equal(await page.getByRole('dialog', { name: /^Fertig/ }).count(), 0, 'no success after a cancelled share')

  // Without file sharing the dialog offers only the download.
  const plain = await browser.newPage({ viewport: { width: 1280, height: 1000 } })
  collectErrors(plain, errors)
  await plain.addInitScript(() => { navigator.canShare = () => false })
  await plain.goto(url)
  await pdfInput(plain).setInputFiles({ name: 'mietvertrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source()) })
  await pageReady(plain)
  await clickExport(plain)
  await plain.locator('.export-check .export-confirm input').first().waitFor()
  assert.equal(await plain.locator('.export-dialog').getByRole('button', { name: 'Teilen …' }).count(), 0)

  assert.deepEqual(errors, [])
  console.log('PASS share: Schwärzungen sperren, Prüfung und Passwort halten auf, geschlossenes Teilen ist kein Fehler, geteilt wird der verschlüsselte Export, ein verweigertes Teilen klappt beim nächsten Tippen, ein hängendes lässt sich abbrechen, ohne Teilen nur Herunterladen')
} finally {
  await browser.close()
}
})
