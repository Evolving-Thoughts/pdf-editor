// qa: dev-server (test hooks, /src modules or page.route)
// Gemini 10: a large photo in the scan dialog. iOS refuses canvases over 16.7 megapixels, so no canvas the size of the photo is
// made, also not where the browser cannot decode the file with createImageBitmap (played here by refusing it for files).
import { collectErrors } from './browser-helper.mjs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('scan-photo', async ({ launchBrowser, baseURL }) => {
const url = baseURL ?? 'http://localhost:5193'
const IOS_CANVAS_LIMIT = 16_777_216

/** Every canvas size the page sets is noted; createImageBitmap refuses files, like a browser that cannot decode them that way. */
const WATCH = `
  window.__largestCanvas = 0
  for (const side of ['width', 'height']) {
    const own = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, side)
    Object.defineProperty(HTMLCanvasElement.prototype, side, { configurable: true, get() { return own.get.call(this) },
      set(value) { own.set.call(this, value); if (window.__watching) window.__largestCanvas = Math.max(window.__largestCanvas, this.width * this.height) } })
  }
  const decode = window.createImageBitmap
  window.createImageBitmap = (source, ...rest) => source instanceof Blob ? Promise.reject(new DOMException('cannot decode', 'InvalidStateError')) : decode(source, ...rest)`

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ viewport: { width: 1000, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.addInitScript(WATCH)
  await page.goto(url)
  // A 6000 × 4000 photo (24 megapixels, like a phone's): a light sheet on a dark table.
  const photo = Buffer.from((await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 6000; canvas.height = 4000
    const g = canvas.getContext('2d'); g.fillStyle = '#333'; g.fillRect(0, 0, 6000, 4000); g.fillStyle = '#fff'; g.fillRect(1500, 500, 3000, 3000)
    return canvas.toDataURL('image/jpeg', 0.8)
  })).split(',')[1], 'base64')
  await page.evaluate(() => { window.__watching = true })

  await page.getByRole('button', { name: 'Mit der Kamera scannen', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Scannen', exact: true })
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), dialog.getByRole('button', { name: 'Foto oder Bild wählen …', exact: true }).click()])
  await chooser.setFiles({ name: 'foto.jpg', mimeType: 'image/jpeg', buffer: photo })
  await dialog.getByRole('button', { name: 'Seite übernehmen', exact: true }).waitFor({ timeout: 30_000 })
  const largest = await page.evaluate(() => window.__largestCanvas)
  assert.ok(largest > 0 && largest <= IOS_CANVAS_LIMIT, `no canvas over the iOS limit: largest ${largest} px`)
  await dialog.getByRole('button', { name: 'Seite übernehmen', exact: true }).click()
  await dialog.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 30_000 })

  assert.deepEqual(errors, [])
  console.log(`PASS scan-photo: 24-MP-Foto ohne createImageBitmap gelesen, größte Leinwand ${largest} px`)
} finally {
  await browser.close()
}
})
