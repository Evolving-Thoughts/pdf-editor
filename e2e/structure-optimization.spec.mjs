// T18: "Ohne Qualitätsverlust verkleinern" (formerly "Verlustfrei verkleinern", "Struktur optimieren") in the real dialog: savings, the unchanged case, and
// that protection and the plain export still work next to it.
import { clickExport, collectErrors, DOWNLOAD, exportProtect, exportSizeOption, pageReady, pdfInput } from './browser-helper.mjs'
import { finishExport } from './export-smoke-helper.mjs'
import { PDFDocument, PDFRawStream, StandardFonts } from 'pdf-lib'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { test } from './smoke-fixtures.mjs'

test('structure-optimization', async ({ launchBrowser, baseURL }) => {
async function wasteful() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const page = doc.addPage([400, 500])
  page.drawText('Bleibt lesbar', { x: 50, y: 420, size: 14, font })
  const stream = doc.context.register(PDFRawStream.of(doc.context.obj({}), new TextEncoder().encode('q Q\n'.repeat(60000))))
  page.node.addContentStream(stream)
  return doc.save({ useObjectStreams: false })
}
async function tight() {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  return doc.save()
}
const textOf = async bytes => {
  const task = getDocument({ data: bytes })
  const pdf = await task.promise
  const text = (await (await pdf.getPage(1)).getTextContent()).items.map(item => item.str).join(' ')
  await task.destroy()
  return text
}

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true })
const errors = []
collectErrors(page, errors)
await page.goto(baseURL ?? 'http://localhost:5199')

let opened = 0
const open = async bytes => {
  const name = `structure-${++opened}.pdf`
  await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: Buffer.from(bytes) })
  await page.waitForFunction(value => document.querySelector('.file-info')?.textContent.includes(value), name)
  await pageReady(page)
}
const startExport = async () => {
  await clickExport(page)
  await exportSizeOption(page, 'lossless').check()
  await page.getByRole('button', { name: 'Export vorbereiten', exact: true }).click()
  await page.getByRole('dialog', { name: 'Export vorbereitet' }).waitFor({ timeout: 60000 })
}
const save = async name => {
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name, exact: true }).click()])
  await finishExport(page)
  return new Uint8Array(readFileSync(await download.path()))
}

await open(await wasteful())
await clickExport(page)
assert.equal(await exportSizeOption(page, 'none').isChecked(), true, 'optimizing stays opt-in')
assert.match(await page.getByRole('radiogroup', { name: 'Dateigröße' }).textContent(), /hängt vom PDF ab, manchmal nichts/)
await exportSizeOption(page, 'lossless').check()
assert.equal(await page.locator('#export-quality').count(), 0, 'lossless mode shows no quality choice')
await page.getByRole('button', { name: 'Abbrechen', exact: true }).click()

await startExport()
assert.match(await page.locator('.export-dialog').innerText(), /% kleiner · ohne Qualitätsverlust/)
const smaller = await save(DOWNLOAD)
assert.match(await textOf(smaller), /Bleibt lesbar/)

// The passphrase step still sits behind the optimized output.
await startExport()
await page.getByRole('button', { name: 'Einstellungen', exact: true }).click()
await exportProtect(page).check()
await page.getByLabel('Export-Passwort').fill('geheim')
await page.getByLabel('Passwort wiederholen').fill('geheim')
await exportSizeOption(page, 'lossless').check()
await page.getByRole('button', { name: 'Export vorbereiten', exact: true }).click()
await page.getByRole('dialog', { name: 'Export vorbereitet' }).waitFor({ timeout: 60000 })
const protectedOutput = await save(DOWNLOAD)
await assert.rejects(textOf(protectedOutput), /[Pp]assword/)

// Nothing to gain: the dialog says so and hands over the unchanged output.
await open(await tight())
await startExport()
assert.match(await page.locator('.export-dialog').innerText(), /Keine Ersparnis/)
await save(DOWNLOAD)

assert.deepEqual(errors, [])
console.log('PASS structure optimization: Einsparung, Passwort, keine Ersparnis')
await browser.close()
})
