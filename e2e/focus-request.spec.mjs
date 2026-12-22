// qa: dev-server (test hooks, /src modules or page.route)
// T37: a focus asked for after an action (a closed dialog gives the focus back to „Exportieren“, a drawn redaction area takes
// it, after the next frame) yields to what the person did meanwhile: a double click into a textbox right after „Abbrechen“
// keeps its field, Tab right after drawing keeps where it went. The frames are held by the test (for the dialog: one frame
// runs, then the double click, then the rest), so each lands in the same place every time.
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, clickExport, collectErrors, exportDialog, pageReady, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('focus-request', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } }), errors = []
collectErrors(page, errors)
// While `__holdFrames` is set, animation frame callbacks wait: `__stepFrame()` runs those waiting now in one frame (the ones they
// ask for wait again), `__releaseFrames()` all and ends the hold.
await page.addInitScript(() => {
  // The dev server hands out more modules than the browser remembers by itself (250); `__appModule` looks them up.
  performance.setResourceTimingBufferSize(5000)
  const frame = window.requestAnimationFrame.bind(window), held = []
  window.requestAnimationFrame = callback => {
    if (!window.__holdFrames) return frame(callback)
    held.push(callback)
    return -held.length
  }
  const cancel = window.cancelAnimationFrame.bind(window)
  window.cancelAnimationFrame = id => { if (id < 0) held[-id - 1] = null; else cancel(id) }
  window.__stepFrame = () => new Promise(resolve => frame(time => { for (const callback of held.splice(0)) callback?.(time); resolve() }))
  // Listeners on the window by type, to see that a request takes down what it set up.
  const add = window.addEventListener.bind(window), remove = window.removeEventListener.bind(window), listening = {}
  window.addEventListener = (type, ...rest) => { listening[type] = (listening[type] ?? 0) + 1; return add(type, ...rest) }
  window.removeEventListener = (type, ...rest) => { listening[type] = (listening[type] ?? 0) - 1; return remove(type, ...rest) }
  // And the observers a request sets up while it waits (known by what they watch).
  const watching = new Set(), observe = MutationObserver.prototype.observe, disconnect = MutationObserver.prototype.disconnect
  MutationObserver.prototype.observe = function (target, options) {
    if (options?.attributeFilter?.join() === 'hidden,class,inert') watching.add(this)
    return observe.call(this, target, options)
  }
  MutationObserver.prototype.disconnect = function () { watching.delete(this); return disconnect.call(this) }
  window.__listening = () => ({ ...listening, observers: watching.size })
  // The module of the app itself, as the dev server handed it out (after an edit with `?t=…`): importing it bare would load a
  // second one with its own requests.
  window.__appModule = name => performance.getEntriesByType('resource').map(entry => entry.name).filter(url => new URL(url).pathname === `/src/ui/${name}.ts`).at(-1)
  window.__releaseFrames = () => { window.__holdFrames = false; for (const callback of held.splice(0)) if (callback) frame(callback) }
})
const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
/** The newest focus request (or the one kept as `which`) as the dev server shows it: how it ended, and that it took down its
 *  listeners, key entry and frame. */
async function ended(why, step, which = '__focusRequest') {
  const { state, open } = await page.evaluate(which => window[which](), which)
  assert.deepEqual({ ...state, open }, { kind: 'dropped', why, open: false }, step)
}
/** A request for `#later`, which is not there yet: after the frame it waits for it (made with the app's own module). */
async function waitForLater(step) {
  await page.evaluate(async () => {
    const { focusWhenShown } = await import(window.__appModule('focusWhenShown'))
    focusWhenShown(() => document.getElementById('later'))
  })
  await settle()
  assert.equal((await page.evaluate(() => window.__focusRequest())).state.kind, 'waiting', step)
  await page.evaluate(() => { window.__waitingRequest = window.__focusRequest })
}
/** `#later` comes: a request still waiting would focus it. */
async function laterComes() {
  await page.evaluate(() => { const later = Object.assign(document.createElement('button'), { id: 'later', textContent: 'später' }); document.body.append(later) })
  await settle()
  const focused = await page.evaluate(() => document.activeElement?.id === 'later')
  await page.evaluate(() => document.getElementById('later').remove())
  return focused
}
const field = () => page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'), null, { timeout: 5000 }).then(() => true, () => false)

