// Strg+C, Strg+X and Strg+V (T36): a picture, text and our own objects pasted onto the page in view, the newer clipboard
// winning, cut and undo, a paste with the foil lifted, and fields keeping the browser's paste. Clipboard events are sent
// with a DataTransfer of their own, so nothing touches the system clipboard; one round trip uses the real keys.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/clipboard-smoke.mjs
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, collectErrors, launchBrowser, liftSwitch, openFoil, pageReady, pdfInput } from './browser-helper.mjs'

const TINY_PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1280, height: 900 } }), errors = []
collectErrors(p, errors)

/** Sends a clipboard event to what has the focus; `entries` fill its clipboard, `image` adds a PNG file. Returns whether the
 *  app took it over (defaultPrevented) and what the clipboard holds afterwards. */
const clipboard = (type, { entries = {}, image = false, file = null, from = null } = {}) => p.evaluate(({ type, entries, image, file, from, png }) => {
  const data = new DataTransfer()
  for (const [kind, value] of Object.entries(from ?? entries)) data.setData(kind, value)
  if (image) data.items.add(new File([Uint8Array.from(atob(png), c => c.charCodeAt(0))], 'shot.png', { type: 'image/png' }))
  if (file) data.items.add(new File(['%PDF-1.4'], file, { type: 'application/pdf' }))
  const event = new ClipboardEvent(type, { clipboardData: data, bubbles: true, cancelable: true })
  ;(document.activeElement ?? document.body).dispatchEvent(event)
  return { taken: event.defaultPrevented, held: Object.fromEntries(data.types.filter(kind => kind !== 'Files').map(kind => [kind, data.getData(kind)])) }
}, { type, entries, image, file, from, png: TINY_PNG })

const count = selector => p.locator(`.pages ${selector}`).count()
const pageOf = selector => p.locator(`.pages ${selector}`).evaluate(el => Number(el.closest('.page[data-page-index]').dataset.pageIndex))
/** The focus is set once the new object is drawn: wait for it, a few seconds at most. */
const focusIn = selector => p.waitForFunction(selector => !!document.activeElement?.closest(selector), selector, { timeout: 5000 }).then(() => true, () => false)
const showPage = index => p.locator('.pages .page').nth(index).evaluate(el => el.scrollIntoView({ block: 'start' }))
const noError = async step => assert.equal(await p.locator('p.error').count(), 0, `${step}: no error message`)

