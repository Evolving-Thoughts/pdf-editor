// Mehrfachauswahl (T26.16) with real input: Umschalt-Klick, Rahmen, Strg+A, a group moved by mouse and by arrow keys,
// Tab into the group bar, deleting and duplicating, and each of these undone in one step.
// T27.7: freehand lines in the group, the foil panel marking every chosen entry, „Ausrichten und verteilen“ in words, the phone's
// group bar in one row at 390 and 320 (T28.6: its „Mehr“ leaves the chosen ones in sight), no aria-selected outside tabs and options, notes beside the page following a drag.
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, openFoil, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('multi-select', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5203'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-editor-multi-select-'))
mkdirSync(artifacts, { recursive: true })
const browser = await launchBrowser()
const errors = []
const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const undo = page => page.keyboard.press('Control+z')

const shapes = page => page.locator('.pages .page').first().locator('.shape-overlay')
const places = page => shapes(page).evaluateAll(nodes => nodes.map(node => [parseFloat(node.style.left), parseFloat(node.style.top)]))
const selectedCount = async page => {
  const shown = await page.locator('.pages [data-grouped]:not(.ink-chosen)').count()
  // Each chosen member says so in its description; aria-selected belongs to tabs, options and grid cells only.
  const told = await page.locator('.pages [aria-description="gewählt"]').count()
  const stray = await page.evaluate(() => [...document.querySelectorAll('[aria-selected]')]
    .filter(el => !['tab', 'option', 'row', 'gridcell', 'columnheader', 'rowheader', 'treeitem'].includes(el.getAttribute('role'))).length)
  assert.equal(stray, 0, 'no aria-selected outside tabs, options and grids')
  assert.equal(told, shown, 'every chosen member is described as „gewählt“')
  return shown
}
const openArrange = async page => {
  const trigger = groupBar(page).getByRole('button', { name: 'Ausrichten und verteilen', exact: true })
  if (await trigger.getAttribute('aria-expanded') !== 'true') await trigger.click()
}
const announcement = page => page.locator('.selection-announcement').textContent()
// T27.7: freehand lines. Each stroke carries an unseen wider line to press on; strokes written close together are one drawing.
const strokes = page => page.locator('.pages .page').first().locator('.stroke')
const strokeHits = page => page.locator('.pages .page').first().locator('.stroke-hit')
const strokePaths = page => strokes(page).evaluateAll(paths => paths.map(path => path.getAttribute('d')))
/** A point on a straight stroke, away from its round ends. */
async function onStroke(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width * 0.4, y: box.y + box.height / 2 }
}
async function drawLines(page, lines) {
  await chooseTool(page, 'Stift')
  const box = await page.locator('.pages .page').first().boundingBox()
  for (const [fx, fy, length] of lines) {
    const x = box.x + fx * box.width, y = box.y + fy * box.height
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + length * box.width, y, { steps: 8 })
    await page.mouse.up()
  }
  await page.keyboard.press('Escape')
}
const groupFrame = page => page.locator('.group-frame')
const groupBar = page => page.getByRole('toolbar', { name: 'Aktionen für die Auswahl', exact: true })
/** T28.6: with „Mehr für die Auswahl“ open, every chosen one stands whole between the head and the list (the page moved them). */
async function chosenInSight(page, list, label) {
  await page.waitForFunction(() => { const pages = document.querySelector('.pages'), last = pages.dataset.lastTop; pages.dataset.lastTop = String(pages.scrollTop); return last === String(pages.scrollTop) }, null, { polling: 100 })
  const sight = await page.evaluate(() => {
    const list = document.querySelector('.group-bar .group-popover').getBoundingClientRect(), pages = document.querySelector('.pages').getBoundingClientRect()
    return { list: list.top, pages: pages.top, chosen: [...document.querySelectorAll('.pages [data-grouped]')].map(el => { const r = el.getBoundingClientRect(); return { top: r.top, bottom: r.bottom } }) }
  })
  assert.ok(sight.chosen.length > 0 && sight.chosen.every(box => box.top >= sight.pages - 0.5 && box.bottom <= sight.list + 0.5), `${label}: the list covers none of the chosen ones (${JSON.stringify(sight)})`)
  assert.ok(await list.evaluate(el => el.getBoundingClientRect().height) <= 0.5 * (await page.evaluate(() => innerHeight)), `${label}: the list takes at most half the height`)
}

