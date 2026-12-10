// T37: a focus asked for after an action (a closed dialog gives the focus back to „Exportieren“ after the next frame) yields
// to what the person did meanwhile: a double click into a textbox right after „Abbrechen“ keeps its field. The frames are
// held by the test: one frame runs, then the double click, then the rest, so it lands in the same place every time.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/focus-request-smoke.mjs
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, clickExport, collectErrors, exportDialog, launchBrowser, pageReady, pdfInput } from './browser-helper.mjs'

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } }), errors = []
collectErrors(page, errors)
// While `__holdFrames` is set, animation frame callbacks wait: `__stepFrame()` runs those waiting now in one frame (the ones they
// ask for wait again), `__releaseFrames()` all and ends the hold.
await page.addInitScript(() => {
  const frame = window.requestAnimationFrame.bind(window), held = []
  window.requestAnimationFrame = callback => {
    if (!window.__holdFrames) return frame(callback)
    held.push(callback)
    return -held.length
  }
  const cancel = window.cancelAnimationFrame.bind(window)
  window.cancelAnimationFrame = id => { if (id < 0) held[-id - 1] = null; else cancel(id) }
  window.__stepFrame = () => new Promise(resolve => frame(time => { for (const callback of held.splice(0)) callback?.(time); resolve() }))
  window.__releaseFrames = () => { window.__holdFrames = false; for (const callback of held.splice(0)) if (callback) frame(callback) }
})
const field = () => page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'), null, { timeout: 5000 }).then(() => true, () => false)

try {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  await page.goto(process.env.SMOKE_URL ?? 'http://localhost:5199')
  await pdfInput(page).setInputFiles({ name: 'fokus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').click({ position: { x: 100, y: 200 } })
  await page.keyboard.type('Feld')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  for (const how of ['press', 'key']) {
    await clickExport(page)
    await exportDialog(page).locator('.export-check .export-detail').first().waitFor()
    await page.evaluate(() => { window.__holdFrames = true })
    await exportDialog(page).getByRole('button', { name: 'Abbrechen', exact: true }).click()
    await exportDialog(page).waitFor({ state: 'detached' })
    await page.evaluate(() => window.__stepFrame())
    if (how === 'press') {
      await page.locator('.textbox .drag-surface').dblclick({ force: true })
    } else {
      // By keyboard: the textbox's grip, then Enter into its field.
      await page.locator('.textbox').click({ force: true })
      await page.locator('.textbox .textbox-grip').focus()
      await page.keyboard.press('Enter')
    }
    assert.ok(await field(), `${how}: the field has the focus before the frame`)
    await page.evaluate(() => window.__releaseFrames())
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.ok(await page.evaluate(() => document.activeElement?.matches('.textbox textarea')), `${how}: the focus stays in the field after the frame`)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Escape')
  }

  assert.deepEqual(errors, [])
  console.log('PASS a focus asked for after closing the export dialog yields to a double click or Enter into a textbox made meanwhile.')
} finally {
  await browser.close()
}
