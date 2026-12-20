// Keyboard only (T22.1): Enter sets the active tool's object in the middle of the visible page; single keys can be turned off.
// T26.5: single keys start off; turned on, a key switch says „… gewählt · Rückgängig“, and letters right after a page click switch nothing.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/keyboard-place-smoke.mjs
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import {
  collectErrors, pageReady, pdfInput, SHORTCUTS_ENTRY, shortcutsDialog, SINGLE_KEYS_STORAGE, singleKeysSwitch, topBar,
} from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('keyboard-place', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
collectErrors(p, errors)
const focused = locator => locator.evaluate(el => el === document.activeElement, undefined, { timeout: 2000 })
async function expectFocus(locator, message) {
  for (let tries = 0; tries < 20 && !(await focused(locator).catch(() => false)); tries++) await p.waitForTimeout(50)
  assert.ok(await focused(locator).catch(() => false), message)
}
const blur = () => p.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
const helpPanel = () => p.getByRole('complementary', { name: 'Hilfe', exact: true })
/** Center of the part of the first page that is visible, in screen pixels. */
const visibleMiddle = () => p.evaluate(() => {
  const page = document.querySelector('.pages .page').getBoundingClientRect(), view = document.querySelector('.pages').getBoundingClientRect()
  return { x: (Math.max(page.left, view.left) + Math.min(page.right, view.right)) / 2, y: (Math.max(page.top, view.top) + Math.min(page.bottom, view.bottom)) / 2 }
})
const toolPressed = (page, name) => topBar(page).getByRole('button', { name, exact: true }).getAttribute('aria-pressed')
const near = (actual, expected, tolerance, message) => assert.ok(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`)

try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), serif = await doc.embedFont(StandardFonts.TimesRoman)
  const blank = doc.addPage([595, 842])
  blank.drawText('Seite zum Ausfüllen per Tastatur.', { x: 50, y: 760, size: 12, font })
  // T26.14: a column of 10-pt serif labels down the left: wherever the middle of the visible page is, text is beside it.
  for (let y = 80; y <= 720; y += 16) blank.drawText(`Position ${(y - 64) / 16}: Angaben zur Wohnung`, { x: 50, y, size: 10, font: serif })
  await p.goto(baseURL ?? 'http://localhost:5199')
  await p.evaluate(key => localStorage.removeItem(key), SINGLE_KEYS_STORAGE)
  await pdfInput(p).setInputFiles({ name: 'tastatur-setzen.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)

  // T26.5: out of the box letters are text, not tools: no key in the bar, in its tooltips or in „Mehr“.
  await blur()
  for (const key of ['t', 'r', 'k', 'z']) await p.keyboard.press(key)
  assert.equal(await topBar(p).locator('.bar-tasks [aria-pressed="true"]').count(), 0, 'single keys are off out of the box')
  assert.equal(await topBar(p).locator('[aria-keyshortcuts]:not([aria-keyshortcuts^="Control"])').count(), 0, 'no tool announces a single key')
  assert.equal(await topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true }).getAttribute('data-tip-key'), null, 'the tooltip names no key while keys are off')
  await p.keyboard.press('?')
  assert.equal(await shortcutsDialog(p).count() + await helpPanel().count(), 0, '„?“ is off out of the box')
  // Turned on in the overview, the choice stays on this device.
  const fileButton = topBar(p).locator('.bar-file')
  await fileButton.click()
  await p.getByRole('menu', { name: 'Datei' }).getByRole('menuitem', { name: SHORTCUTS_ENTRY, exact: true }).click()
  await shortcutsDialog(p).waitFor()
  assert.equal(await singleKeysSwitch(p).getAttribute('aria-checked'), 'false')
  const listed = await shortcutsDialog(p).locator('tbody tr').evaluateAll(rows => rows.map(row => `${row.querySelector('th').textContent}=${row.querySelector('td').textContent}`))
  for (const [key, label] of [['H', 'Symbol'], ['G', 'Stempel'], ['Z', 'Stift'], ['W', 'Radierer'], ['D', 'Text erkennen']])
    assert.ok(listed.includes(`${key}=${label} · aus`), `the overview lists ${key} for ${label} (${listed.join(', ')})`)
  await p.keyboard.press(' ')
  assert.equal(await singleKeysSwitch(p).getAttribute('aria-checked'), 'true')
  assert.equal(await p.evaluate(key => localStorage.getItem(key), SINGLE_KEYS_STORAGE), 'on', 'turning them on is kept on this device')
  await p.keyboard.press('Escape'); await shortcutsDialog(p).waitFor({ state: 'detached' })
  assert.equal(await topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true }).getAttribute('data-tip-key'), 'T', 'with keys on the tooltip names the key')

  // A switch by key says so for a few seconds, politely; „Rückgängig“ brings back the tool before.
  await blur()
  await p.keyboard.press('r')
  const switched = p.locator('.tool-switch-note[data-visible]')
  await switched.filter({ hasText: 'Rechteck gewählt' }).waitFor()
  assert.equal(await p.locator('.tool-switch-note:not(.lock-note)').getAttribute('role'), 'status', 'the hint is a polite status')
  await p.waitForTimeout(150)
  assert.equal(await p.evaluate(() => document.activeElement === document.body), true, 'the hint does not take the focus')
  await switched.getByRole('button', { name: 'Rückgängig: zurück zum Auswählen', exact: true }).click()
  assert.equal(await topBar(p).locator('.bar-tasks [aria-pressed="true"]').count(), 0, 'Rückgängig brings back selecting')
  await switched.waitFor({ state: 'detached' })
  await blur()
  await p.keyboard.press('k'); await p.keyboard.press('r')
  await switched.getByRole('button', { name: 'Rückgängig: zurück zu Kommentieren', exact: true }).click()
  assert.equal(await toolPressed(p, 'Kommentieren'), 'true', 'Rückgängig brings back the tool before, not just selecting')
  await p.keyboard.press('Escape')
  await blur()
  // The pointer rests elsewhere: on the hint it would keep it.
  await p.mouse.move(5, 5)
  await p.keyboard.press('k')
  await switched.filter({ hasText: 'Kommentieren gewählt' }).waitFor()
  await switched.waitFor({ state: 'detached', timeout: 6000 })
  assert.equal(await toolPressed(p, 'Kommentieren'), 'true', 'the hint goes by itself after about 4 s, the tool stays')
  await p.keyboard.press('Escape')

  // Typing after a click on the page switches no tool: the letters were meant for a field (T26.5).
  const firstPage = p.locator('.pages .page').first()
  const pageBox = await firstPage.boundingBox()
  await p.mouse.click(pageBox.x + pageBox.width * .5, pageBox.y + pageBox.height * .6)
  await p.keyboard.type('Grundmiete 820', { delay: 40 })
  assert.equal(await topBar(p).locator('.bar-tasks [aria-pressed="true"]').count(), 0, 'typing after a page click switches no tool')
  assert.equal(await p.getByRole('dialog').count(), 0, 'and opens no dialog (U would open the signature pad)')
  await p.locator('.tool-switch-note[data-visible]').filter({ hasText: 'Kein Feld offen' }).waitFor()
  await p.keyboard.press('Escape')
  await p.keyboard.press('r')
  assert.equal(await toolPressed(p, 'Zuletzt: Rechteck'), 'true', 'Esc frees the letters again')
  await p.keyboard.press('r')

  // T, Enter: a textbox in the middle of the visible page, the cursor in it.
  await blur()
  await p.keyboard.press('t')
  assert.equal(await toolPressed(p, 'Ausfüllen'), 'true')
  assert.ok(await topBar(p).getByRole('button', { name: 'Ausfüllen', exact: true }).getAttribute('aria-description'), 'the tool says what Enter does')
  await p.keyboard.press('Enter')
  const field = p.getByRole('textbox', { name: 'Textfeld-Inhalt' })
  await expectFocus(field, 'Enter sets a textbox and puts the cursor in it')
  await p.keyboard.type('Hallo Tastatur')
  const middle = await visibleMiddle(), box = await p.locator('.textbox').boundingBox()
  near(box.x, middle.x, 40, 'the textbox starts at the visible middle (x)')
  near(box.y, middle.y, 40, 'the textbox starts at the visible middle (y)')
  // T26.14: like a click, Enter takes the size and font of the text beside the spot.
  const typed = await p.locator('.textbox textarea').evaluate(el => ({ family: getComputedStyle(el).fontFamily, size: parseFloat(getComputedStyle(el).fontSize) }))
  const scale = (await p.locator('.pages .page').first().boundingBox()).width / 595
  assert.match(typed.family, /Times/, `Enter takes the serif font around it (${typed.family})`)
  near(typed.size, 10 * scale, .6, 'Enter takes the 10-pt size around it')
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
  assert.equal(await p.locator('.textbox').count(), 1)
  assert.equal(await p.locator('.textbox textarea').inputValue(), 'Hallo Tastatur')

  // K, Enter: a comment with its note open.
  await p.keyboard.press('k')
  await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('textbox', { name: 'Kommentartext' }), 'Enter sets a comment with its note open')
  await p.keyboard.type('Notiz per Tastatur')
  await p.keyboard.press('Control+Enter')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: /^Kommentar 1: Notiz per Tastatur/ }).waitFor()

  // Enter on the active tool's own button sets the object too, and keeps the tool on.
  await p.keyboard.press('k')
  const commentButton = topBar(p).getByRole('button', { name: 'Kommentieren', exact: true })
  await commentButton.focus(); await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('textbox', { name: 'Kommentartext' }), 'Enter on the active tool button sets a comment')
  assert.equal(await toolPressed(p, 'Kommentieren'), 'true', 'Enter on the active tool button does not switch it off')
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
  assert.equal(await p.locator('.comment-pin').count(), 1, 'an empty note is no comment')

  // R, Enter: a rectangle, focused; arrows move it; each step can be undone.
  await blur()
  await p.keyboard.press('r')
  await p.keyboard.press('Enter')
  const shape = p.locator('.shape-overlay')
  await expectFocus(shape, 'Enter sets a rectangle and focuses it')
  const placed = await shape.boundingBox()
  for (let step = 0; step < 5; step++) await p.keyboard.press('ArrowRight')
  near((await shape.boundingBox()).x, placed.x + 5, 1.5, 'arrows move the rectangle')
  await p.keyboard.press('Control+z')
  near((await shape.boundingBox()).x, placed.x, 1.5, 'one undo takes back the moves')
  await p.keyboard.press('Control+z')
  assert.equal(await shape.count(), 0, 'the next undo takes back the placing')
  await p.keyboard.press('Control+y')
  assert.equal(await shape.count(), 1)
  await p.keyboard.press('Escape')

  // A tool taken from „Mehr“ by keyboard: focus lands on its own place in the bar, so Enter sets its object (T22.6).
  const more = topBar(p).getByRole('button', { name: 'Mehr', exact: true })
  await more.focus(); await p.keyboard.press('Enter')
  await p.getByRole('menu', { name: 'Weitere Werkzeuge' }).waitFor()
  await p.keyboard.press('o')
  const ellipseButton = topBar(p).locator('.bar-recent-slot').getByRole('button', { name: 'Zuletzt: Ellipse', exact: true })
  await expectFocus(ellipseButton, 'after choosing from „Mehr“ the focus is on the chosen tool')
  assert.equal(await ellipseButton.getAttribute('aria-pressed'), 'true')
  await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('group', { name: 'Ellipse', exact: true }), 'Enter there sets an ellipse, named in German')
  assert.equal(await p.getByRole('menu', { name: 'Weitere Werkzeuge' }).count(), 0, 'Enter does not open „Mehr“ again')
  await p.keyboard.press('Control+z')
  await p.keyboard.press('Escape')

  // „?“ opens the help at „Tastenkürzel“ (T26.17); from there the overview, whose switch turns single keys off, Strg shortcuts stay.
  await blur()
  await p.keyboard.press('?')
  await helpPanel().waitFor()
  await expectFocus(p.locator('#help-tastenkuerzel-title'), '„?“ lands on the keys in the help')
  await helpPanel().getByRole('button', { name: 'Einzeltasten-Kürzel einstellen …', exact: true }).click()
  await shortcutsDialog(p).waitFor()
  await expectFocus(singleKeysSwitch(p), 'the overview starts on its switch')
  const table = await shortcutsDialog(p).innerText()
  for (const text of ['Strg', 'Enter', 'Esc', 'Pfeiltasten', 'Rechteck', 'Schwärzen']) assert.ok(table.includes(text), `the overview lists ${text}`)
  await p.keyboard.press(' ')
  assert.equal(await singleKeysSwitch(p).getAttribute('aria-checked'), 'false')
  assert.equal(await p.evaluate(key => localStorage.getItem(key), SINGLE_KEYS_STORAGE), 'off', 'the choice is kept on this device')
  await p.keyboard.press('Escape'); await shortcutsDialog(p).waitFor({ state: 'detached' })
  await p.keyboard.press('Escape'); await helpPanel().waitFor({ state: 'detached' })
  await blur()
  for (const key of ['t', 'r', 'k']) await p.keyboard.press(key)
  assert.equal(await topBar(p).locator('.bar-tasks [aria-pressed="true"]').count(), 0, 'letters switch no tool while single keys are off')
  assert.equal(await topBar(p).locator('.bar-task kbd').count(), 0, 'the bar stops showing letter keys')
  await p.keyboard.press('?')
  assert.equal(await shortcutsDialog(p).count() + await helpPanel().count(), 0, '„?“ is off as well')

  // The file menu reaches the overview; focus returns to the file button.
  const file = topBar(p).locator('.bar-file')
  await file.focus(); await p.keyboard.press('Enter')
  await p.getByRole('menu', { name: 'Datei' }).getByRole('menuitem', { name: SHORTCUTS_ENTRY, exact: true }).click()
  await shortcutsDialog(p).waitFor()
  await p.keyboard.press(' ')
  assert.equal(await singleKeysSwitch(p).getAttribute('aria-checked'), 'true')
  await shortcutsDialog(p).getByRole('button', { name: 'Schließen', exact: true }).click()
  await expectFocus(file, 'closing the overview returns to the file button')
  await blur(); await p.keyboard.press('t')
  assert.equal(await toolPressed(p, 'Ausfüllen'), 'true', 'single keys work again')

  // The page itself takes the focus while a placing tool is on; Enter there sets a redaction area on that page.
  await p.keyboard.press('Escape')
  await p.keyboard.press('s')
  const sheet = p.locator('.pages .page').first()
  await sheet.focus()
  assert.ok(await sheet.getAttribute('aria-description'), 'the focused page says what Enter does')
  await p.keyboard.press('Enter')
  const mark = p.locator('.redaction-overlay')
  await expectFocus(mark, 'Enter on the page sets a redaction area and focuses it')
  const markBox = await mark.boundingBox()
  await p.keyboard.press('ArrowDown')
  near((await mark.boundingBox()).y, markBox.y + 1, 1.5, 'arrows move the redaction area')
  await p.keyboard.press('Delete')
  assert.equal(await mark.count(), 0)
  await p.keyboard.press('Escape')
  assert.deepEqual(errors, [])
  console.log('PASS keyboard placing: single keys off out of the box, on with hint and Rückgängig, held after a page click; textbox, comment, tool button, rectangle with arrows and undo, redaction area from the focused page; overview by „?“ and file menu, single keys off and on')
} catch (error) {
  console.error('Browser errors:', errors)
  await p.screenshot({ path: (process.env.SMOKE_ARTIFACT_DIR ?? '.') + '/keyboard-place-failure.png', fullPage: true }).catch(() => undefined)
  throw error
} finally { await browser.close() }
})