async function open(page) {
  await page.goto(base)
  await pdfInput(page).setInputFiles(fixture)
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
}

/** Spots as fractions of the page, so the same layout works at every width. */
async function drawRectangles(page, spots) {
  await chooseTool(page, 'Rechteck')
  const box = await page.locator('.pages .page').first().boundingBox()
  for (const [fx, fy] of spots) {
    const x = box.x + fx * box.width, y = box.y + fy * box.height
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + box.width / 10, y + box.width / 20, { steps: 5 })
    await page.mouse.up()
  }
  await returnToSelection(page)
  assert.equal(await shapes(page).count(), spots.length)
}

async function center(locator) {
  const box = await locator.boundingBox()
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** T27.7: on phones the group bar is one row of 48 px over the tabs, like the text bar, with nothing cut off. */
async function oneRow(page, label) {
  const bar = groupBar(page)
  const box = await bar.boundingBox()
  const parts = await bar.evaluate(el => [...el.children].map(child => child.getBoundingClientRect()).filter(r => r.width > 0).map(r => [r.top, r.bottom]))
  assert.ok(box.height <= 48.5, `${label}: the group bar is one row like the text bar (${box.height} px)`)
  assert.ok(parts.every(([top, bottom]) => top >= box.y - 0.5 && bottom <= box.y + box.height + 0.5), `${label}: every control stands in the one row`)
  assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth + 1), `${label}: nothing in the bar is cut off`)
  const tabs = await page.locator('.bar-tasks').boundingBox()
  assert.ok(box.y + box.height <= tabs.y + 1, `${label}: the bar stands over the tabs, not on them`)
}

