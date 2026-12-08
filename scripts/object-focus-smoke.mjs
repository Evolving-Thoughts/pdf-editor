// Objects on the page by keyboard (T28.1): Esc in a textbox leaves the focus on the box (its grip), the arrow keys move
// only what has the focus, a panel entry takes the focus to its object, Enter sets a textbox after a selection or on a fill line.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/object-focus-smoke.mjs
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { PNG_DATA_URL } from '../tests/imageFixtures.js'
import { collectErrors, launchBrowser, openFoil, pageReady, pdfInput, returnToSelection, topBar } from './browser-helper.mjs'

const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
collectErrors(p, errors)
/** What has the focus: tag and accessible name, never „BODY“ where an object should hold it. */
const focused = () => p.evaluate(() => { const el = document.activeElement; return `${el?.tagName} ${el?.getAttribute('aria-label') ?? ''}`.trim() })
async function expectFocus(expected, message) {
  for (let tries = 0; tries < 20 && await focused() !== expected; tries++) await p.waitForTimeout(50)
  assert.equal(await focused(), expected, message)
}
const boxAt = locator => locator.boundingBox().then(box => ({ x: Math.round(box.x), y: Math.round(box.y) }))
const notice = () => p.locator('p.visually-hidden[role="status"]').textContent()
const fill = () => topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true })
const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`)

try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const sheet = doc.addPage([595, 842])
  sheet.drawText('Mietvertrag', { x: 70, y: 780, size: 16, font })
  sheet.drawText('Name: ____________________', { x: 70, y: 560, size: 11, font })
  sheet.drawText('Kaution: drei Monatsmieten', { x: 70, y: 200, size: 11, font })
  doc.addPage([595, 842])
  await p.goto(process.env.SMOKE_URL ?? 'http://localhost:5199')
  await pdfInput(p).setInputFiles({ name: 'objekte-tastatur.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)
  const page = p.locator('.pages .page').first(), scale = (await page.boundingBox()).width / 595

  console.log('Enter mit „Ausfüllen“: das Textfeld kommt auf die Linie in Sicht und sagt es')
  await fill().focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
  await expectFocus('TEXTAREA Textfeld-Inhalt', 'Enter sets a textbox and puts the cursor in it')
  await p.waitForFunction(() => document.querySelector('p.visually-hidden[role="status"]')?.textContent.startsWith('Textfeld auf Seite 1 gesetzt'))
  assert.equal(await notice(), 'Textfeld auf Seite 1 gesetzt, auf der Linie zum Ausfüllen.')
  // „Name:“ starts at 70 pt, its baseline lies 282 pt below the top of the page.
  const now = await page.boundingBox(), label = { left: now.x + 70 * scale, baseline: now.y + 282 * scale }
  const field = p.locator('.textbox').first()
  await p.keyboard.type('Lena Hoffmann')
  const placed = await field.boundingBox()
  assert.ok(placed.x > label.left + 25 * scale && placed.x < label.left + 50 * scale, `the box starts at the line after „Name:“ (${placed.x}, label at ${label.left})`)
  assert.ok(placed.y < label.baseline && placed.y + placed.height > label.baseline - 4 * scale, `and stands on its line (${JSON.stringify(placed)}, baseline ${label.baseline})`)

  console.log('Esc: Fokus auf dem Objekt, Pfeiltaste bewegt es sichtbar')
  await p.keyboard.press('Escape')
  await expectFocus('BUTTON Textfeld verschieben', 'Esc leaves the focus on the box, not on <body>')
  assert.equal(await field.locator('textarea').inputValue(), 'Lena Hoffmann', 'the text is kept')
  assert.equal(await p.locator('.textbox.selected').count(), 1, 'the box stays chosen')
  assert.ok(await p.getByRole('button', { name: 'Textfeld verschieben', exact: true }).evaluate(el => el.matches(':focus-visible')), 'with a visible focus ring')
  const before = await boxAt(field)
  await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight')
  const moved = await boxAt(field)
  near(moved.x - before.x, 2 * scale, 1, 'two arrow presses move it by 2 pt')
  await p.keyboard.press('Control+z')
  assert.deepEqual(await boxAt(field), before, 'one undo takes the moves back')
  await p.keyboard.press('Enter')
  await expectFocus('TEXTAREA Textfeld-Inhalt', 'Enter on the grip edits the text again')
  await p.keyboard.press('End'); await p.keyboard.type('!')
  await p.keyboard.press('Escape')
  await expectFocus('BUTTON Textfeld verschieben', 'and Esc goes back to the grip')
  assert.equal(await field.locator('textarea').inputValue(), 'Lena Hoffmann!')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.textbox.selected').count(), 0, 'a second Esc ends the choice')
  await expectFocus('DIV Text von Seite 1, markierbar', 'the focus stays on the page, not on <body>')
  const resting = await boxAt(field)
  await p.keyboard.press('ArrowLeft')
  assert.deepEqual(await boxAt(field), resting, 'nothing chosen: the arrows move nothing')

  console.log('Panel: Enter auf dem Eintrag führt den Fokus zum Objekt; im Panel bewegen die Pfeile nichts')
  const panel = await openFoil(p)
  const entry = panel.locator('.foil-jump').first()
  await entry.focus(); await p.keyboard.press('Enter')
  await expectFocus('BUTTON Textfeld verschieben', 'the panel entry takes the focus to the box on the page')
  const fromPanel = await boxAt(field)
  await p.keyboard.press('ArrowDown')
  near((await boxAt(field)).y - fromPanel.y, scale, 1, 'the arrows move it after the panel')
  await entry.focus()
  assert.equal(await p.locator('.textbox.selected').count(), 1, 'still chosen while the panel has the focus')
  const inPanel = await boxAt(field)
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight')
  assert.deepEqual(await boxAt(field), inPanel, 'the arrows move nothing unseen while the focus is in the panel')
  await p.keyboard.press('Control+z')

  console.log('Maus: ein Klick auf das Textfeld lässt den Fokus auf dem Griff')
  await returnToSelection(p)
  await p.locator('.pages').focus()
  await field.locator('.drag-surface').click()
  await expectFocus('BUTTON Textfeld verschieben', 'a click on the box puts the focus on its grip')
  const clicked = await boxAt(field)
  await p.keyboard.press('Shift+ArrowUp')
  near(clicked.y - (await boxAt(field)).y, 10 * scale, 1, 'Shift+arrow moves it 10 pt')
  await p.keyboard.press('Escape')

  console.log('Markierter Text: das Textfeld kommt direkt dahinter')
  const kaution = await p.evaluate(() => {
    const span = [...document.querySelectorAll('.pages .page .textLayer span')].find(el => el.textContent.includes('Kaution:'))
    span.scrollIntoView({ block: 'center' })
    const text = span.firstChild, range = document.createRange()
    range.setStart(text, 0); range.setEnd(text, 'Kaution:'.length)
    getSelection().removeAllRanges(); getSelection().addRange(range)
    const box = range.getBoundingClientRect()
    return { right: box.right, top: box.top, bottom: box.bottom }
  })
  await fill().focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
  await expectFocus('TEXTAREA Textfeld-Inhalt', 'Enter sets a textbox after the selection')
  assert.equal(await notice(), 'Textfeld auf Seite 1 gesetzt, hinter dem markierten Text.')
  await p.keyboard.type('3 x 820')
  const after = await p.locator('.textbox').last().boundingBox()
  assert.ok(after.x >= kaution.right - 4 && after.x < kaution.right + 20 * scale, `the box starts right after „Kaution:“ (${after.x} vs ${kaution.right})`)
  near(after.y + after.height / 2, (kaution.top + kaution.bottom) / 2, 14, 'on the same line')
  await p.keyboard.press('Escape')
  await expectFocus('BUTTON Textfeld verschieben', 'Esc again on the grip')
  await p.keyboard.press('Escape')

  console.log('Ohne Linie und Auswahl: die Mitte, und die Ansage sagt es')
  await p.locator('.pages .page').nth(1).evaluate(el => el.scrollIntoView({ block: 'start' }))
  await p.waitForTimeout(200)
  await fill().focus(); await p.keyboard.press('Enter'); await p.keyboard.press('Enter')
  await expectFocus('TEXTAREA Textfeld-Inhalt', 'Enter sets a textbox on the empty page')
  assert.equal(await notice(), 'Textfeld auf Seite 2 gesetzt, in der Mitte des sichtbaren Bereichs.')
  await p.keyboard.press('Escape')
  await expectFocus('DIV Seite 2', 'an empty box goes, the focus stays on its page')
  assert.equal(await p.locator('.textbox').count(), 2, 'the empty box is gone')
  await p.keyboard.press('Escape')

  console.log('Bild: Esc im Maßfeld führt zurück zum Bild, die Pfeile bewegen es')
  await returnToSelection(p)
  await p.locator('input[accept="image/png,image/jpeg"]').setInputFiles({ name: 'punkt.png', mimeType: 'image/png', buffer: Buffer.from(PNG_DATA_URL.split(',')[1], 'base64') })
  const image = p.locator('.image-overlay.selected')
  await image.waitFor()
  await expectFocus(`DIV Bild: punkt.png`, 'an inserted image takes the focus')
  const width = p.getByRole('spinbutton', { name: 'Breite in Millimetern', exact: true })
  await width.focus(); await p.keyboard.press('Escape')
  await expectFocus('DIV Bild: punkt.png', 'Esc in the size field goes back to the image')
  const imageBefore = await image.evaluate(el => parseFloat(el.style.left))
  await p.keyboard.press('ArrowRight')
  near(await image.evaluate(el => parseFloat(el.style.left)) - imageBefore, scale, 0.5, 'the arrows move the image')
  await p.keyboard.press('Escape')

  assert.deepEqual(errors, [])
  console.log('PASS object focus: Esc keeps the focus on the textbox grip, arrows move only what has the focus, panel entry and click focus the object, Enter sets a textbox on a fill line, after a selection or in the middle with a notice, image fields return to the image')
} catch (error) {
  console.error('Browser errors:', errors, 'focus:', await focused().catch(() => '?'))
  await p.screenshot({ path: (process.env.SMOKE_ARTIFACT_DIR ?? '.') + '/object-focus-failure.png', fullPage: true }).catch(() => undefined)
  throw error
} finally { await browser.close() }
