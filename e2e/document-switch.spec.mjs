import { chooseTool, collectErrors, discardOpenDialog, fileMenu, openFoil, pageReady, pdfInput, sourceDraftItems } from './browser-helper.mjs'
// T34.1 Dokument wechseln: open drafts in Text ändern are not lost without a question when another file is opened
// (file menu, drop). Cancel keeps everything as it was; Verwerfen opens the file and Text ändern starts over.
// The drafts carry a character the font lacks, so they stay open: a fitting one is taken into the PDF on leaving, like finishing.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { inlineInput, openInline } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('document-switch', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5181'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/document-switch-smoke'
mkdirSync(artifacts, { recursive: true })

async function pdf(text) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText(text, { x: 50, y: 700, size: 12, font, lineHeight: 20 })
  return Buffer.from(await doc.save())
}
const first = { name: 'erstes.pdf', mimeType: 'application/pdf', buffer: await pdf('This paragraph belongs to the first file.') }
const second = { name: 'zweites.pdf', mimeType: 'application/pdf', buffer: await pdf('The second file has its own words.') }
const shown = page => page.evaluate(() => (document.querySelector('.bar-file')?.dataset.tip ?? ''))

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []; collectErrors(page, errors)
async function openByMenu(file) {
  const chooser = page.waitForEvent('filechooser')
  await fileMenu(page, 'PDF öffnen …')
  await (await chooser).setFiles(file)
}
async function dropFile(file) {
  const transfer = await page.evaluateHandle(({ name, bytes }) => {
    const data = new DataTransfer()
    data.items.add(new File([new Uint8Array(bytes)], name, { type: 'application/pdf' }))
    return data
  }, { name: file.name, bytes: [...file.buffer] })
  await page.locator('.app').dispatchEvent('drop', { dataTransfer: transfer })
}
async function draftInSourceText(text) {
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-block-outline').first().waitFor()
  await openInline(page, 0)
  await inlineInput(page).focus()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type(text)
}

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles(first)
  await pageReady(page)
  assert.match(await shown(page), /^erstes\.pdf/)
  await draftInSourceText(' Kept ☺')

  // Opening another file through the menu asks first (before T34.1 the drafts went without a question).
  await openByMenu(second)
  await discardOpenDialog(page).waitFor({ timeout: 5000 })
  await page.screenshot({ path: artifacts + '/question.png' })
  await discardOpenDialog(page).getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await discardOpenDialog(page).waitFor({ state: 'detached' })
  assert.match(await shown(page), /^erstes\.pdf/, 'cancel keeps the document')
  await page.locator('.source-correction').waitFor()
  await openFoil(page)
  assert.equal(await sourceDraftItems(page).count(), 1, 'the draft is still there')

  // Verwerfen opens the file, and Text ändern starts over.
  await openByMenu(second)
  await discardOpenDialog(page).getByRole('button', { name: 'Verwerfen und beenden', exact: true }).click()
  await page.waitForFunction(() => (document.querySelector('.bar-file')?.dataset.tip ?? '').startsWith('zweites.pdf'))
  await pageReady(page)
  assert.equal(await page.locator('.source-correction').count(), 0, 'the new document opens in the document view')

  // A dropped file asks the same.
  await draftInSourceText(' Again ☺')
  await dropFile(first)
  await discardOpenDialog(page).waitFor({ timeout: 5000 })
  await discardOpenDialog(page).getByRole('button', { name: 'Abbrechen', exact: true }).click()
  assert.match(await shown(page), /^zweites\.pdf/, 'cancel keeps the document after a drop')
  await page.screenshot({ path: artifacts + '/kept.png' })
  assert.deepEqual(errors, [])
  console.log('document-switch-smoke: ok')
} catch (problem) {
  await page.screenshot({ path: artifacts + '/failure.png' }).catch(() => undefined)
  throw problem
} finally {
  await browser.close()
}
})
