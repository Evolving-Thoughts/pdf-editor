// Gemini review 1/2: scanned pages are never lost by „Als PDF öffnen“. Kept the shown document after the question (or the opening
// failed): the pages stay in the scan dialog. Opened without a vault: the new PDF exists only in this tab, so leaving it asks first,
// even without edits.
import { chooseTool, collectErrors, fileMenu, pageReady, pdfInput } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('scan-keep', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5199'

async function onePage(text) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText(text, { x: 60, y: 700, size: 20, font })
  return Buffer.from(await doc.save())
}

const browser = await launchBrowser()
const errors = []
try {
  // Without a vault: nothing is saved, so the questions about unsaved work come.
  const page = await (await browser.newContext({ vault: false, viewport: { width: 1280, height: 1000 } })).newPage()
  collectErrors(page, errors)
  await page.goto(url)
  await pdfInput(page).setInputFiles({ name: 'brief.pdf', mimeType: 'application/pdf', buffer: await onePage('Ein Brief') })
  await pageReady(page)
  // An edit that is not saved (no vault): opening the scan as a new PDF has to ask first.
  await chooseTool(page, 'Stift')
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await page.mouse.move(sheet.x + 120, sheet.y + 200); await page.mouse.down()
  await page.mouse.move(sheet.x + 260, sheet.y + 240, { steps: 6 }); await page.mouse.up()
  await page.keyboard.press('Escape')

  const photo = Buffer.from((await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 700
    const g = canvas.getContext('2d')
    g.fillStyle = '#4a3b30'; g.fillRect(0, 0, 800, 700)
    g.fillStyle = '#f2f2ee'; g.beginPath(); [[230, 60], [600, 90], [640, 650], [170, 620]].forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y)); g.closePath(); g.fill()
    return canvas.toDataURL('image/png')
  })).split(',')[1], 'base64')
  await fileMenu(page, 'Scannen …')
  const scan = page.getByRole('dialog', { name: 'Scannen', exact: true })
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), scan.getByRole('button', { name: 'Foto oder Bild wählen …', exact: true }).click()])
  await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo })
  await scan.getByRole('button', { name: 'Seite übernehmen', exact: true }).click({ timeout: 20_000 })
  await scan.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 20_000 })
  await scan.getByRole('checkbox', { name: /^Danach Text erkennen/ }).uncheck()

  // Gemini 1: „Abbrechen“ in the question keeps the shown document, and the scanned page stays in the dialog.
  const question = page.getByRole('dialog', { name: 'Änderungen nicht gespeichert', exact: true })
  await scan.getByRole('button', { name: 'Als PDF öffnen (1 Seite)', exact: true }).click()
  await question.waitFor()
  await question.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await scan.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 10_000 })
  assert.ok(await scan.isVisible(), 'the scan dialog stays with its page')
  assert.match(await page.evaluate(() => (document.querySelector('.bar-file')?.dataset.tip ?? '')), /^brief\.pdf/, 'the shown document stays')

  // Agreed: the scan opens as a new PDF.
  await scan.getByRole('button', { name: 'Als PDF öffnen (1 Seite)', exact: true }).click()
  await question.getByRole('button', { name: 'Änderungen verwerfen', exact: true }).click()
  await scan.waitFor({ state: 'detached', timeout: 20_000 })
  await pageReady(page)
  assert.match(await page.evaluate(() => (document.querySelector('.bar-file')?.dataset.tip ?? '')), /^Scan /)

  // Gemini 2: the new PDF has no edits, but exists only here: opening another file asks first.
  await pdfInput(page).setInputFiles({ name: 'anderes.pdf', mimeType: 'application/pdf', buffer: await onePage('Etwas anderes') })
  await question.waitFor({ timeout: 10_000 })
  await question.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await question.waitFor({ state: 'detached' })
  assert.match(await page.evaluate(() => (document.querySelector('.bar-file')?.dataset.tip ?? '')), /^Scan /, 'the scanned PDF stays open')

  assert.deepEqual(errors, [])
  console.log('PASS scan-keep: gescannte Seiten bleiben im Dialog, wenn das Öffnen abgelehnt wird; ein gescanntes neues PDF ohne Tresor fragt vor dem Verlassen.')
} finally {
  await browser.close()
}
})
