// qa: dev-server (test hooks, /src modules or page.route)
// Leaving a tab on a phone loses nothing that was typed (Claude 1–3, Codex 1, Gemini 1): text in an open textbox is saved after a
// short pause without leaving the field, going out of sight writes a waiting save at once, and closing the tab asks only while
// something would be lost. The tab title never names the file (Claude 5): it lands unencrypted in the browser history.
import { chooseTool, collectErrors, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('leave-save', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create()
doc.addPage([595, 842])
const input = Buffer.from(await doc.save())
const NAME = 'Steuerbescheid-Mustermann.pdf'

const browser = await launchBrowser()
const errors = []
const texts = async page => (await savedDrafts(page)).flatMap(draft => draft.overlays.map(overlay => overlay.text).filter(Boolean))
async function until(check, what, ms = 10_000) {
  const deadline = Date.now() + ms
  while (!await check()) {
    assert.ok(Date.now() < deadline, what)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}
/** The autosave's pauses never end (timers of 0.4–3 s wait forever) until `release`: only an immediate write can save. */
const holdPauses = page => page.evaluate(() => {
  const real = window.setTimeout
  window.__releasePauses = () => { window.setTimeout = real }
  window.setTimeout = (callback, ms, ...rest) => ms >= 400 && ms <= 3000 ? 0 : real(callback, ms, ...rest)
})
const hide = page => page.evaluate(() => {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })
  document.dispatchEvent(new Event('visibilitychange'))
})
/** Whether closing the tab now makes the browser ask; the question is dismissed, the tab stays. */
async function asksOnClose(page) {
  let asked = false
  const onDialog = dialog => { asked = dialog.type() === 'beforeunload'; void dialog.dismiss() }
  page.once('dialog', onDialog)
  await page.close({ runBeforeUnload: true })
  await new Promise(resolve => setTimeout(resolve, 500))
  page.off('dialog', onDialog)
  return asked && !page.isClosed()
}

try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: NAME, mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  assert.ok(!(await page.title()).includes('Mustermann'), `the tab title names no file: ${await page.title()}`)
  await until(async () => (await savedDrafts(page)).length === 1, 'the opened PDF is saved')

  // 1. Typed, not left: saved after a short pause, the field stays focused with its text.
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 120, y: 120 } })
  await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
  await page.keyboard.type('Getippt ohne Abschluss')
  await until(async () => (await texts(page)).includes('Getippt ohne Abschluss'), 'typed text is saved while the field is open')
  assert.equal(await page.evaluate(() => document.activeElement?.matches('.textbox textarea') && document.activeElement.value), 'Getippt ohne Abschluss')
  await until(() => page.locator('.save-line, footer').getByText(/Automatisch gespeichert/).first().isVisible().catch(() => false), 'the line says saved once it is')

  // 2. The pause never comes (the phone puts the tab away first): going out of sight writes at once.
  await holdPauses(page)
  await page.keyboard.type(' und mehr')
  await page.waitForTimeout(300)
  assert.ok(!(await texts(page)).includes('Getippt ohne Abschluss und mehr'), 'held: the pause has not ended')
  // 3. Something waits: closing the tab asks.
  assert.equal(await asksOnClose(page), true, 'closing with a save waiting asks')
  await hide(page)
  await until(async () => (await texts(page)).includes('Getippt ohne Abschluss und mehr'), 'going out of sight saves what was typed')
  assert.equal(await page.evaluate(() => document.activeElement?.value), 'Getippt ohne Abschluss und mehr', 'the field goes on')
  await page.evaluate(() => window.__releasePauses())
  // Everything written: the tab closes without asking.
  assert.deepEqual(errors, [])
  assert.equal(await asksOnClose(page), false, 'nothing waits: closing does not ask')
  assert.ok(page.isClosed())
  console.log('PASS leave-save: getippter Text wird ohne Verlassen des Felds gespeichert, Wegräumen speichert sofort, Schließen fragt nur bei Ungespeichertem, der Titel nennt keine Datei.')
} finally { await browser.close() }
})
