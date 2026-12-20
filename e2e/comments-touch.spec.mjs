// T23.5: the open note right after its pin in the focus order, skip links to the foil panel and the status line, 44 px touch targets
// at 390 px, no empty quotes on the foil. T25.3: the note stands in the column beside the page (on the page only the pin); where the
// column has no room, only the pin, the note on hover (never on touch). T27.1: on a phone, taps near a pin while commenting
// set new comments; only the pin as seen opens one, then from the start of its text.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/comments-touch-smoke.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { collectErrors, pageReady, pdfInput, SIGN_BUTTON, tabBar, task, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('comments-touch', async ({ launchBrowser, baseURL }) => {
const baseUrl = baseURL ?? 'http://localhost:5199'
const pdf = readFileSync(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const browser = await launchBrowser()
const errors = []
const focused = locator => locator.evaluate(el => el === document.activeElement, undefined, { timeout: 1000 })
async function expectFocus(locator, message) {
  for (let tries = 0; tries < 20 && !(await focused(locator).catch(() => false)); tries++) await locator.page().waitForTimeout(50)
  assert.ok(await focused(locator).catch(() => false), message)
}
const zoomValue = async page => parseInt(await page.locator('.zoom-label').first().textContent(), 10)
const touchTarget = async (locator, name) => {
  const box = await locator.boundingBox()
  assert.ok(box && box.width >= 44 && box.height >= 44, `${name} is a 44 px target on touch (${JSON.stringify(box)})`)
}
async function open(page) {
  page.setDefaultTimeout(10000)
  collectErrors(page, errors)
  await page.goto(baseUrl)
  await pdfInput(page).setInputFiles({ name: 'zweiseitig.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
}
async function comment(page, text) {
  await page.keyboard.press('k')
  await page.keyboard.press('Enter')
  await expectFocus(page.getByRole('textbox', { name: 'Kommentartext' }), 'Enter sets a comment with its note open')
  await page.keyboard.type(text)
}

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await withSingleKeys(page)
  await open(page)

  // An empty textbox while typing has a name on the foil, never „Textfeld „““.
  await page.keyboard.press('t')
  await page.keyboard.press('Enter')
  await expectFocus(page.getByRole('textbox', { name: 'Textfeld-Inhalt' }), 'Enter sets a textbox')
  const titles = await page.locator('#foil-panel .foil-title').allInnerTexts()
  assert.deepEqual(titles, ['Textfeld ohne Text'], 'an empty textbox is named on the foil')
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  assert.equal(await page.locator('.textbox').count(), 0, 'an empty textbox goes away')

  // Ctrl+Enter finishes the note and returns to its pin.
  await comment(page, 'Kaution prüfen')
  await page.keyboard.press('Control+Enter')
  const pin = page.getByRole('button', { name: 'Kommentar 1: Kaution prüfen' })
  await expectFocus(pin, 'finishing the note returns the focus to its pin')
  assert.equal(await pin.getAttribute('aria-expanded'), 'false', 'the note is closed')
  await page.keyboard.press('Escape')

  // T25.3: the note stands in the column right of the page, at its pin's height; on the page only the pin. Screen readers read the pin's name.
  const preview = page.locator('.comment-preview'), marginNote = page.locator('.margin-note')
  assert.equal(await page.locator('.comment-margin').getAttribute('aria-hidden'), 'true', 'the column stays hidden from screen readers')
  assert.ok(await marginNote.isVisible(), 'the note shows in the column at 100 %')
  assert.equal(await preview.count(), 0, 'no note on the page beside the pin')
  const besidePage = async () => {
    const note = await marginNote.boundingBox(), sheet = await page.locator('.pages .page').first().boundingBox(), pinBox = await pin.boundingBox()
    return note.x >= sheet.x + sheet.width && Math.abs(note.y + 12 - (pinBox.y + pinBox.height / 2)) < 30
  }
  assert.ok(await besidePage(), 'the note stands beside the page at the height of its pin')
  // Smaller zoom leaves more room beside the page: the column stays.
  await page.getByRole('button', { name: 'Verkleinern', exact: true }).click()
  assert.equal(await zoomValue(page), 75)
  assert.ok(await marginNote.isVisible() && await besidePage(), 'the note is in the column at 75 %')
  // A click on the note in the column opens it at its pin.
  await marginNote.click()
  assert.equal(await pin.getAttribute('aria-expanded'), 'true', 'clicking the note in the column opens it')
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  // Zoomed in until the page leaves no column: only the pin, the note on hover.
  for (let step = 0; step < 10 && await marginNote.count(); step++) await page.getByRole('button', { name: 'Vergrößern', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.comment-pin')?.hasAttribute('data-compact'))
  assert.equal(await marginNote.count(), 0, `no column at ${await zoomValue(page)} %`)
  await pin.scrollIntoViewIfNeeded()
  assert.equal(await preview.isVisible(), false, `only the pin without a column (${await zoomValue(page)} %)`)
  assert.equal(await preview.getAttribute('aria-hidden'), 'true', 'the note on hover stays hidden from screen readers')
  await pin.hover()
  assert.ok(await preview.isVisible(), 'hovering the pin shows the note')
  await page.mouse.move(5, 450)
  assert.equal(await preview.isVisible(), false, 'leaving the pin hides it again')
  for (let step = 0; step < 10 && await zoomValue(page) > 100; step++) await page.getByRole('button', { name: 'Verkleinern', exact: true }).click()
  await marginNote.waitFor()
  assert.ok(await marginNote.isVisible(), `the column is back at ${await zoomValue(page)} %`)
  // Desktop density may stay, but no target is under 24 px (WCAG 2.5.8).
  const pinTarget = await pin.evaluate(el => { const style = getComputedStyle(el, '::before'); return Math.min(parseFloat(style.width), parseFloat(style.height)) })
  assert.ok(pinTarget >= 24, `the pin's target is at least 24 px (${pinTarget})`)

  // The open note comes right after its pin: Tab goes in, Shift+Tab back, Tab past its end goes on after the pin.
  await pin.focus()
  assert.equal(await pin.getAttribute('aria-expanded'), 'true', 'focusing the pin opens its note')
  const popover = page.getByRole('toolbar', { name: 'Kommentar 1' })
  const note = popover.getByRole('textbox', { name: 'Kommentartext' })
  await page.keyboard.press('Tab')
  await expectFocus(note, 'Tab from the pin goes into its note')
  for (const name of ['Neuer Kommentar daneben', 'Kommentar löschen', 'Fertig']) {
    const box = await popover.getByRole('button', { name, exact: true }).boundingBox()
    assert.ok(box.height >= 24, `„${name}“ is at least 24 px high on desktop (${box.height})`)
  }
  await page.keyboard.press('Shift+Tab')
  await expectFocus(pin, 'Shift+Tab from the note goes back to the pin')
  await page.keyboard.press('Tab')
  await expectFocus(note, 'and Tab in again')
  await page.keyboard.press('Tab')
  await expectFocus(popover.getByRole('button', { name: 'Neuer Kommentar daneben', exact: true }), 'Tab goes from the text to „Neuer Kommentar daneben“ (T26.6)')
  // T31.2: „Auf Seite verschieben“ stands before „Kommentar löschen“.
  await page.keyboard.press('Tab')
  await expectFocus(popover.getByRole('button', { name: 'Auf Seite verschieben', exact: true }), 'Tab reaches „Auf Seite verschieben“')
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab')
  await expectFocus(popover.getByRole('button', { name: 'Fertig', exact: true }), 'Tab reaches „Fertig“')
  await page.keyboard.press('Tab')
  const after = await page.evaluate(() => {
    const pinNow = document.querySelector('.comment-pin'), active = document.activeElement
    return { inNote: !!active?.closest('.comment-popover'), follows: !!(pinNow.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING), open: pinNow.getAttribute('aria-expanded') }
  })
  assert.deepEqual(after, { inNote: false, follows: true, open: 'false' }, 'Tab past the note goes on after the pin and closes the note')
  // T23.7: and back: Shift+Tab from there opens the note again at its end, then on through it to the pin.
  await page.keyboard.press('Shift+Tab')
  await expectFocus(popover.getByRole('button', { name: 'Fertig', exact: true }), 'Shift+Tab from after the pin lands at the end of the open note')
  for (let step = 0; step < 5; step++) await page.keyboard.press('Shift+Tab')
  await expectFocus(pin, 'and Shift+Tab through the note reaches the pin')
  // Escape in the note returns to the pin; Enter on the pin opens the note for typing.
  await pin.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.type(' sofort')
  await page.keyboard.press('Escape')
  const edited = page.getByRole('button', { name: 'Kommentar 1: Kaution prüfen sofort' })
  await expectFocus(edited, 'Escape keeps the text and returns to the pin')
  assert.equal(await edited.getAttribute('aria-expanded'), 'false', 'Escape closes the note')
  // T25.5: closed by Escape, the note's fields are gone from the tab order: Tab goes on after the pin.
  assert.equal(await page.locator('.comment-popover').count(), 0, 'Escape removes the note, nothing of it stays focusable')
  await page.keyboard.press('Tab')
  const afterEscape = await page.evaluate(() => {
    const pinNow = document.querySelector('.comment-pin'), active = document.activeElement
    return { inNote: !!active?.closest('.comment-popover'), follows: !!(pinNow.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING), open: pinNow.getAttribute('aria-expanded') }
  })
  assert.deepEqual(afterEscape, { inNote: false, follows: true, open: 'false' }, 'Tab after Escape skips the closed note')
  await edited.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Enter')
  await expectFocus(note, 'Enter on the pin opens the note for typing')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')

  // Skip links: first in the focus order, seen only when focused.
  const toPanel = page.getByRole('link', { name: 'Zum Folien-Panel springen', exact: true })
  const toStatus = page.getByRole('link', { name: 'Zur Statuszeile springen', exact: true })
  const hidden = await toPanel.boundingBox()
  assert.ok(hidden.y + hidden.height <= 0, 'the skip link is out of sight until focused')
  await page.locator('header .bar-file').focus()
  await page.keyboard.press('Shift+Tab')
  await expectFocus(toStatus, 'the skip links come before the bar')
  await page.keyboard.press('Shift+Tab')
  await expectFocus(toPanel, 'first the link to the panel')
  const shown = await toPanel.boundingBox()
  assert.ok(shown.y >= 0 && shown.height >= 44, `a focused skip link is seen (${JSON.stringify(shown)})`)
  await page.keyboard.press('Enter')
  await expectFocus(page.locator('#foil-panel h2'), 'the link lands on the panel heading')
  await page.keyboard.press('Tab')
  await expectFocus(page.getByRole('button', { name: 'Auf der Folie einklappen' }), 'and Tab goes on in the panel')
  await toStatus.focus()
  await page.keyboard.press('Enter')
  await expectFocus(page.locator('#draft-save-status'), 'the other link lands on the status line')
  await page.close()
  console.log('PASS desktop: note in the column beside the page, hover without one; note after its pin; skip links; 24 px floor; empty textbox named')

  // Phone 390, touch: 44 px targets, no note beside the pin, the note before „Exportieren“, the skip link to the foil counter.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await withSingleKeys(phone)
  const small = await phone.newPage()
  await open(small)
  await small.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
  await comment(small, 'Handy-Notiz')
  const sheetNote = small.getByRole('toolbar', { name: 'Kommentar 1' })
  await touchTarget(sheetNote.getByRole('button', { name: 'Neuer Kommentar daneben' }), '„Neuer Kommentar daneben“')
  await touchTarget(sheetNote.getByRole('button', { name: 'Kommentar löschen' }), '„Kommentar löschen“')
  await touchTarget(sheetNote.getByRole('button', { name: 'Fertig', exact: true }), '„Fertig“')
  await sheetNote.getByRole('button', { name: 'Fertig', exact: true }).tap()
  const phonePin = small.getByRole('button', { name: 'Kommentar 1: Handy-Notiz' })
  await phonePin.waitFor()
  const pinBox = await phonePin.boundingBox()
  const hitSize = () => phonePin.evaluate(el => { const style = getComputedStyle(el, '::before'); return Math.min(parseFloat(style.width), parseFloat(style.height)) })
  // T27.1: while commenting only the pin as seen counts; without the tool its target is 44 px.
  const commenting = await hitSize()
  assert.ok(Math.abs(commenting - Math.min(pinBox.width, pinBox.height)) <= 2, `while commenting the target is the pin as seen (${commenting}, ${pinBox.width})`)
  await small.keyboard.press('Escape')
  await small.waitForFunction(() => !document.querySelector('.page.comment-tool'))
  const pinHit = await hitSize()
  assert.ok(pinBox.width > 12 && pinBox.height > 12 && pinHit >= 44, `the pin is seen larger than 12 px, its target 44 px (${pinBox.width}, ${pinHit})`)
  assert.equal(await small.locator('.comment-preview').isVisible(), false, 'on touch only the pin, the note when tapped')
  assert.equal(await small.locator('.margin-note').count(), 0, 'a phone has no column beside the page')
  for (const name of ['Verkleinern', 'Vergrößern', 'An Breite anpassen', 'Rückgängig', 'Wiederholen'])
    await touchTarget(small.locator('header, .view-dock').getByRole('button', { name, exact: true }), `„${name}“`)
  await touchTarget(small.locator('.save-details summary'), '„Details“')
  // The note comes before „Exportieren“ in the focus order.
  await phonePin.focus()
  await small.keyboard.press('Tab')
  await expectFocus(small.getByRole('textbox', { name: 'Kommentartext' }), 'on the phone too, Tab from the pin goes into the note')
  for (let step = 0; step < 5; step++) await small.keyboard.press('Tab')
  assert.equal(await small.evaluate(() => {
    const exportButton = document.querySelector('.app-footer .export-button'), active = document.activeElement
    return !active.closest('.comment-popover') && !!(active.compareDocumentPosition(exportButton) & Node.DOCUMENT_POSITION_FOLLOWING)
  }), true, 'after the note the focus is still before „Exportieren“')
  await small.locator('header .bar-file').focus()
  await small.keyboard.press('Shift+Tab'); await small.keyboard.press('Shift+Tab')
  await small.keyboard.press('Enter')
  await expectFocus(small.locator('.view-dock .bar-foil'), 'on the phone the skip link goes to the foil counter')
  // At 320 px the zoom row still fits with 44 px steps (T26.10: „Breite“ is the zoom display there).
  await small.setViewportSize({ width: 320, height: 700 })
  await small.waitForFunction(() => innerWidth === 320)
  const row = await small.locator('.view-dock .bar-sub').evaluate(sub => [...sub.querySelectorAll('button')].filter(b => b.offsetParent).map(b => { const r = b.getBoundingClientRect(); return { right: r.right, width: r.width } }))
  for (const box of row) assert.ok(box.right <= 320 && box.width >= 44, `the zoom row fits at 320 px (${JSON.stringify(row)})`)
  await small.setViewportSize({ width: 390, height: 844 })
  await small.waitForFunction(() => innerWidth === 390)
  // „Was passiert genau?“ in the redaction dialog and „Löschen“ on the signature pad.
  await small.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  await small.keyboard.press('s')
  await small.keyboard.press('Enter')
  await small.locator('.redaction-overlay').first().waitFor()
  await small.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).tap()
  const confirm = small.getByRole('dialog', { name: 'Endgültig schwärzen?' })
  await confirm.waitFor()
  await touchTarget(confirm.locator('summary'), '„Was passiert genau?“')
  await confirm.getByRole('button', { name: 'Abbrechen', exact: true }).tap()
  await small.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).tap()
  await tabBar(small).getByRole('button', SIGN_BUTTON).tap()
  const pad = small.getByRole('dialog', { name: 'Unterschrift', exact: true })
  await pad.waitFor()
  await touchTarget(pad.getByRole('button', { name: 'Löschen', exact: true }), 'Unterschrift „Löschen“')
  await phone.close()
  console.log('PASS phone: 44 px note buttons, zoom, Details, „Was passiert genau?“, signature „Löschen“; pin 20 px; note before „Exportieren“; skip link to the counter; zoom row at 320')

  // T27.1: at 390 px (62 %) two taps two lines apart give two comments, each with its own text – also where the second tap
  // lies in the first pin's 44 px target, and although the browser moves a tap near a button onto it. A tap on the pin as seen
  // opens it with the caret at the start and says „Kommentar 1 bearbeiten“.
  const lines = await PDFDocument.create(), helvetica = await lines.embedFont(StandardFonts.Helvetica)
  const sheet = lines.addPage([595, 842])
  for (let n = 0; n < 8; n++) sheet.drawText('Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin) wird ein Mietvertrag geschlossen.', { x: 50, y: 700 - n * 16, size: 11, font: helvetica })
  const linesPdf = Buffer.from(await lines.save())
  const twoLines = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const tapper = await twoLines.newPage()
  tapper.setDefaultTimeout(10000)
  collectErrors(tapper, errors)
  await tapper.goto(baseUrl)
  await pdfInput(tapper).setInputFiles({ name: 'Zeilen.pdf', mimeType: 'application/pdf', buffer: linesPdf })
  await pageReady(tapper)
  assert.equal(await zoomValue(tapper), 62, 'the phone shows the page at 62 %')
  await tabBar(tapper).getByRole('button', task('Kommentieren')).tap()
  const onSheet = async (x, y) => { const box = await tapper.locator('.pages .page').first().boundingBox(); return [box.x + x * box.width / 595, box.y + (842 - y) * box.width / 595] }
  const noteField = tapper.getByRole('textbox', { name: 'Kommentartext' })
  const done = () => tapper.getByRole('button', { name: 'Fertig', exact: true }).tap()
  const pinList = () => tapper.locator('.pages .comment-pin').evaluateAll(els => els.map(el => ({ name: el.getAttribute('aria-label'), ...el.getBoundingClientRect().toJSON() })))
  const setNote = async (at, text, message) => {
    await tapper.touchscreen.tap(...at)
    await expectFocus(noteField, message)
    assert.equal(await noteField.inputValue(), '', `${message}: a new, empty note, not an older one`)
    await tapper.keyboard.type(text)
    await done()
  }
  // The critique's case: two taps at the same place on lines two apart (32 pt).
  await setNote(await onSheet(300, 668), 'EINS', 'a tap with „Kommentieren“ opens a new note')
  await setNote(await onSheet(300, 636), 'ZWEI', 'a tap two lines lower opens a new note')
  // Beside the first pin as seen, inside its former 44 px target – where the browser moves a tap onto the pin.
  const one = (await pinList()).find(pin => pin.name.endsWith(': EINS'))
  await setNote([one.left - 6, one.top + one.height / 2], 'DREI', 'a tap just beside a pin opens a new note')
  const pinsNow = await pinList()
  assert.deepEqual(pinsNow.map(pin => pin.name.replace(/^Kommentar \d+: /, '')).sort(), ['DREI', 'EINS', 'ZWEI'], `three comments with their own text (${pinsNow.map(pin => pin.name)})`)
  pinsNow.forEach((a, i) => pinsNow.slice(i + 1).forEach(b => assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `„${a.name}“ and „${b.name}“ keep clear (${JSON.stringify([a, b])})`)))
  // A tap on the pin as seen opens it: the caret at the start, the head names the comment being edited.
  const a = pinsNow.find(pin => pin.name.endsWith(': EINS'))
  await tapper.touchscreen.tap(a.x + a.width / 2, a.y + a.height / 2)
  await expectFocus(noteField, 'a tap on the pin opens its note')
  assert.equal(await noteField.inputValue(), 'EINS', 'the tap on the pin opened its comment')
  assert.deepEqual(await noteField.evaluate(el => [el.selectionStart, el.selectionEnd]), [0, 0], 'the caret stands at the start, not at the end of the old text')
  assert.equal(await tapper.locator('.comment-popover .comment-head').textContent(), `${a.name.split(':')[0]} bearbeiten`, 'the head says which comment is being edited')
  await done()
  await twoLines.close()
  console.log('PASS phone 62 %: taps two lines apart and just beside a pin give separate comments; a tap on the pin edits it from the start')

  assert.deepEqual(errors, [], 'no runtime errors')
} finally {
  await browser.close()
}
})