try {
  const doc = await PDFDocument.create()
  doc.addPage([400, 500])
  await page.goto(baseURL ?? 'http://localhost:5199')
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

  // The focus lost after „Abbrechen“, a press beside the page before the frame: the request ends, „Exportieren“ stays unfocused.
  await clickExport(page)
  await exportDialog(page).locator('.export-check .export-detail').first().waitFor()
  await page.evaluate(() => { window.__holdFrames = true })
  await exportDialog(page).getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await exportDialog(page).waitFor({ state: 'detached' })
  await page.evaluate(() => document.activeElement?.blur())
  await page.mouse.click(200, 900)
  assert.ok(await page.evaluate(() => document.activeElement === document.body), 'the press beside the page leaves the focus on the page body')
  await page.evaluate(() => window.__releaseFrames())
  await settle()
  assert.ok(await page.evaluate(() => !document.activeElement?.matches('.export-button')), 'press: „Exportieren“ does not take the focus after the frame')
  await ended('press', 'press: the request ended with the press')

  // While a request waits for its element: a key ends it, and so does a focus moved without a key (in place of a screen
  // reader's cursor; no real screen reader is driven here).
  await waitForLater('a request for a missing element waits')
  await page.keyboard.press('Shift')
  await ended('key', 'waiting: a key ends it')
  assert.equal(await laterComes(), false, 'waiting: after a key the element coming takes no focus')
  await waitForLater('a request for a missing element waits')
  await page.locator('.export-button').evaluate(el => el.focus())
  await ended('moved', 'waiting: a focus moved without a key ends it')
  assert.equal(await laterComes(), false, 'waiting: after a moved focus the element coming takes no focus')

  // Drawing a redaction area asks for the focus on it; Tab before the frame takes the focus elsewhere, and there it stays.
  await chooseTool(page, 'Schwärzen')
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await page.evaluate(() => { window.__holdFrames = true })
  await page.mouse.move(sheet.x + 60, sheet.y + 300); await page.mouse.down()
  await page.mouse.move(sheet.x + 220, sheet.y + 350, { steps: 4 }); await page.mouse.up()
  await page.locator('.pages .redaction-overlay').waitFor()
  await page.keyboard.press('Tab')
  assert.ok(await page.evaluate(() => { const el = document.activeElement; if (!el || el === document.body) return false; el.dataset.tabbed = ''; return true }), 'Tab moved the focus')
  await page.evaluate(() => window.__releaseFrames())
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.ok(await page.evaluate(() => document.activeElement?.hasAttribute('data-tabbed')), 'tab: the focus stays where Tab took it after the frame')

  // Ten requests in a row, each ending the one before, the last ended by a key while waiting: nothing stays behind (listeners,
  // key entries, observers).
  const kept = () => page.evaluate(async () => {
    const { keyRouter } = await import(window.__appModule('keyRouter'))
    const { pointerdown = 0, focusin = 0, observers } = window.__listening()
    return { pointerdown, focusin, observers, keys: keyRouter.entries.length }
  })
  const before = await kept()
  await page.evaluate(async () => {
    const { focusWhenShown } = await import(window.__appModule('focusWhenShown'))
    for (let i = 0; i < 10; i++) focusWhenShown(() => document.getElementById('later'))
  })
  await settle()
  await page.keyboard.press('Shift')
  await ended('key', 'the last of ten requests waited and ended with a key')
  assert.deepEqual(await kept(), before, 'ten requests leave no listener, key entry or observer behind')

  // A new document dropped in (no press, no key) ends a request still waiting for an element of the old one.
  await page.keyboard.press('Escape')
  await waitForLater('a request for a missing element waits')
  await page.evaluate(() => document.body.focus())
  const next = await PDFDocument.create()
  next.addPage([400, 500])
  await pdfInput(page).setInputFiles({ name: 'neu.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await next.save()) })
  await page.waitForFunction(() => (document.querySelector('.bar-file')?.dataset.tip ?? '').startsWith('neu.pdf'))
  await pageReady(page)
  await ended('document', 'document: the new document ends it', '__waitingRequest')
  assert.equal(await laterComes(), false, 'document: the element coming takes no focus in the new document')

  assert.deepEqual(errors, [])
  console.log('PASS a focus asked for after an action yields to a press, a double click, Enter or Tab before its frame; a waiting one to a key, a moved focus and a new document.')
} finally {
  await browser.close()
}
})
