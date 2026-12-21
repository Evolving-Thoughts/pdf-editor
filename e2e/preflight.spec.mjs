// T17: the export dialog reports risks, locks export until they are confirmed,
// and leaves document and draft untouched when cancelled.
import { chooseTool, clickExport, collectErrors, exportDialog, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
import { finishExport } from './export-smoke-helper.mjs'
import { PDFDocument, PDFHexString, PDFName, PDFString, StandardFonts } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test } from './smoke-fixtures.mjs'

test('preflight', async ({ launchBrowser, baseURL }) => {
const key = PDFName.of
async function plain() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([400, 500]).drawText('Inhalt', { x: 50, y: 420, size: 14, font })
  return doc
}
async function signed() {
  const doc = await plain()
  const signature = doc.context.register(doc.context.obj({ Type: 'Sig', Filter: 'Adobe.PPKLite', Contents: PDFHexString.of('00') }))
  const field = doc.context.register(doc.context.obj({ FT: 'Sig', T: PDFString.of('Unterschrift'), V: signature }))
  doc.catalog.set(key('AcroForm'), doc.context.obj({ Fields: [field], SigFlags: 3 }))
  return doc.save()
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
const errors = []
collectErrors(page, errors)
await page.goto(baseURL ?? 'http://localhost:5199')

let opened = 0
const open = async bytes => {
  const name = `check-${++opened}.pdf`
  await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
  await page.waitForFunction(value => document.querySelector('.file-info')?.textContent.includes(value), name)
  await pageReady(page)
}
const dialog = () => exportDialog(page)
const exportButton = () => dialog().locator('.export-primary')
// Typing starts only once the field has the focus: under load the keys otherwise go to the page (seen once in qa:ci, T34.5).
// The export dialog is modal: while it still closes, the page is inert and the double click goes nowhere (qa:ci, T35.2).
const editTextbox = async () => {
  await dialog().waitFor({ state: 'detached' })
  await page.locator('.textbox .drag-surface').dblclick({ force: true })
  await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
}
const openExport = async () => {
  await clickExport(page)
  await dialog().locator('.export-check .export-detail').first().waitFor()
}

// A plain document exports without extra questions.
await open(await (await plain()).save())
await openExport()
assert.match(await dialog().locator('.export-check').textContent(), /Geprüft: keine Probleme gefunden/)
assert.match(await dialog().locator('.export-check').textContent(), /keine Sicherheits- oder Konformitätsbestätigung/)
assert.equal(await exportButton().isEnabled(), true)
await dialog().getByRole('button', { name: 'Abbrechen', exact: true }).click()

// A signature is named on opening and has to be confirmed before exporting.
await open(await signed())
await page.waitForSelector('text=Dieses PDF ist digital signiert')
await openExport()
assert.equal(await exportButton().isEnabled(), false, 'unconfirmed risk locks the export')
await dialog().getByRole('checkbox', { name: /Signatur wird dadurch ungültig/ }).check()
assert.equal(await exportButton().isEnabled(), true)
// T26.14: what a signature is waits under „Mehr dazu“, folded; opening it does not confirm anything.
const more = dialog().locator('.export-check .more-about').first()
assert.equal(await more.getAttribute('open'), null, '„Mehr dazu“ starts folded')
await more.locator('summary').click()
assert.match(await more.locator('p').innerText(), /Echtheitssiegel/)
await dialog().getByRole('button', { name: 'Abbrechen', exact: true }).click()

// An unsupported character is shown with text and font; nothing is replaced unasked.
await open(await (await plain()).save())
await chooseTool(page, 'Ausfüllen')
await page.locator('.page').click({ position: { x: 100, y: 200 } })
await page.keyboard.type('Widerstand 5 Ω gemessen')
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await openExport()
const issues = await dialog().locator('.export-text-issues').textContent()
assert.match(issues, /Seite 1/)
assert.match(issues, /„Ω“ fehlt in Helvetica/)
assert.match(issues, /iderstand 5 Ω gemessen/)
assert.equal(await exportButton().isEnabled(), false)

// Jump to the text, correct it, and the problem is gone: check and export share one state.
await dialog().getByRole('button', { name: 'Zur Stelle', exact: true }).click()
await page.waitForSelector('.textbox textarea')
assert.equal(await dialog().count(), 0)
await editTextbox()
await page.keyboard.press('Control+a')
await page.keyboard.type('Widerstand 5 Ohm gemessen')
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await openExport()
assert.equal(await dialog().locator('.export-text-issues').count(), 0)
await dialog().getByRole('button', { name: 'Abbrechen', exact: true }).click()

// Back to the character: an explicit decision exports the visible replacement.
await editTextbox()
await page.keyboard.press('Control+a')
await page.keyboard.type('Widerstand 5 Ω gemessen')
await page.keyboard.press('Escape')
await page.keyboard.press('Escape')
await openExport()
await dialog().getByRole('checkbox', { name: /durch „\?“ ersetzen/ }).check()
const [download] = await Promise.all([page.waitForEvent('download'), exportButton().click()])
await finishExport(page)
const task = getDocument({ data: new Uint8Array(readFileSync(await download.path())) })
const pdf = await task.promise
const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(' ')
assert.match(text, /Widerstand 5 \? gemessen/)
await task.destroy()

// Cancelling never touched the editor: the box still holds the original character.
assert.equal(await page.locator('.textbox textarea').inputValue(), 'Widerstand 5 Ω gemessen')

// A check that cannot finish hands the decision over. It must not block the export for good.
// A new editing state first, so that no earlier check counts for this one.
await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
await page.evaluate(() => {
  window.Worker = class extends window.Worker {
    postMessage(job, ...options) {
      if (job?.kind === 'preflight') this.onerror?.(new ErrorEvent('error'))
      else super.postMessage(job, ...options)
    }
  }
})
await clickExport(page)
await dialog().getByRole('checkbox', { name: /Prüfung konnte nicht abgeschlossen/ }).check()
const [fallback] = await Promise.all([page.waitForEvent('download', { timeout: 15_000 }), exportButton().click()])
await finishExport(page)
assert.ok(readFileSync(await fallback.path()).length > 0)

// Extracting asks about the same risks, and a cancel leaves everything as it was.
await page.reload()
await open(await signed())
await togglePages(page)
await page.getByRole('button', { name: 'Alle auswählen', exact: true }).click()
const check = page.getByRole('group', { name: 'Extrahieren bestätigen', exact: true })
await page.getByRole('button', { name: 'Extrahieren', exact: true }).click()
await check.getByText(/Signatur wird dadurch ungültig/).waitFor()
await check.getByRole('button', { name: 'Abbrechen', exact: true }).click()
assert.equal(await check.count(), 0)
await page.getByRole('button', { name: 'Extrahieren', exact: true }).click()
const [extracted] = await Promise.all([page.waitForEvent('download'), check.getByRole('button', { name: 'Trotzdem speichern', exact: true }).click()])
assert.match(extracted.suggestedFilename(), /\.pdf$/)
assert.deepEqual(errors, [])
console.log('PASS preflight: Signatur, Zeichen, Sprung zur Stelle, Bestätigung, Abbruch')
await browser.close()
})
