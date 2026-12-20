// qa: dev-server (test hooks, /src modules or page.route)
// T37: a PDF chosen as soon as the start screen shows opens, even before React ran the app's effects. In the dev server React
// takes them down and sets them up again once (Strict Mode); that may not count as the app going away. The test holds React's
// scheduled work from the moment the file input is drawn until the file was chosen, so the choice lands before them every time.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/open-early-smoke.mjs
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('open-early', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = []
collectErrors(page, errors)
// React's scheduler runs its work from a MessagePort's onmessage: once the file input is in the page, those runs wait for
// `__release()` (the run React posted while drawing the input included).
await page.addInitScript(() => {
  const own = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage'), held = []
  let holding = false
  Object.defineProperty(MessagePort.prototype, 'onmessage', {
    configurable: true,
    get() { return own.get.call(this) },
    set(handler) {
      own.set.call(this, typeof handler !== 'function' ? handler : function (event) {
        if (!holding) return handler.call(this, event)
        held.push(() => handler.call(this, event))
      })
    },
  })
  window.__release = () => { holding = false; for (const send of held.splice(0)) send() }
  const seen = new MutationObserver(() => {
    if (!document.querySelector('input[accept="application/pdf"]')) return
    seen.disconnect()
    holding = true
    window.__held = true
  })
  seen.observe(document, { childList: true, subtree: true })
})

try {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  await page.goto(baseURL ?? 'http://localhost:5199')
  await page.waitForFunction(() => window.__held)
  await pdfInput(page).setInputFiles({ name: 'frueh.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await page.evaluate(() => window.__release())
  await pageReady(page)
  assert.deepEqual(errors, [])
  console.log('PASS a PDF chosen before the app ran its effects opens.')
} finally {
  await browser.close()
}
})
