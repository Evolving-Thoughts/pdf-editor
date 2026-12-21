// Mehrfachauswahl and group gestures on a phone in WebKit, the engine of Safari on the iPhone (offener Punkt aus T27.7/T28),
// at 390 × 844 with touch. Playwright drives WebKit's touch only as taps: real taps choose, Umschalt+Tipp builds a group, the
// docked group bar and its „Mehr“ list answer taps, and the group moves as one by pointer (mouse) – WebKit's capture and drag
// path. A long press („Auswählen“) and a finger dragging the group cannot be driven in Playwright's WebKit; they stay on the
// list for a real iPhone (docs/offene-punkte.md). In Chromium the spec runs as well.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const groupBar = page => page.getByRole('toolbar', { name: 'Aktionen für die Auswahl', exact: true })
const shapes = page => page.locator('.pages .page').first().locator('.shape-overlay')
const places = page => shapes(page).evaluateAll(nodes => nodes.map(node => [parseFloat(node.style.left), parseFloat(node.style.top)]))
const moved = (before, after) => after.map(([x, y], index) => [Math.round(x - before[index][0]), Math.round(y - before[index][1])])

test('group on the phone', async ({ launchBrowser, baseURL, artifactDir, browserName }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles(fixture)
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await chooseTool(page, 'Rechteck', 'tap')
  for (const [fx, fy] of [[0.15, 0.3], [0.45, 0.4], [0.7, 0.5]]) {
    const x = sheet.x + fx * sheet.width, y = sheet.y + fy * sheet.height
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + 40, y + 20, { steps: 5 })
    await page.mouse.up()
  }
  await returnToSelection(page)
  // Nothing chosen: the first tap docks the shape's bar over the page.
  await page.keyboard.press('Escape')
  assert.equal(await page.locator('.pages .shape-overlay.selected').count(), 0)
  assert.equal(await shapes(page).count(), 3)
  const start = await places(page)

  console.log('Tippen wählt, Umschalt+Tippen baut die Gruppe')
  // A finger rests a moment: in Chromium a tap of 150 ms (CDP), so the bar docking on the press is there before the lift.
  if (browserName === 'chromium') {
    const session = await context.newCDPSession(page)
    const box = await shapes(page).nth(0).boundingBox(), at = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await page.waitForTimeout(150)
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  } else await shapes(page).nth(0).tap()
  assert.equal(await page.locator('.pages .shape-overlay.selected').count(), 1, 'a tap chooses the rectangle')
  // Choosing docks the shape's bar over the page, which keeps its place on screen by scrolling: the finger went nowhere.
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]], 'a tap moves nothing')
  await shapes(page).nth(1).tap({ modifiers: ['Shift'] })
  await shapes(page).nth(2).tap({ modifiers: ['Shift'] })
  await groupBar(page).getByText('3 gewählt', { exact: true }).waitFor()
  assert.equal(await page.locator('.pages [data-grouped]').count(), 3)
  // The bar slides in when it docks: measured mid-way it sits a pixel or two low (seen under load in qa:ci).
  await groupBar(page).evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished)))
  const bar = await groupBar(page).boundingBox(), tabs = await page.locator('.bar-tasks').boundingBox()
  assert.ok(bar.height <= 48.5 && bar.y + bar.height <= tabs.y + 1, `the group bar is one row over the tabs (${JSON.stringify(bar)})`)
  await shapes(page).nth(2).tap({ modifiers: ['Shift'] })
  await groupBar(page).getByText('2 gewählt', { exact: true }).waitFor()
  await shapes(page).nth(2).tap({ modifiers: ['Shift'] })
  await groupBar(page).getByText('3 gewählt', { exact: true }).waitFor()
  await page.screenshot({ path: join(artifactDir, 'group-phone.png') })

  console.log('Die Gruppe zieht als eine, Rückgängig in einem Schritt')
  const from = await shapes(page).nth(1).boundingBox()
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 30, from.y + from.height / 2 + 40, { steps: 6 })
  await page.mouse.up()
  const dragged = moved(start, await places(page))
  assert.ok(dragged.every(([dx, dy]) => dx === dragged[0][0] && dy === dragged[0][1] && dx > 20 && dy > 30), `all moved alike: ${JSON.stringify(dragged)}`)
  assert.equal(await page.locator('.pages [data-grouped]').count(), 3, 'the group stays chosen')
  await page.keyboard.press('Control+z')
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])

  console.log('„Mehr für die Auswahl“: Ausrichten per Tipp, Löschen und Rückgängig')
  await groupBar(page).getByRole('button', { name: 'Mehr für die Auswahl', exact: true }).tap()
  const more = groupBar(page).getByRole('group', { name: 'Mehr für die Auswahl', exact: true })
  await more.getByRole('button', { name: 'Links ausrichten', exact: true }).tap()
  const lefts = (await places(page)).map(([x]) => Math.round(x))
  assert.ok(lefts.every(x => x === lefts[0]), `aligned left: ${lefts}`)
  await page.keyboard.press('Control+z')
  assert.deepEqual(moved(start, await places(page)), [[0, 0], [0, 0], [0, 0]])
  // Safari focuses no button on a tap, so Esc would go to the page: „Mehr“ closes its list.
  await groupBar(page).getByRole('button', { name: 'Mehr für die Auswahl', exact: true }).tap()
  assert.equal(await more.count(), 0)
  assert.equal(await page.locator('.pages [data-grouped]').count(), 3, 'the group stays chosen')
  await groupBar(page).getByRole('button', { name: 'Auswahl löschen', exact: true }).tap()
  assert.equal(await shapes(page).count(), 0, 'the bar deletes the group')
  await page.keyboard.press('Control+z')
  assert.equal(await shapes(page).count(), 3)
  assert.deepEqual(errors, [])
})

// Found while checking the above: choosing docks a bar over the page, which keeps its place on screen by scrolling. A drag read
// that scroll as the finger's way, so a plain tap moved the rectangle by the bar's height when it was let go.
test('a tap that docks a bar moves nothing', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles(fixture)
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
  const sheet = await page.locator('.pages .page').first().boundingBox()
  await chooseTool(page, 'Rechteck', 'tap')
  const x = sheet.x + 0.15 * sheet.width, y = sheet.y + 0.3 * sheet.height
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + 40, y + 20, { steps: 5 })
  await page.mouse.up()
  await returnToSelection(page)
  const start = await places(page)
  const scrolled = () => page.evaluate(() => document.querySelector('.pages').scrollTop)
  const before = await scrolled()
  await shapes(page).first().tap()
  assert.equal(await page.locator('.pages .shape-overlay.selected').count(), 1, 'the tap chooses the rectangle')
  console.log(`scrolled by ${await scrolled() - before} px while choosing`)
  assert.deepEqual(moved(start, await places(page)), [[0, 0]], 'the tap moved nothing')
  assert.deepEqual(errors, [])
})
