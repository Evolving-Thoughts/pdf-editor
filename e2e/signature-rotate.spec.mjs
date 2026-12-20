// Gemini 14: the signature pad on a phone. Drawn upright (a tall field), then the phone is turned (a 3:1 strip): every stroke
// stays whole in view. A stroke whose pointer capture is lost without a pointerup (palm rejection, a back swipe) is not kept.
import { collectErrors, pageReady, pdfInput, SIGN_BUTTON, signatureDialog, signatureSurface, tabBar } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('signature-rotate', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Vertrag', { x: 60, y: 700, size: 20, font })

const browser = await launchBrowser()
const errors = []
try {
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await phone.newPage()
  collectErrors(page, errors)
  await page.goto(url)
  await pdfInput(page).setInputFiles({ name: 'vertrag.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
  await tabBar(page).getByRole('button', SIGN_BUTTON).tap()
  await signatureDialog(page).waitFor()
  const cdp = await phone.newCDPSession(page)
  const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1, radiusX: 1, radiusY: 1, force: 1 }] })

  // Upright: a stroke low in the tall field.
  const upright = await signatureSurface(page).boundingBox()
  assert.ok(upright.height > upright.width * 0.6, `a tall field upright: ${upright.width}×${upright.height}`)
  await touch('touchStart', upright.x + 60, upright.y + upright.height * 0.85)
  for (let step = 1; step <= 10; step++) { await touch('touchMove', upright.x + 60 + step * 20, upright.y + upright.height * (0.85 - (step % 2) * 0.05)); await page.waitForTimeout(16) }
  await page.waitForTimeout(150)
  await touch('touchEnd')
  assert.equal(await signatureSurface(page).locator('path').count(), 1)

  // Turned: the strip is 3:1; the stroke is still whole in view.
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(() => { const box = document.querySelector('.signature-surface').getBoundingClientRect(); return box.width > box.height * 2 })
  await page.waitForTimeout(100)
  const turned = await signatureSurface(page).boundingBox()
  const stroke = await signatureSurface(page).locator('path').first().boundingBox()
  assert.ok(stroke.y >= turned.y - 1 && stroke.y + stroke.height <= turned.y + turned.height + 1 && stroke.height > 0,
    `the stroke stays in view after turning: ${JSON.stringify(stroke)} in ${JSON.stringify(turned)}`)

  // A stroke whose capture is lost without a pointerup is dropped.
  await page.evaluate(() => {
    const surface = document.querySelector('.signature-surface')
    surface.addEventListener('pointermove', event => { if (surface.hasPointerCapture(event.pointerId)) surface.releasePointerCapture(event.pointerId) }, { once: true })
  })
  await touch('touchStart', turned.x + turned.width * 0.5, turned.y + turned.height * 0.5)
  for (let step = 1; step <= 6; step++) { await touch('touchMove', turned.x + turned.width * 0.5 + step * 15, turned.y + turned.height * 0.5); await page.waitForTimeout(16) }
  await page.waitForTimeout(150)
  await touch('touchEnd')
  await page.waitForTimeout(100)
  assert.equal(await signatureSurface(page).locator('path').count(), 1, 'the interrupted stroke is not kept')

  assert.deepEqual(errors, [])
  console.log('PASS signature-rotate: Striche bleiben beim Drehen ganz sichtbar, ein unterbrochener Strich wird verworfen')
} finally {
  await browser.close()
}
})