const moved = (before, after) => after.map(([x, y], index) => [Math.round(x - before[index][0]), Math.round(y - before[index][1])])

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await open(page)
  // The foil panel is open from the start: opening it later moves the page while the test points at it.
  const panel = await openFoil(page)
  await page.waitForTimeout(500)
  await drawRectangles(page, [[0.13, 0.5], [0.36, 0.56], [0.6, 0.62]])
  const start = await places(page)

  console.log('Umschalt-Klick baut eine Gruppe')
  await shapes(page).nth(0).click()
  await shapes(page).nth(1).click({ modifiers: ['Shift'] })
  await shapes(page).nth(2).click({ modifiers: ['Shift'] })
  assert.equal(await selectedCount(page), 3)
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '3 Ergänzungen gewählt')
  assert.equal(await announcement(page), '3 Ergänzungen gewählt')
  await groupBar(page).getByText('3 gewählt', { exact: true }).waitFor()
  // The foil panel marks every chosen entry, as it marks a single one.
  assert.equal(await panel.locator('.foil-jump[data-chosen]').count(), 3, 'the panel marks all three')
  assert.equal(await panel.locator('.foil-jump[aria-description="gewählt"]').count(), 3)
  // Umschalt-Klick takes one away again.
  await shapes(page).nth(2).click({ modifiers: ['Shift'] })
  assert.equal(await selectedCount(page), 2)
  await shapes(page).nth(2).click({ modifiers: ['Shift'] })

  console.log('Ziehen bewegt alle, Rückgängig in einem Schritt')
  const from = await center(shapes(page).nth(1))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 40, from.y + 30, { steps: 6 })
  await page.mouse.up()
  const dragged = moved(start, await places(page))
  assert.ok(dragged.every(([dx, dy]) => dx === dragged[0][0] && dy === dragged[0][1] && dx > 30 && dy > 20), `all moved alike: ${JSON.stringify(dragged)}`)
  assert.equal(await selectedCount(page), 3, 'the group stays selected after the drag')
  await undo(page)
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])

  console.log('Pfeiltasten bewegen alle; Wiederholungen sind ein Schritt')
  await groupFrame(page).focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ArrowDown')
  const keyed = moved(start, await places(page))
  assert.ok(keyed.every(([dx, dy]) => dx === keyed[0][0] && dy === keyed[0][1] && dx > 5 && dy > 0), `arrow keys move all: ${JSON.stringify(keyed)}`)
  await undo(page)
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])

  console.log('Tab erreicht die Gruppenleiste und zurück')
  await groupFrame(page).focus()
  await page.keyboard.press('Tab')
  assert.ok(await groupBar(page).evaluate(bar => bar.contains(document.activeElement)), 'Tab goes into the group bar')
  await page.keyboard.press('Shift+Tab')
  assert.ok(await groupFrame(page).evaluate(frame => frame === document.activeElement), 'Shift+Tab goes back to the frame')

  console.log('Esc hebt auf, Rahmen ziehen wählt, Strg+A wählt alle')
  await page.keyboard.press('Escape')
  assert.equal(await selectedCount(page), 0)
  const first = await shapes(page).nth(0).boundingBox(), second = await shapes(page).nth(1).boundingBox()
  await page.mouse.move(first.x - 20, first.y - 20)
  await page.mouse.down()
  await page.mouse.move(second.x + second.width / 2, second.y + second.height / 2, { steps: 6 })
  await page.mouse.up()
  assert.equal(await selectedCount(page), 2, 'the frame catches the two it touches')
  await page.keyboard.press('Control+a')
  assert.equal(await selectedCount(page), 3, 'Strg+A selects all additions of the page')

  console.log('Ausrichten und gemeinsame Kontur sind je ein Schritt')
  await openArrange(page)
  // Seven choices, each with its words on it, not only an icon.
  const choices = groupBar(page).getByRole('group', { name: 'Ausrichten und verteilen', exact: true }).getByRole('button')
  assert.deepEqual(await choices.evaluateAll(buttons => buttons.map(button => button.textContent.trim())), [
    'Links ausrichten', 'Mittig ausrichten', 'Rechts ausrichten', 'Oben ausrichten', 'Unten ausrichten', 'Waagerecht gleichmäßig verteilen', 'Senkrecht gleichmäßig verteilen'])
  await groupBar(page).getByRole('button', { name: 'Links ausrichten', exact: true }).click()
  const lefts = (await places(page)).map(([x]) => Math.round(x))
  assert.ok(lefts.every(x => x === lefts[0]), `aligned left: ${lefts}`)
  await groupBar(page).getByRole('button', { name: 'Waagerecht gleichmäßig verteilen', exact: true }).waitFor()
  await undo(page)
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])
  const widthsNow = () => shapes(page).evaluateAll(nodes => nodes.map(node => node.querySelector('path')?.getAttribute('stroke-width')))
  await groupBar(page).getByRole('combobox', { name: 'Strichstärke für alle', exact: true }).selectOption('6')
  assert.deepEqual(await widthsNow(), ['6', '6', '6'])
  await undo(page)
  assert.deepEqual(await widthsNow(), ['3', '3', '3'])

  console.log('Duplizieren und Löschen sind je ein Schritt')
  await groupBar(page).getByRole('button', { name: 'Auswahl duplizieren', exact: true }).click()
  assert.equal(await shapes(page).count(), 6)
  assert.equal(await selectedCount(page), 3, 'the copies are the new selection')
  await undo(page)
  assert.equal(await shapes(page).count(), 3)
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Delete')
  assert.equal(await shapes(page).count(), 0)
  await undo(page)
  assert.equal(await shapes(page).count(), 3)
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])
  await page.screenshot({ path: join(artifacts, 'multi-select-mouse.png') })

  console.log('Stiftlinien: wählbar, in der Gruppe verschoben und dupliziert, Rückgängig je ein Schritt')
  // Two strokes 2 % of the page apart are one drawing, as on the foil.
  await drawLines(page, [[0.2, 0.8, 0.12], [0.2, 0.82, 0.12]])
  assert.equal(await strokes(page).count(), 2)
  // T28.3: a free line is a drawing, never a signature – in the list, the filter and its remove button.
  const drawingRow = panel.locator('.foil-item[data-kind="ink"]')
  assert.equal(await drawingRow.locator('.foil-title').innerText(), 'Zeichnung')
  assert.equal(await drawingRow.getByRole('button', { name: 'Diese Zeichnung löschen', exact: true }).count(), 1)
  const kinds = await panel.getByRole('group', { name: 'Nach Art filtern' }).getByRole('button').evaluateAll(buttons => buttons.map(button => button.textContent.replace(/\s+/g, ' ').trim()))
  assert.ok(kinds.includes('Zeichnung 1') && !kinds.some(kind => kind.startsWith('Unterschrift')), `the filter has „Zeichnung“, no „Unterschrift“ (${kinds.join(', ')})`)
  const inkStart = await strokePaths(page)
  let at = await onStroke(strokeHits(page).nth(0))
  await page.mouse.click(at.x, at.y)
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '1 Ergänzung gewählt', 'a press on a line chooses its whole drawing')
  assert.equal(await announcement(page), '1 Ergänzung gewählt')
  await shapes(page).nth(0).click({ modifiers: ['Shift'] })
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '2 Ergänzungen gewählt')
  assert.equal(await panel.locator('.foil-jump[data-chosen]').count(), 2, 'the panel marks the drawing and the rectangle')
  assert.equal(await page.locator('.pages .ink-chosen').count(), 1, 'the drawing in a group has its own outline')
  at = await onStroke(strokeHits(page).nth(1))
  await page.mouse.move(at.x, at.y)
  await page.mouse.down()
  await page.mouse.move(at.x + 30, at.y + 20, { steps: 6 })
  await page.mouse.up()
  const inkDragged = await strokePaths(page)
  assert.ok(inkDragged.every((d, index) => d !== inkStart[index]), 'both strokes of the drawing moved')
  assert.deepEqual(moved(start, await places(page)).map(([dx, dy]) => dx > 20 && dy > 10), [true, false, false], 'the rectangle in the group moved, the others did not')
  await undo(page)
  assert.deepEqual(await strokePaths(page), inkStart, 'one undo puts the drawing back')
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])
  await groupFrame(page).focus()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowRight')
  assert.ok((await strokePaths(page)).every((d, index) => d !== inkStart[index]), 'arrow keys move the drawing')
  await undo(page)
  assert.deepEqual(await strokePaths(page), inkStart, 'arrow-key repeats are one undo step')
  await page.keyboard.press('Control+a')
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '4 Ergänzungen gewählt', 'Strg+A takes the drawing as one')
  await openArrange(page)
  await groupBar(page).getByRole('button', { name: 'Links ausrichten', exact: true }).click()
  const inkLeft = (await page.locator('.pages .ink-chosen').boundingBox()).x + 2
  const shapeLeft = (await shapes(page).nth(0).boundingBox()).x
  assert.ok(Math.abs(inkLeft - shapeLeft) < 1.5, `the drawing is aligned by its outline: ${inkLeft} vs ${shapeLeft}`)
  await undo(page)
  assert.deepEqual(await strokePaths(page), inkStart, 'aligning is one undo step')
  // Entf deletes only from the group frame, not from the arrange list (T28.8).
  await page.keyboard.press('Delete')
  assert.equal(await strokes(page).count() > 0, true, 'Entf in the arrange list deletes nothing')
  await groupFrame(page).focus()
  await page.keyboard.press('Delete')
  assert.equal(await strokes(page).count(), 0, 'deleting the group takes the drawing along')
  await undo(page)
  assert.deepEqual(await strokePaths(page), inkStart)
  await page.keyboard.press('Escape')
  at = await onStroke(strokeHits(page).nth(0))
  await page.mouse.click(at.x, at.y)
  await groupBar(page).getByRole('button', { name: 'Auswahl duplizieren', exact: true }).click()
  assert.equal(await strokes(page).count(), 4, 'duplicating copies every stroke of the drawing')
  await undo(page)
  assert.deepEqual(await strokePaths(page), inkStart)
  await page.keyboard.press('Escape')
  // A frame drawn over part of the drawing catches all of it.
  const firstLine = await strokeHits(page).nth(0).boundingBox()
  await page.mouse.move(firstLine.x - 10, firstLine.y - 10)
  await page.mouse.down()
  await page.mouse.move(firstLine.x + 10, firstLine.y + firstLine.height / 2, { steps: 5 })
  await page.mouse.up()
  assert.equal(await groupFrame(page).getAttribute('aria-label'), '1 Ergänzung gewählt', 'the frame catches the whole drawing')
  await page.screenshot({ path: join(artifacts, 'multi-select-ink.png') })
  await context.close()

  console.log('Touch: langer Druck startet „Auswählen“, Tippen fügt hinzu, Ziehen bewegt alle, Fertig beendet')
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const touch = await phone.newPage()
  collectErrors(touch, errors)
  await open(touch)
  await drawRectangles(touch, [[0.15, 0.3], [0.45, 0.4], [0.7, 0.5]])
  const session = await phone.newCDPSession(touch)
  const finger = async (locator, { hold = 0, to = null } = {}) => {
    const at = await center(locator)
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    if (hold) await touch.waitForTimeout(hold)
    if (to) for (let step = 1; step <= 6; step++)
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: at.x + to.x * step / 6, y: at.y + to.y * step / 6 }] })
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await touch.waitForTimeout(80)
  }
  // A freehand line drawn with the finger joins „Auswählen“ by a tap, like any other addition (T27.7).
  await chooseTool(touch, 'Stift', 'tap')
  const sheet = await touch.locator('.pages .page').first().boundingBox()
  const lineFrom = { x: sheet.x + sheet.width * 0.2, y: sheet.y + sheet.height * 0.75 }
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [lineFrom] })
  for (let step = 1; step <= 8; step++)
    await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: lineFrom.x + sheet.width * 0.3 * step / 8, y: lineFrom.y }] })
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await touch.keyboard.press('Escape')
  assert.equal(await strokes(touch).count(), 1)
  const touchStart = await places(touch)
  await finger(shapes(touch).nth(0), { hold: 800 })
  await groupBar(touch).getByRole('button', { name: 'Fertig', exact: true }).waitFor()
  await groupBar(touch).getByText('1 gewählt', { exact: true }).waitFor()
  await finger(shapes(touch).nth(1))
  await finger(shapes(touch).nth(2))
  await groupBar(touch).getByText('3 gewählt', { exact: true }).waitFor()
  assert.equal(await selectedCount(touch), 3)
  assert.equal(await announcement(touch), '3 Ergänzungen gewählt')
  await finger(shapes(touch).nth(2))
  assert.equal(await selectedCount(touch), 2, 'a tap takes one away again')
  await finger(shapes(touch).nth(2))
  await oneRow(touch, '390 with formatting and „Fertig“')
  // Formatting, arranging and copying wait in „Mehr“, each with its words.
  await groupBar(touch).getByRole('button', { name: 'Mehr für die Auswahl', exact: true }).tap()
  const more = groupBar(touch).getByRole('group', { name: 'Mehr für die Auswahl', exact: true })
  await more.getByRole('combobox', { name: 'Strichstärke für alle', exact: true }).waitFor()
  assert.equal((await more.getByRole('button', { name: 'Links ausrichten', exact: true }).textContent()).trim(), 'Links ausrichten')
  await more.getByRole('button', { name: 'Auswahl duplizieren', exact: true }).waitFor()
  await chosenInSight(touch, more, '390')
  await touch.screenshot({ path: join(artifacts, 'multi-select-touch-more.png') })
  await more.getByRole('button', { name: 'Links ausrichten', exact: true }).tap()
  const phoneLefts = (await places(touch)).map(([x]) => Math.round(x))
  assert.ok(phoneLefts.every(x => x === phoneLefts[0]), `aligned left on the phone: ${phoneLefts}`)
  await undo(touch)
  assert.deepEqual(moved(touchStart, await places(touch)), [[0, 0], [0, 0], [0, 0]])
  await touch.keyboard.press('Escape')
  assert.equal(await more.count(), 0, 'Esc closes the list')
  assert.equal(await selectedCount(touch), 3, 'and keeps the group')
  await touch.screenshot({ path: join(artifacts, 'multi-select-touch.png') })
  await finger(shapes(touch).nth(1), { to: { x: 30, y: 40 } })
  const touchMoved = moved(touchStart, await places(touch))
  assert.ok(touchMoved.every(([dx, dy]) => dx === touchMoved[0][0] && dy === touchMoved[0][1] && dx > 20 && dy > 30), `all moved by touch: ${JSON.stringify(touchMoved)}`)
  await undo(touch)
  assert.deepEqual(moved(touchStart, await places(touch)), [[0, 0], [0, 0], [0, 0]])
  await finger(strokeHits(touch).nth(0))
  await groupBar(touch).getByText('4 gewählt', { exact: true }).waitFor()
  assert.equal(await touch.locator('.pages .ink-chosen').count(), 1, 'the tapped line is marked as chosen')
  await finger(strokeHits(touch).nth(0))
  await groupBar(touch).getByText('3 gewählt', { exact: true }).waitFor()
  await groupBar(touch).getByRole('button', { name: 'Fertig', exact: true }).click()
  assert.equal(await selectedCount(touch), 0)
  assert.equal(await groupBar(touch).count(), 0)
  await phone.close()

  console.log('Handy 320: die Gruppenleiste bleibt einzeilig')
  const small = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true })
  const narrow = await small.newPage()
  collectErrors(narrow, errors)
  await open(narrow)
  await drawRectangles(narrow, [[0.15, 0.3], [0.45, 0.4], [0.7, 0.5]])
  const narrowSession = await small.newCDPSession(narrow)
  const tapAt = async (locator, hold = 0) => {
    const at = await center(locator)
    await narrowSession.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    if (hold) await narrow.waitForTimeout(hold)
    await narrowSession.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await narrow.waitForTimeout(80)
  }
  await tapAt(shapes(narrow).nth(0), 800)
  await tapAt(shapes(narrow).nth(1))
  await tapAt(shapes(narrow).nth(2))
  await groupBar(narrow).getByText('3 gewählt', { exact: true }).waitFor()
  await oneRow(narrow, '320 with formatting and „Fertig“')
  await narrow.screenshot({ path: join(artifacts, 'multi-select-320.png') })
  await groupBar(narrow).getByRole('button', { name: 'Mehr für die Auswahl', exact: true }).tap()
  const narrowMore = groupBar(narrow).getByRole('group', { name: 'Mehr für die Auswahl', exact: true })
  await narrowMore.getByRole('button', { name: 'Auswahl duplizieren', exact: true }).waitFor()
  await chosenInSight(narrow, narrowMore, '320')
  await narrow.screenshot({ path: join(artifacts, 'multi-select-320-more.png') })
  await small.close()

  console.log('Randnotizen folgen der Ziehvorschau, der Notiz-Streifen leuchtet mit')
  const wide = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const desk = await wide.newPage()
  collectErrors(desk, errors)
  await open(desk)
  await chooseTool(desk, 'Kommentieren')
  const deskSheet = await desk.locator('.pages .page').first().boundingBox()
  await desk.mouse.click(deskSheet.x + deskSheet.width * 0.6, deskSheet.y + deskSheet.height * 0.3)
  await desk.getByRole('textbox', { name: 'Kommentartext' }).fill('Randnotiz zieht mit')
  await desk.getByRole('button', { name: 'Fertig', exact: true }).click()
  await desk.keyboard.press('Escape')
  await drawRectangles(desk, [[0.2, 0.5]])
  const note = desk.locator('.margin-note').first()
  await note.waitFor()
  const noteTop = async () => (await note.boundingBox()).y
  const restingTop = await noteTop()
  await shapes(desk).nth(0).click()
  await desk.locator('.pages .comment-pin').first().click({ modifiers: ['Shift'] })
  assert.equal(await groupFrame(desk).getAttribute('aria-label'), '2 Ergänzungen gewählt')
  const grip = await center(shapes(desk).nth(0))
  await desk.mouse.move(grip.x, grip.y)
  await desk.mouse.down()
  await desk.mouse.move(grip.x + 20, grip.y + 120, { steps: 8 })
  const draggingTop = await noteTop()
  assert.ok(draggingTop - restingTop > 90, `the note beside the page follows while dragging: ${restingTop} → ${draggingTop}`)
  assert.equal(await desk.locator('.margin-note[data-moving]').count(), 1)
  await desk.screenshot({ path: join(artifacts, 'multi-select-margin-drag.png') })
  await desk.mouse.up()
  assert.ok(Math.abs(await noteTop() - draggingTop) < 4, 'after the drop it stays where the preview showed it')
  assert.equal(await desk.locator('.margin-note[data-moving]').count(), 0)
  await undo(desk)
  assert.ok(Math.abs(await noteTop() - restingTop) < 1, 'one undo puts the note back')
  // At 1280 with the panel the notes stand in the strip under the page: the rows of the dragged pins light up with them.
  await desk.setViewportSize({ width: 1280, height: 900 })
  await openFoil(desk)
  const row = desk.locator('.note-strip-row').first()
  await row.waitFor()
  const again = await center(shapes(desk).nth(0))
  await desk.mouse.move(again.x, again.y)
  await desk.mouse.down()
  await desk.mouse.move(again.x + 10, again.y + 60, { steps: 6 })
  assert.equal(await row.getAttribute('data-moving'), 'true', 'the strip row of the dragged pin lights up')
  await desk.mouse.up()
  assert.equal(await row.getAttribute('data-moving'), null)
  await undo(desk)
  await wide.close()

  assert.deepEqual(errors, [])
  console.log('multi-select smoke passed')
} finally {
  await browser.close()
}
})