try {
  const doc = await PDFDocument.create(); doc.addPage([600, 800]); doc.addPage([600, 800])
  await p.goto(process.env.SMOKE_URL ?? 'http://localhost:5199')
  await pdfInput(p).setInputFiles({ name: 'einfuegen.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)
  await p.locator('.pages .page').first().click({ position: { x: 20, y: 20 } })

  // 1. A picture (a screenshot): set like a picked one, chosen and focused; one undo step takes it away.
  assert.equal((await clipboard('paste', { image: true })).taken, true, 'The page takes a pasted picture')
  await p.locator('.pages .image-overlay.selected').waitFor()
  assert.equal(await count('.image-overlay'), 1)
  assert.ok(await focusIn('.image-overlay.selected'), 'The pasted picture has the focus')
  await noError('picture')
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => !document.querySelector('.pages .image-overlay'))

  // 2. Text from elsewhere: a new textbox with its line breaks, chosen.
  await clipboard('paste', { entries: { 'text/plain': 'Zeile eins\r\nZeile zwei' } })
  await p.locator('.pages .textbox.selected').waitFor()
  assert.equal(await p.locator('.pages .textbox.selected textarea').inputValue(), 'Zeile eins\nZeile zwei', 'Pasted text keeps its lines')
  assert.equal(await pageOf('.textbox.selected'), 0)

  // 3. Our objects: Strg+C on the chosen box, Strg+V on page 2 puts the copy there at the same place.
  await p.locator('.pages .textbox.selected .textbox-grip').focus()
  const copied = await clipboard('copy')
  assert.equal(copied.taken, true, 'Copying a chosen object is the app’s')
  assert.equal(copied.held['text/plain'], 'Zeile eins\nZeile zwei', 'Other programs get the words')
  assert.ok(copied.held['application/x-pdf-editor-objects'], 'The clipboard names the objects')
  const firstBox = await p.locator('.pages .textbox').first().evaluate(el => ({ left: el.style.left, top: el.style.top }))
  await showPage(1)
  await clipboard('paste', { from: copied.held })
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 2)
  assert.equal(await pageOf('.textbox.selected'), 1, 'The copy lands on the page in view')
  assert.deepEqual(await p.locator('.pages .textbox.selected').evaluate(el => ({ left: el.style.left, top: el.style.top })), firstBox, 'On another page it keeps its place')
  assert.ok(await focusIn('.textbox.selected'), 'The pasted copy has the focus')

  // 4. Something copied elsewhere since is newer: plain text without our mark becomes a textbox, not another copy.
  await clipboard('paste', { entries: { 'text/plain': 'Neuer Text' } })
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 3)
  assert.equal(await p.locator('.pages .textbox.selected textarea').inputValue(), 'Neuer Text', 'The newer clipboard wins')

  // 5. Strg+X is one step: the box goes, undo brings it back.
  await p.locator('.pages .textbox.selected .textbox-grip').focus()
  assert.equal((await clipboard('cut')).taken, true)
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 2)
  await p.keyboard.press('Control+z')
  await p.waitForFunction(() => document.querySelectorAll('.pages .textbox').length === 3)

  // 6. Nothing usable (a PDF file): nothing is set, a short notice says why.
  await clipboard('paste', { file: 'anhang.pdf' })
  await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent.startsWith('Dieser Inhalt lässt sich nicht einfügen'))
  assert.equal(await count('.textbox'), 3)

  // 7. The real keys: Strg+C on a chosen picture, Strg+V on page 1 again (the browser fires the events itself).
  await clipboard('paste', { image: true })
  await p.locator('.pages .image-overlay.selected').waitFor()
  await p.keyboard.press('Control+c')
  await showPage(0)
  await p.locator('.pages .page').first().click({ position: { x: 20, y: 20 } })
  await p.keyboard.press('Control+v')
  await p.waitForFunction(() => document.querySelectorAll('.pages .image-overlay').length === 2)
  assert.equal(await pageOf('.image-overlay.selected'), 0, 'Strg+V with the real keys pastes onto the page in view')

  // 8. With the foil lifted, a paste lays it back and is set, without a lock or an error.
  await openFoil(p)
  await liftSwitch(p).click()
  await p.locator('.lift-banner').waitFor()
  await clipboard('paste', { entries: { 'text/plain': 'Bei abgehobener Folie' } })
  await p.waitForFunction(() => [...document.querySelectorAll('.pages .textbox textarea')].some(el => el.value === 'Bei abgehobener Folie'))
  assert.equal(await liftSwitch(p).getAttribute('aria-checked'), 'false', 'The foil is laid back')
  assert.equal(await p.locator('.lift-banner').count(), 0)
  await noError('lifted foil')

  // 9. In a note's field the browser pastes as ever: the app takes nothing and makes no textbox.
  const boxes = await count('.textbox')
  await chooseTool(p, 'Kommentieren')
  await p.locator('.pages .page').first().click({ position: { x: 80, y: 90 } })
  await p.waitForFunction(() => document.activeElement instanceof HTMLTextAreaElement && !!document.activeElement.closest('.comment-popover'))
  assert.equal((await clipboard('paste', { entries: { 'text/plain': 'In die Notiz' } })).taken, false, 'A note’s field keeps the browser’s paste')
  assert.equal(await count('.textbox'), boxes, 'No textbox from a paste into a note')

  assert.deepEqual(errors, [])
  console.log('PASS paste of a picture, text and copied objects onto the page in view, newer clipboard wins, cut and undo, unknown content, real keys, lifted foil laid back, note field keeps the browser paste.')
} finally {
  await browser.close()
}
