// qa: dev-server (test hooks, /src modules or page.route)
// Strg+C, Strg+X and Strg+V (T36): a picture, text, our own objects and a PDF pasted at the right spot (under the mouse, else
// the spot chosen last, else the middle of the page in view), the newer clipboard winning, cut and undo, a paste with the foil
// lifted, and fields and marked page text keeping the browser's own copy and paste. Clipboard events are sent with a
// DataTransfer of their own, so nothing touches the system clipboard; one round trip uses the real keys.
// With SMOKE_BROWSER=webkit the same in Playwright's WebKit, except the real round trip: its Windows build loses what is put on
// the clipboard and writes the system clipboard. There a real Strg+V only shows that the key's events arrive.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/clipboard-smoke.mjs
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, clickExport, returnToSelection, closePages, collectErrors, exportDialog, frameDrawn, liftSwitch, openFoil, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('clipboard', async ({ launchBrowser, baseURL, browserName }) => {
const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = []
collectErrors(p, errors)

// Holds, while the test asks: the reading of a picture (createImageBitmap), and every message to the workers whose script
// name contains `__holdWorkers` (the export worker, PDF.js), each until released; held messages then go in their order.
await p.addInitScript(() => {
  const read = window.createImageBitmap.bind(window)
  window.createImageBitmap = (...args) => {
    if (!window.__holdRead) return read(...args)
    return new Promise(resolve => { window.__releaseRead = () => { window.__holdRead = false; resolve() } })
      .then(() => read(...args)).finally(() => { window.__readDone = true })
  }
  const Base = window.Worker, held = []
  window.__releaseWorkers = () => { window.__holdWorkers = null; for (const send of held.splice(0)) send() }
  window.Worker = class extends Base {
    constructor(url, options) { super(url, options); this.script = String(url) }
    postMessage(...args) {
      if (!window.__holdWorkers || !this.script.includes(window.__holdWorkers)) return super.postMessage(...args)
      window.__workersHeld = true
      held.push(() => super.postMessage(...args))
    }
  }
})

const attachment = await PDFDocument.create()
attachment.addPage([600, 800])
const ATTACHMENT_PDF = Buffer.from(await attachment.save()).toString('base64')

/** Sends a clipboard event to what has the focus; `entries` fill its clipboard, `files` add files (PNG, PDF or any other).
 *  Returns whether the app took it over (defaultPrevented) and what the clipboard holds afterwards. */
const clipboard = (type, { entries = {}, files = [] } = {}) => p.evaluate(({ type, entries, files, png, pdf }) => {
  const data = new DataTransfer()
  for (const [kind, value] of Object.entries(entries)) data.setData(kind, value)
  const bytes = base64 => Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  for (const name of files) {
    const file = name.endsWith('.png') ? new File([bytes(png)], name, { type: 'image/png' })
      : name.endsWith('.pdf') ? new File([bytes(pdf)], name, { type: 'application/pdf' }) : new File(['x'], name, { type: 'application/zip' })
    data.items.add(file)
  }
  const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  return { taken: event.defaultPrevented, held: Object.fromEntries(data.types.filter(kind => kind !== 'Files').map(kind => [kind, data.getData(kind)])) }
}, { type, entries, files, png: TINY_PNG, pdf: ATTACHMENT_PDF })

const count = selector => p.locator(`.pages ${selector}`).count()
const pageOf = selector => p.locator(`.pages ${selector}`).evaluate(el => Number(el.closest('.page[data-page-index]').dataset.pageIndex))
/** The focus is set once the new object is drawn: wait for it, a few seconds at most. */
const focusIn = selector => p.waitForFunction(selector => !!document.activeElement?.closest(selector), selector, { timeout: 5000 }).then(() => true, () => false)
const showPage = index => p.locator('.pages .page').nth(index).evaluate(el => el.scrollIntoView({ block: 'start' }))
const noError = async step => assert.equal(await p.locator('p.error').count(), 0, `${step}: no error message`)
/** The middle of an element on screen. */
const middleOf = async selector => { const box = await p.locator(`.pages ${selector}`).boundingBox(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 } }
const near = (a, b, step, by = 12) => assert.ok(Math.abs(a.x - b.x) <= by && Math.abs(a.y - b.y) <= by, `${step}: ${JSON.stringify(a)} near ${JSON.stringify(b)}`)
/** A point on page `index`, `x`/`y` from its top left corner on screen. */
const onPage = async (index, x, y) => { const box = await p.locator('.pages .page').nth(index).boundingBox(); return { x: box.x + x, y: box.y + y } }
/** The mouse away from the pages, over the top bar. */
const mouseAway = () => p.mouse.move(640, 12)
const pageCount = () => p.locator('.pages .page[data-page-index]').count()
const WEBKIT = browserName === 'webkit'
/** Whether the app says it takes the copy, cut or paste that would follow (beforecopy and the like, which Safari asks). */
const offered = type => p.evaluate(type => {
  const event = new Event(type, { bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  return event.defaultPrevented
}, type)

try {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([600, 800]).drawText('Seitentext zum Markieren', { x: 60, y: 740, size: 14, font })
  doc.addPage([600, 800])
  await p.goto(baseURL ?? 'http://localhost:5199')
  await pdfInput(p).setInputFiles({ name: 'einfuegen.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)
  await mouseAway()

  // 1. The middle: no mouse over a page, no spot chosen. A picture (a screenshot) is set in the middle of what is seen of the
  //    page in view, chosen and focused; one undo step takes it away.
  assert.equal((await clipboard('paste', { files: ['shot.png'] })).taken, true, 'The page takes a pasted picture')
  await p.locator('.pages .image-overlay.selected').waitFor()
  const seen = await p.evaluate(() => {
    const element = document.querySelector('.pages .page[data-page-index="0"]'), page = element.getBoundingClientRect()
    let scroller = element.parentElement
    while (scroller && !/(auto|scroll)/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement
    const view = scroller.getBoundingClientRect()
    return { x: (Math.max(page.left, view.left) + Math.min(page.right, view.right)) / 2, y: (Math.max(page.top, view.top) + Math.min(page.bottom, view.bottom)) / 2 }
  })
  near(await middleOf('.image-overlay.selected'), seen, 'Without a pointer or a chosen spot the middle of the page in view', 30)
  assert.ok(await focusIn('.image-overlay.selected'), 'The pasted picture has the focus')
  await noError('picture')
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => !document.querySelector('.pages .image-overlay'))

  // 2. Under the mouse: text from elsewhere becomes a textbox with its middle there, its line breaks kept.
  const pointer = await onPage(0, 180, 300)
  await p.mouse.move(pointer.x, pointer.y)
  await clipboard('paste', { entries: { 'text/plain': 'Zeile eins\r\nZeile zwei' } })
  await p.locator('.pages .textbox.selected').waitFor()
  assert.equal(await p.locator('.pages .textbox.selected textarea').inputValue(), 'Zeile eins\nZeile zwei', 'Pasted text keeps its lines')
  near(await middleOf('.textbox.selected textarea'), pointer, 'Under the mouse pointer', 30)

  // 3. The spot chosen by a press on free paper, the mouse gone from the pages: there.
  const chosen = await onPage(0, 420, 620)
  await p.mouse.click(chosen.x, chosen.y)
  await mouseAway()
  await clipboard('paste', { entries: { 'text/plain': 'Gewählt' } })
  await p.waitForFunction(() => [...document.querySelectorAll('.pages .textbox.selected textarea')].some(el => el.value === 'Gewählt'))
  near(await middleOf('.textbox.selected textarea'), chosen, 'At the chosen spot', 30)
  // Again at the same spot: a step aside, not on top.
  await clipboard('paste', { entries: { 'text/plain': 'Gewählt' } })
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 3)
  const boxes = await p.locator('.pages .textbox textarea').evaluateAll(els => els.filter(el => el.value === 'Gewählt').map(el => el.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y })))
  assert.ok(boxes[1].x > boxes[0].x && boxes[1].y > boxes[0].y, 'A second paste at the same spot steps down and to the right')

  // 4. Our objects: Strg+C on the chosen box, Strg+V with the mouse over page 2 puts the copy there.
  await p.locator('.pages .textbox.selected .textbox-grip').focus()
  const copied = await clipboard('copy')
  assert.equal(copied.taken, true, 'Copying a chosen object is the app’s')
  assert.equal(copied.held['text/plain'], 'Gewählt', 'Other programs get the words')
  assert.ok(copied.held['application/x-pdf-editor-objects'], 'The clipboard names the objects')
  await showPage(1)
  const second = await onPage(1, 200, 250)
  await p.mouse.move(second.x, second.y)
  await clipboard('paste', { entries: copied.held })
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 4)
  assert.equal(await pageOf('.textbox.selected'), 1, 'The copy lands on the page under the mouse')
  near(await middleOf('.textbox.selected textarea'), second, 'The copy’s middle under the mouse', 30)
  assert.ok(await focusIn('.textbox.selected'), 'The pasted copy has the focus')

  // 5. Something copied elsewhere since is newer: plain text without our mark becomes a textbox, not another copy.
  await clipboard('paste', { entries: { 'text/plain': 'Neuer Text' } })
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 5)
  assert.equal(await p.locator('.pages .textbox.selected textarea').inputValue(), 'Neuer Text', 'The newer clipboard wins')

  // 6. Strg+X is one step: the box goes onto the clipboard and off the page, undo brings it back.
  await p.locator('.pages .textbox.selected .textbox-grip').focus()
  const cut = await clipboard('cut')
  assert.equal(cut.taken, true)
  assert.ok(cut.held['application/x-pdf-editor-objects'] && cut.held['text/plain'] === 'Neuer Text', 'A cut fills the clipboard')
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 4)
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 5)

  // 7. Nothing usable: an empty clipboard gives a short notice. Among several files one of another type says its name and why,
  //    the others still come.
  await clipboard('paste')
  await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent.startsWith('Dieser Inhalt lässt sich nicht einfügen'))
  assert.equal(await count('.textbox'), 5)
  await clipboard('paste', { files: ['archiv.zip', 'shot.png'] })
  await p.locator('p.error', { hasText: 'archiv.zip: Dieser Inhalt lässt sich nicht einfügen' }).waitFor()
  await p.locator('.pages .image-overlay.selected').waitFor()
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => !document.querySelector('.pages .image-overlay'))

  // 8. A PDF file: its pages come after the page under the mouse (page 2), as one step; undo takes them away.
  assert.equal(await pageCount(), 2)
  await clipboard('paste', { files: ['anlage.pdf'] })
  await p.waitForFunction(() => document.querySelectorAll('.pages .page[data-page-index]').length === 3)
  await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent === '1 Seite(n) eingefügt.')
  await p.locator('p.error').waitFor({ state: 'detached' })
  // The first new page (the third) is brought into view.
  await p.waitForFunction(() => {
    const page = document.querySelector('.pages .page[data-page-index="2"]')?.getBoundingClientRect()
    return !!page && page.top < innerHeight / 2 && page.bottom > innerHeight / 2
  }, null, { timeout: 5000 })
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => document.querySelectorAll('.pages .page[data-page-index]').length === 2)
  // With the page manager open: after the page chosen there (the first), the same way as „Seiten einfügen“.
  await togglePages(p)
  await p.locator('.page-manager-row').first().waitFor()
  await p.locator('.page-manager-row').first().click()
  await clipboard('paste', { files: ['anlage.pdf'] })
  await p.waitForFunction(() => document.querySelectorAll('.page-manager-row').length === 3)
  await closePages(p)
  await p.waitForFunction(() => document.querySelectorAll('.pages .page[data-page-index]').length === 3)
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => document.querySelectorAll('.pages .page[data-page-index]').length === 2)

  // 9. The real keys: Strg+C on a chosen picture, Strg+V with the mouse over page 1 (the browser fires the events itself).
  //    The app takes the copy and the paste where Safari asks first (beforecopy, beforepaste), outside a text field.
  await pageReady(p)
  await clipboard('paste', { files: ['shot.png'] })
  await p.locator('.pages .image-overlay.selected').waitFor()
  assert.ok(await focusIn('.image-overlay.selected'))
  assert.deepEqual([await offered('beforecopy'), await offered('beforecut'), await offered('beforepaste')], [true, true, true], 'A chosen object offers copy, cut and paste')
  if (WEBKIT) {
    // The key's own events, stopped before the app so nothing from the system clipboard is pasted.
    const heard = await p.evaluate(() => {
      window.__heard = []
      const stop = event => { window.__heard.push(`${event.type}:${event.defaultPrevented}`); event.stopImmediatePropagation(); event.preventDefault() }
      document.addEventListener('beforepaste', event => window.__heard.push(event.type), true)
      window.addEventListener('beforepaste', event => window.__heard.push(`offered:${event.defaultPrevented}`))
      document.addEventListener('paste', stop, { capture: true, once: true })
      return true
    })
    assert.ok(heard)
    await p.keyboard.press('Control+v')
    await p.waitForFunction(() => window.__heard.some(entry => entry.startsWith('paste')))
    assert.deepEqual(await p.evaluate(() => window.__heard), ['beforepaste', 'offered:true', 'paste:false'], 'WebKit sends Strg+V outside a field, asking first')
    await p.keyboard.press('Control+z')
    await p.waitForFunction(() => !document.querySelector('.pages .image-overlay'))
  } else {
    await p.keyboard.press('Control+c')
    await showPage(0)
    const first = await onPage(0, 300, 450)
    await p.mouse.move(first.x, first.y)
    await p.keyboard.press('Control+v')
    await p.waitForFunction(() => document.querySelectorAll('.pages .image-overlay').length === 2)
    assert.equal(await pageOf('.image-overlay.selected'), 0, 'Strg+V with the real keys pastes under the mouse')
  }

  // 10. Marked page text keeps the browser's copy, even with an object chosen.
  await p.locator('.pages .textLayer span', { hasText: 'Seitentext' }).first().waitFor()
  const textCopy = await p.evaluate(() => {
    const span = [...document.querySelectorAll('.pages .textLayer span')].find(el => el.textContent.includes('Seitentext'))
    document.activeElement?.blur?.()
    window.getSelection().selectAllChildren(span)
    const event = new ClipboardEvent('copy', { clipboardData: new DataTransfer(), bubbles: true, cancelable: true })
    span.dispatchEvent(event)
    window.getSelection().removeAllRanges()
    return event.defaultPrevented
  })
  assert.equal(textCopy, false, 'Marked page text is copied by the browser')

  // 11. With the foil lifted, a paste lays it back and is set, without a lock or an error.
  await openFoil(p)
  await liftSwitch(p).click()
  await p.locator('.lift-banner').waitFor()
  await clipboard('paste', { entries: { 'text/plain': 'Bei abgehobener Folie' } })
  await p.waitForFunction(() => [...document.querySelectorAll('.pages .textbox textarea')].some(el => el.value === 'Bei abgehobener Folie'))
  assert.equal(await liftSwitch(p).getAttribute('aria-checked'), 'false', 'The foil is laid back')
  assert.equal(await p.locator('.lift-banner').count(), 0)
  await noError('lifted foil')

  // 12. In a note's field the browser pastes as ever: the app takes nothing and makes no textbox.
  const before = await count('.textbox')
  await chooseTool(p, 'Kommentieren')
  await p.locator('.pages .page').first().click({ position: { x: 80, y: 90 } })
  await p.waitForFunction(() => document.activeElement instanceof HTMLTextAreaElement && !!document.activeElement.closest('.comment-popover'))
  assert.deepEqual([await offered('beforecopy'), await offered('beforepaste')], [false, false], 'A note’s field leaves copy and paste to the browser')
  assert.equal((await clipboard('paste', { entries: { 'text/plain': 'In die Notiz' } })).taken, false, 'A note’s field keeps the browser’s paste')
  assert.equal(await count('.textbox'), before, 'No textbox from a paste into a note')

  // 13. A picture read while an export runs waits for its end, then is set (T36): not dropped, no error.
  await p.keyboard.press('Escape')
  const pictures = await count('.image-overlay')
  await p.evaluate(() => { window.__holdRead = true })
  await clipboard('paste', { files: ['shot.png'] })
  await p.waitForFunction(() => typeof window.__releaseRead === 'function')
  await clickExport(p)
  await exportDialog(p).locator('.export-check .export-detail').first().waitFor()
  await p.evaluate(() => { window.__holdWorkers = 'export.worker'; window.__workersHeld = false })
  await exportDialog(p).locator('.export-primary').click()
  await p.waitForFunction(() => window.__workersHeld === true)
  await p.evaluate(() => window.__releaseRead())
  await p.waitForFunction(() => window.__readDone === true)
  await frameDrawn(p)
  assert.equal(await count('.image-overlay'), pictures, 'Held while the export runs')
  await noError('picture held during export')
  await p.evaluate(() => window.__releaseWorkers())
  await p.waitForFunction(n => document.querySelectorAll('.pages .image-overlay').length === n + 1, pictures)
  await noError('picture set after the export')
  await p.keyboard.press('Escape')
  await exportDialog(p).waitFor({ state: 'detached' })

  // 14. The same while a redaction is applied: it ends with a new view of the same document, and the picture is set after it.
  await p.keyboard.press('Escape')
  await returnToSelection(p)
  await showPage(1)
  await chooseTool(p, 'Schwärzen')
  const area = await onPage(1, 350, 450)
  await p.mouse.move(area.x, area.y)
  await p.mouse.down()
  await p.mouse.move(area.x + 120, area.y + 40, { steps: 4 })
  await p.mouse.up()
  await p.locator('.pages .redaction-overlay.selected').waitFor()
  await p.keyboard.press('Escape')
  const heldBefore = await count('.image-overlay')
  await p.evaluate(() => { window.__holdRead = true; window.__readDone = false })
  await clipboard('paste', { files: ['shot.png'] })
  await p.waitForFunction(() => window.__holdRead && typeof window.__releaseRead === 'function')
  await p.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  // The dry run is ready once the button may be pressed; from then on PDF.js only loads the redacted document.
  const confirm = p.getByRole('button', { name: 'Jetzt endgültig schwärzen', exact: true })
  await p.waitForFunction(() => [...document.querySelectorAll('button')].some(el => el.textContent.trim() === 'Jetzt endgültig schwärzen' && !el.disabled && el.getAttribute('aria-disabled') !== 'true'))
  await p.evaluate(() => { window.__holdWorkers = 'pdf.worker'; window.__workersHeld = false })
  await confirm.click()
  await p.waitForFunction(() => window.__workersHeld === true)
  await p.evaluate(() => window.__releaseRead())
  await p.waitForFunction(() => window.__readDone === true)
  await frameDrawn(p)
  assert.equal(await count('.image-overlay'), heldBefore, 'Held while the redaction runs')
  await p.evaluate(() => window.__releaseWorkers())
  await p.waitForFunction(() => !document.querySelector('.pages .redaction-overlay'))
  await p.waitForFunction(n => document.querySelectorAll('.pages .image-overlay').length === n + 1, heldBefore)
  await noError('picture set after the redaction')

  // 15. A PDF and a picture in one paste: the PDF's pages are drawn anew, and the picture still arrives after them.
  await pageReady(p)
  const pagesBefore = await pageCount(), picturesBefore = await count('.image-overlay')
  await mouseAway()
  await clipboard('paste', { files: ['anlage.pdf', 'shot.png'] })
  await p.waitForFunction(n => document.querySelectorAll('.pages .page[data-page-index]').length === n + 1, pagesBefore)
  await p.waitForFunction(n => document.querySelectorAll('.pages .image-overlay').length === n + 1, picturesBefore)
  await noError('PDF and picture in one paste')

  assert.deepEqual(errors, [])
  console.log('PASS paste at the middle, under the mouse and at the chosen spot (stepping aside when repeated), copied objects onto another page, newer clipboard wins, cut and undo, unusable content, PDF pages and undo, real keys, marked page text, lifted foil laid back, note field keeps the browser paste, a picture read during an export or a redaction waits and is set after it, a PDF and a picture in one paste both arrive.')
} finally {
  await browser.close()
}
})
