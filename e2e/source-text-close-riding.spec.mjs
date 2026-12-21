// Review 2 (T28.2): „Beenden“ pressed with the pointer while the page of „Text ändern“ still rides up under the head. A tap does
// not end the ride, so „Beenden“ measures the page where it is laid out, not where the ride draws it for the moment: the document
// gets the place from before opening, as after a finished ride. The ride is held at its start (paused) so the press lands inside it.
import { chooseTool, collectErrors, finishSourceButton, frameDrawn, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('source-text-close-riding', async ({ launchBrowser, baseURL }) => {
const STEADY = 2
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
for (let n = 1; n <= 3; n++) {
  const sheet = doc.addPage([595, 842])
  for (let i = 0; i < 24; i++) sheet.drawText(`Seite ${n}, Zeile ${i + 1}: Die Kaution beträgt drei Monatsmieten.`, { x: 70, y: 760 - i * 24, size: 11, font })
}
const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 768, height: 1024 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://127.0.0.1:5238')
  await pdfInput(page).setInputFiles({ name: 'Mitte.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  await page.locator('.pages .page[data-page-index="2"]').waitFor()
  // The top of page 2 at 45 % of the view: page 2 opens, lower than „Text ändern“ starts it, and rides up.
  await page.locator('.pages').evaluate(el => {
    const second = el.querySelector('.page[data-page-index="1"]'), view = el.getBoundingClientRect()
    el.scrollTop += second.getBoundingClientRect().top - view.top - 0.45 * el.clientHeight
  })
  await frameDrawn(page)
  await page.waitForTimeout(200)
  const docTop = () => page.locator('.pages .page[data-page-index="1"] canvas').evaluate(el => el.getBoundingClientRect().top)
  const before = await docTop()

  // As soon as the ride is set up, it is held near its start: the page is drawn between where it stood and its place.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const scroller = document.querySelector('.source-scroller[data-lead-motion]')
      if (!scroller) return
      observer.disconnect()
      const stage = scroller.querySelector('.source-page-stage')
      for (const ride of stage.getAnimations()) {
        const { delay, duration } = ride.effect.getTiming()
        ride.pause()
        ride.currentTime = delay + duration * 0.1
      }
      document.body.dataset.rideHeld = "1"
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-lead-motion'] })
  })
  await chooseTool(page, 'Text ändern')
  await page.waitForFunction(() => document.body.dataset.rideHeld)
  await page.locator('.source-run-hit').first().waitFor()
  const riding = await page.locator('.source-scroller').evaluate(el => {
    const stage = el.querySelector('.source-page-stage')
    return { motion: el.dataset.leadMotion, shift: new DOMMatrixReadOnly(getComputedStyle(stage).transform).m42 }
  })
  assert.ok(riding.motion === 'ride' && Math.abs(riding.shift) > 20, `the page still rides when „Beenden“ is pressed (${JSON.stringify(riding)})`)

  await finishSourceButton(page).click()
  await page.locator('.source-correction').waitFor({ state: 'detached' })
  await pageReady(page)
  await page.waitForFunction(() => !document.querySelector('.pages[data-lead-motion]'))
  await frameDrawn(page)
  const after = await docTop()
  assert.ok(Math.abs(after - before) <= STEADY, `„Beenden“ during the ride gives the document the place from before opening (${before} → ${after})`)
  assert.deepEqual(errors, [])
  console.log(`PASS source-text-close-riding: „Beenden“ mitten in der Fahrt (${Math.round(riding.shift)} px versetzt gezeichnet) gibt dem Dokument die Stelle von vorher (${Math.round(before)} → ${Math.round(after)})`)
  await context.close()
} finally {
  await browser.close()
}
})
