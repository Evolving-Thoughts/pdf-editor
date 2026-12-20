// Gemini 14: a drag of a freehand line (a group drag on the page) whose pointer capture is lost without a pointercancel (screen
// lock, an OS gesture) ends: the line rests where it was, no ghost stays, and the next drag works.
import { chooseTool, collectErrors, pageReady, pdfInput, returnToSelection, steadyBox } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('lost-capture', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Seite eins', { x: 60, y: 700, size: 20, font })
doc.addPage([595, 842]).drawText('Seite zwei', { x: 60, y: 700, size: 20, font })

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(url)
  await pdfInput(page).setInputFiles({ name: 'zwei.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)

  const sheet = await page.locator('.pages .page[data-page-index="0"]').boundingBox()
  await chooseTool(page, 'Stift')
  await page.mouse.move(sheet.x + 100, sheet.y + 300)
  await page.mouse.down()
  await page.mouse.move(sheet.x + 300, sheet.y + 300, { steps: 20 })
  await page.mouse.up()
  await returnToSelection(page)
  const stroke = page.locator('.pages .stroke').first()
  const before = await stroke.boundingBox()

  // Press on the line and drag; the capture is lost midway (no pointerup, no pointercancel).
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 6 })
  const lost = await page.evaluate(() => {
    const holder = [...document.querySelectorAll('.page')].find(element => element.hasPointerCapture(1))
    holder?.releasePointerCapture(1)
    return !!holder
  })
  assert.ok(lost, 'the page held the capture of the drag')
  await page.mouse.move(before.x + before.width / 2 + 200, before.y + before.height / 2 + 200, { steps: 6 })
  await page.mouse.up()
  // The line glides back from where the drag had carried it; under load that outlasts any fixed wait.
  await steadyBox(stroke)
  assert.equal(await page.locator('.carry-ghost').count(), 0, 'no ghost stays')
  const rested = await stroke.boundingBox()
  assert.ok(Math.abs(rested.x - before.x) < 1 && Math.abs(rested.y - before.y) < 1, `the line rests where it was: ${JSON.stringify(rested)} vs ${JSON.stringify(before)}`)

  // The next drag works.
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2)
  await page.mouse.down()
  await page.mouse.move(before.x + before.width / 2 + 60, before.y + before.height / 2 + 40, { steps: 6 })
  await page.mouse.up()
  await page.waitForFunction(old => {
    const box = document.querySelector('.pages .stroke')?.getBoundingClientRect()
    return box && Math.abs(box.x - old.x - 60) < 3 && Math.abs(box.y - old.y - 40) < 3
  }, before, { timeout: 5000 })

  assert.deepEqual(errors, [])
  console.log('PASS lost-capture: verlorene Zeiger-Erfassung beendet das Ziehen eines Strichs, kein Geist, nächstes Ziehen geht')
} finally {
  await browser.close()
}
})
