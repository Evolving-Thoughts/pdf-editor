// T23.6: bars dock at the top instead of over the page start, the page refits with its room, long file names are
// shortened in the middle, and the phone gets a file sheet, a two-row redaction bar, a tall signature field and a resting ghost.
// T25.2: docked bars are one row (grip in it), the shape bar stands beside the page like the drawing bar, and choosing
// Stift, Rechteck or Schwärzen never moves the text being read: the scroll takes the bar's height along.
// T26.9: neither does „Text ändern“: its page opens where the document showed it, its head may grow, and ending it gives
// the document back exactly as it was.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chooseTool, collectErrors, finishSourceButton, openFoil, pageReady, pdfInput, returnToSelection, shapePicker, SIGN_BUTTON, tabBar, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('bars-layout', async ({ launchBrowser, baseURL }) => {
const baseUrl = baseURL ?? 'http://localhost:5199'
const pdf = readFileSync(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const LONG = 'Mietvertrag Wohnung Gartenstraße 12 – Nachtrag 2026 endgültig.pdf'
const browser = await launchBrowser()
const errors = []
const zoomValue = async page => parseInt(await page.locator('.zoom-label').first().textContent(), 10)
const box = locator => locator.evaluate(el => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height } })
async function open(page, name = 'zweiseitig.pdf') {
  page.setDefaultTimeout(10000)
  collectErrors(page, errors)
  await page.goto(baseUrl)
  await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)
  await page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
}
/** Waits until the zoom label settles on a value that satisfies `test` (refitting waits for the room to settle). */
async function zoomBecomes(page, test, message) {
  for (let tries = 0; tries < 40; tries++) {
    if (test(await zoomValue(page))) return
    await page.waitForTimeout(50)
  }
  assert.fail(`${message} (zoom ${await zoomValue(page)} %)`)
}
/** Highest docked bar: one row with the grip in it (≈ 58 px; T24.3 106 px, the phone's drawing bar 158 px). */
const DOCKED_MAX = 64
/** How far the text being read may move when a bar comes or goes. */
const STEADY = 3
const blur = page => page.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
/**
 * T25.2: a point of the page some way down the visible part – the text under where a docked bar goes – keeps its place on
 * screen when Stift, Rechteck or Schwärzen is chosen and left again. Returns the bars' heights and whether they stood beside the page.
 */
async function readingPointSteady(page, where, touch = false) {
  const action = touch ? 'tap' : 'click'
  await page.locator('.pages').evaluate(el => { el.scrollTop = 160 })
  await page.waitForTimeout(150)
  const sheet = page.locator('.pages .page').first()
  const at = async () => (await box(sheet)).top
  const result = {}
  for (const [tool, selector] of [['Stift', '.drawing-toolbar:not(.shape-toolbar)'], ['Rechteck', '.shape-toolbar']]) {
    const before = await at()
    await chooseTool(page, tool, action)
    const bar = page.locator(selector)
    await bar.waitFor()
    await page.waitForTimeout(300)
    const [chosen, barBox, sheetBox] = [await at(), await box(bar), await box(sheet)]
    assert.ok(Math.abs(chosen - before) <= STEADY, `${where}: choosing ${tool} keeps the reading point (${before} → ${chosen})`)
    const docked = await bar.getAttribute('data-dock') === 'top'
    if (docked) assert.ok(barBox.height <= DOCKED_MAX, `${where}: the docked ${tool} bar is one row (${barBox.height} px)`)
    result[tool] = { docked, height: barBox.height, beside: !docked && (barBox.right <= sheetBox.left || barBox.left >= sheetBox.right) }
    await returnToSelection(page)
    await bar.waitFor({ state: 'hidden' }).catch(() => {})
    await page.waitForTimeout(300)
    assert.ok(Math.abs(await at() - before) <= STEADY, `${where}: leaving ${tool} keeps it too (${before} → ${await at()})`)
  }
  // Schwärzen: the bar above the page comes without moving the page, and keeps its height after the first area.
  const before = await at()
  await blur(page)
  await page.keyboard.press('s')
  const redaction = page.locator('.redaction-bar')
  await redaction.waitFor()
  await page.waitForTimeout(300)
  const [entered, empty] = [await at(), await box(redaction)]
  assert.ok(Math.abs(entered - before) <= STEADY, `${where}: entering Schwärzen keeps the reading point (${before} → ${entered})`)
  await page.keyboard.press('Enter')
  await page.locator('.redaction-overlay').first().waitFor()
  await page.waitForTimeout(300)
  const [marked, withArea] = [await at(), await box(redaction)]
  assert.ok(Math.abs(withArea.height - empty.height) <= 1, `${where}: the redaction bar keeps its height (${empty.height} → ${withArea.height} px)`)
  assert.ok(Math.abs(marked - before) <= STEADY, `${where}: the first area does not move the page (${before} → ${marked})`)
  result.redaction = { height: withArea.height, pagesTop: (await box(page.locator('.pages'))).top }
  await page.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true })[action]()
  await redaction.waitFor({ state: 'detached' })
  await page.waitForTimeout(300)
  assert.ok(Math.abs(await at() - before) <= STEADY, `${where}: leaving Schwärzen keeps it too`)
  return result
}
/** T26.9: how far the page may move when „Text ändern“ opens, its head grows, or it ends (before: +89/+92/+36 and −12 px). */
const SOURCE_STEADY = 1
/**
 * T26.9: the page keeps its place on screen when „Text ändern“ opens (scrolled to the start and some way down), when its head
 * grows by „Mehr dazu“, and when it ends. Returns the moves in px.
 */
/** T26.13b: the caption „Zuletzt“ under the icon of the last tool lies whole on its button, pressed or not, and pressing moves nothing. */
async function recentCaptionFits(page, where) {
  const read = () => page.evaluate(() => {
    const slot = document.querySelector('header .bar-recent-slot'), word = slot.querySelector('.bar-recent-word')
    const button = slot.querySelector(':scope > .bar-recent, :scope > * > .bar-task').getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents(word)
    const text = range.getBoundingClientRect()
    return { scroll: word.scrollWidth, client: word.clientWidth, inside: text.left >= button.left + 1 && text.right <= button.right - 1,
      text: [Math.round(text.left * 10) / 10, Math.round(text.right * 10) / 10], button: [button.left, button.right], tasks: document.querySelector('header .bar-tasks').getBoundingClientRect().right }
  })
  await chooseTool(page, 'Rechteck')
  await page.waitForTimeout(150)
  const pressed = await read()
  await returnToSelection(page)
  await page.waitForTimeout(150)
  const idle = await read()
  for (const [state, caption] of [['pressed', pressed], ['not pressed', idle]]) {
    assert.ok(caption.scroll <= caption.client && caption.inside, `${where}: „Zuletzt“ fits its button, ${state} (${JSON.stringify(caption)})`)
  }
  assert.ok(Math.abs(pressed.button[0] - idle.button[0]) <= 0.5 && Math.abs(pressed.button[1] - idle.button[1]) <= 0.5 && Math.abs(pressed.tasks - idle.tasks) <= 0.5,
    `${where}: pressing the last tool moves nothing (${JSON.stringify({ pressed, idle })})`)
  return { pressed: pressed.text, idle: idle.text }
}

async function sourceSteady(page, where, touch = false) {
  const action = touch ? 'tap' : 'click'
  const docTop = () => page.locator('.pages .page canvas').first().evaluate(el => el.getBoundingClientRect().top)
  const sourceTop = () => page.locator('.source-page-stage canvas').evaluate(el => el.getBoundingClientRect().top)
  const docLeft = () => page.locator('.pages .page canvas').first().evaluate(el => el.getBoundingClientRect().left)
  const sourceLeft = () => page.locator('.source-page-stage canvas').evaluate(el => el.getBoundingClientRect().left)
  const moves = {}
  for (const scroll of [0, 160]) {
    await returnToSelection(page)
    await page.locator('.pages').evaluate((el, top) => { el.scrollTop = top }, scroll)
    await page.waitForTimeout(150)
    const before = await docTop(), beforeLeft = await docLeft()
    await chooseTool(page, 'Text ändern', action)
    await page.locator('.source-run-hit').first().waitFor()
    await page.waitForTimeout(300)
    const opened = await sourceTop()
    assert.ok(Math.abs(opened - before) <= SOURCE_STEADY, `${where}, scrolled ${scroll}: „Text ändern“ opens with the page where it was (${before} → ${opened})`)
    const openedLeft = await sourceLeft()
    assert.ok(Math.abs(openedLeft - beforeLeft) <= 1, `${where}, scrolled ${scroll}: „Text ändern“ does not shift the page sideways (${beforeLeft} → ${openedLeft}, T26.13)`)
    const more = page.locator('.source-more-toggle')
    const head = async () => (await box(page.locator('.source-head'))).height
    const low = await head()
    await more[action]()
    await page.locator('#source-more').waitFor()
    await page.waitForTimeout(150)
    const grown = await sourceTop(), high = await head()
    assert.ok(high > low + 20 && Math.abs(grown - before) <= SOURCE_STEADY, `${where}, scrolled ${scroll}: the grown head (${low} → ${high} px) does not move the page (${before} → ${grown})`)
    await more[action]()
    await page.locator('#source-more').waitFor({ state: 'detached' })
    await page.waitForTimeout(150)
    await finishSourceButton(page)[action]()
    await page.locator('.source-correction').waitFor({ state: 'detached' })
    await pageReady(page)
    await page.waitForTimeout(300)
    const after = await docTop()
    assert.ok(Math.abs(after - before) <= SOURCE_STEADY, `${where}, scrolled ${scroll}: ending „Text ändern“ gives the page back where it was (${before} → ${after})`)
    moves[scroll] = { open: Math.round(opened - before), head: Math.round(grown - before), end: Math.round(after - before) }
  }
  return moves
}
/**
 * T24.3: choosing a shape tool docks the bar right away, one row high and without overflow; drawing the shape then
 * moves neither the page nor the shape just drawn. With room left of the page (`beside`) the bar stands there instead.
 */
async function shapeBarSteady(page, where, touch = false, beside = false) {
  await chooseTool(page, 'Rechteck', touch ? 'tap' : 'click')
  const bar = page.locator('.shape-toolbar')
  await bar.waitFor()
  assert.equal(await bar.getAttribute('data-subject'), 'next', `${where}: the bar is there before the first shape`)
  await page.waitForTimeout(300)
  const chosen = await box(bar)
  if (beside) {
    assert.notEqual(await bar.getAttribute('data-dock'), 'top', `${where}: the shape bar stands beside the page`)
    assert.ok(chosen.right <= (await box(page.locator('.pages .page').first())).left, `${where}: left of the page (${JSON.stringify(chosen)})`)
  } else {
    assert.equal(await bar.getAttribute('data-dock'), 'top', `${where}: the shape bar docks when the tool is chosen`)
    assert.ok(chosen.height <= DOCKED_MAX, `${where}: the docked shape bar is one row high (${chosen.height} px)`)
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth
    && [...document.querySelectorAll('.shape-toolbar, .shape-options')].every(el => el.scrollWidth <= el.clientWidth + 1)), true, `${where}: no overflow`)
  const sheet = page.locator('.pages .page').first()
  const before = await box(sheet)
  const start = { x: before.left + 80, y: before.top + 60 }, end = { x: before.left + 200, y: before.top + 130 }
  if (touch) {
    const client = await page.context().newCDPSession(page)
    await client.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [start] })
    await client.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [end] })
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await client.detach()
  } else {
    await page.mouse.move(start.x, start.y)
    await page.mouse.down()
    await page.mouse.move(end.x, end.y, { steps: 6 })
    await page.mouse.up()
  }
  const selected = page.locator('.shape-overlay.selected')
  await selected.waitFor({ state: 'attached' })
  await page.waitForTimeout(300)
  const [after, shape, drawn] = [await box(sheet), await box(selected), await box(bar)]
  assert.equal(await bar.getAttribute('data-subject'), 'shape')
  assert.ok(Math.abs(after.top - before.top) <= 1 && Math.abs(shape.top - start.y) <= 2,
    `${where}: the page stays put under the shape just drawn (${JSON.stringify({ before: before.top, after: after.top, shape: shape.top, start: start.y })})`)
  // Beside the page the bar is a column that grows by the shape's own options (as at 1440); docked it keeps its row.
  if (!beside) assert.ok(Math.abs(drawn.height - chosen.height) <= 1, `${where}: the bar keeps its height (${chosen.height} → ${drawn.height} px)`)
  return chosen.height
}

try {
  // T25.2, 1440 with the panel open: both bars stand beside the page as a column; the redaction bar is one row.
  const desk = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  await withSingleKeys(desk)
  await open(desk)
  if (!(await desk.locator('.foil-panel:not([data-collapsed])').count())) await openFoil(desk)
  await desk.waitForTimeout(500)
  const at1440 = await readingPointSteady(desk, '1440')
  assert.ok(at1440.Stift.beside && at1440.Rechteck.beside, `1440: Stift and Rechteck both beside the page (${JSON.stringify(at1440)})`)
  assert.ok(at1440.redaction.height <= 64, `1440: the redaction bar is one row (${at1440.redaction.height} px)`)
  const source1440 = await sourceSteady(desk, '1440')
  const caption1440 = await recentCaptionFits(desk, '1440')
  await desk.close()
  console.log(`PASS 1440: both bars beside the page, reading point steady for Stift, Rechteck, Schwärzen ${JSON.stringify(at1440)}, Text ändern ${JSON.stringify(source1440)}, „Zuletzt“ whole ${JSON.stringify(caption1440)}`)

  // 1280 without the panel: the column beside the page, steady as well.
  const narrowDesk = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await withSingleKeys(narrowDesk)
  await open(narrowDesk)
  const at1280 = await readingPointSteady(narrowDesk, '1280')
  assert.ok(at1280.Stift.beside && at1280.Rechteck.beside, `1280: both bars beside the page (${JSON.stringify(at1280)})`)
  const source1280 = await sourceSteady(narrowDesk, '1280')
  await narrowDesk.close()
  console.log(`PASS 1280: reading point steady ${JSON.stringify(at1280)}, Text ändern ${JSON.stringify(source1280)}`)

  // 1280 with the panel open: no room beside the page for the drawing bar, so it docks above the page.
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await withSingleKeys(page)
  await open(page, LONG)
  // The long name is shortened in the middle; the full name stays the accessible name and the title.
  const file = page.locator('header .bar-file')
  assert.equal(await file.getAttribute('data-tip'), LONG)
  assert.match(await file.evaluate(el => el.textContent), new RegExp(`${LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · 2 Seiten$`))
  // T26.11: a readable start and the last word, or the last words (the start given up); „.pdf“ only when there is room,
  // never „…“ right before „.pdf“. T25.6: the start is cut by measure, so „…“ ends right where the next part begins.
  const fileShown = () => page.locator('header .file-name').evaluate(el => {
    const head = el.querySelector('.file-name-head'), range = document.createRange()
    range.selectNodeContents(head)
    const text = range.getBoundingClientRect(), next = head.nextElementSibling?.getBoundingClientRect()
    return {
      fit: el.dataset.fit, head: head.textContent, gap: next ? Math.round((next.left - text.right) * 10) / 10 : 0, width: el.closest('.bar-file').getBoundingClientRect().width,
      word: el.querySelector('.file-name-word')?.textContent ?? null, ext: el.querySelector('.file-name-ext')?.textContent ?? null,
      shown: el.querySelector('.file-name-shown').textContent,
    }
  })
  const shown = await fileShown()
  assert.ok(!/…\.pdf$/.test(shown.shown) && Math.abs(shown.gap) <= 1, `1280: never „….pdf“, no gap after „…“ (${JSON.stringify(shown)})`)
  assert.ok(shown.fit === 'word' ? shown.head.replace(/…\s?$/, '').trim().length >= 10 && shown.word === 'endgültig' && shown.ext === '.pdf'
    : (shown.fit === 'end' || shown.fit === 'bare') && shown.head === '…' && / endgültig$|^endgültig$/.test(shown.word) && LONG.includes(shown.word),
  `1280: a readable start with the last word, or the last words whole (${JSON.stringify(shown)})`)

  // T25.6: „Mehr“ shows its word; the keys are named in the tooltips. Up to 1439 the bar is two rows: the place of the last
  // tool keeps its 44 px in the second row, and filling it moves neither the tasks nor the file name.
  const shellBox = () => page.evaluate(() => {
    const r = s => document.querySelector(s).getBoundingClientRect()
    return { tasks: r('header .bar-tasks').left, more: r('header .more-menu').left, file: r('header .bar-file').width, slot: r('header .bar-recent-slot').width,
      end: r('header .bar-end').right, height: r('header.toolbar').height }
  })
  const moreWord = page.locator('header .more-menu .bar-label')
  assert.ok(await moreWord.evaluate(el => el.textContent === 'Mehr' && el.getBoundingClientRect().width > 20 && getComputedStyle(el).clipPath === 'none'), '1280: „Mehr“ shows its word')
  assert.match(await page.locator('header .more-menu > button').getAttribute('data-tip'), /^Weitere Werkzeuge: Formen, Stift, Schwärzen, Tabelle/)
  assert.equal(await page.locator('header [data-command="text"]').getAttribute('data-tip-key'), 'T', 'the tooltip shows the key below 1600 px (T26.12)')
  const empty = await shellBox()
  assert.equal(empty.slot, 44, `1280: the empty place of the last tool keeps its room in the second row (${JSON.stringify(empty)})`)
  await chooseTool(page, 'Rechteck')
  await page.waitForTimeout(150)
  const filled = await shellBox()
  assert.ok(filled.slot >= 44 && Math.abs(filled.tasks - empty.tasks) <= 0.5 && Math.abs(filled.more - empty.more) <= 0.5 && Math.abs(filled.file - empty.file) <= 1.5
    && filled.end <= 1280 && Math.abs(filled.height - empty.height) <= 0.5 && filled.height > 80, `1280: the first fill moves nothing and the bar stays two rows (${JSON.stringify({ empty, filled })})`)
  assert.deepEqual(await fileShown(), shown, '1280: the file name keeps its cut when the place fills')
  await returnToSelection(page)

  await openFoil(page)
  await page.waitForTimeout(500)
  const at1280p = await readingPointSteady(page, '1280 with the panel')
  // T26.7: the open panel no longer moves the page, so both bars find room left of it and dock nowhere.
  assert.ok(at1280p.Stift.beside && at1280p.Rechteck.beside, `1280 with the panel: both bars beside the page (${JSON.stringify(at1280p)})`)
  // T26.13b: „Text ändern“ keeps the page where the moved document has it; its lock labels go to the room left of the page.
  const source1280p = await sourceSteady(page, '1280 with the panel')
  console.log(`PASS 1280 with the panel: reading point steady ${JSON.stringify(at1280p)}, Text ändern ${JSON.stringify(source1280p)}`)
  console.log('PASS 1280: long file name shortened in the middle; the bars stand beside the page with the panel open')

  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  const wideShapeBar = await shapeBarSteady(page, '1280 with the panel', false, true)
  // A picker's popover: arrows walk the swatches, Enter picks and gives the focus back, Esc closes; one undo step reverts.
  const shapeId = await page.locator('.shape-overlay.selected').getAttribute('data-shape-id')
  const fillOf = () => page.locator(`[data-shape-id="${shapeId}"] .shape-vector path`).first().getAttribute('fill')
  const fill = shapePicker(page, 'Füllung')
  assert.equal(await fillOf(), 'none')
  await fill.focus()
  await page.keyboard.press('ArrowDown')
  const fillMenu = page.getByRole('menu', { name: 'Füllung', exact: true })
  await fillMenu.waitFor()
  const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  assert.equal(await focusedName(), 'Füllung: Keine Füllung', 'the popover starts at the chosen swatch')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  assert.equal(await fillOf(), '#ffffff', 'the picked fill applies to the shape')
  assert.equal(await fillMenu.count(), 0)
  assert.equal(await focusedName(), 'Füllung (Weiß)', 'the focus is back on the picker, which names the fill')
  await page.keyboard.press('Enter')
  await fillMenu.waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await fillMenu.count(), 0, 'Esc closes the popover')
  assert.equal(await focusedName(), 'Füllung (Weiß)', 'and gives the focus back')
  assert.equal(await page.locator('.shape-overlay.selected').count(), 1, 'Esc in the popover keeps the shape selected')
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
  assert.equal(await fillOf(), 'none', 'one undo step takes the fill back')
  await returnToSelection(page)
  console.log(`PASS 1280: shape bar beside the page on choosing the tool (${wideShapeBar} px), page steady while drawing, fill popover by keyboard and undo`)

  // Resize: a fitted page is fitted again, a zoom set by hand stays.
  await page.locator('.foil-panel .foil-collapse').click()
  // The panel glides closed; fit once the room has settled.
  await page.waitForTimeout(500)
  await page.getByRole('button', { name: 'An Breite anpassen', exact: true }).click()
  await page.waitForTimeout(300)
  const wide = await zoomValue(page)
  await page.setViewportSize({ width: 1100, height: 900 })
  await zoomBecomes(page, value => value < wide - 10, 'a page fitted to the width is fitted again when the window narrows')
  await page.setViewportSize({ width: 1280, height: 900 })
  await zoomBecomes(page, value => Math.abs(value - wide) <= 1, 'and again when it widens')
  await page.getByRole('button', { name: 'Vergrößern', exact: true }).click()
  const manual = await zoomValue(page)
  await page.setViewportSize({ width: 1100, height: 900 })
  await page.waitForTimeout(500)
  assert.equal(await zoomValue(page), manual, 'a zoom set by hand stays when the window changes')
  await page.close()
  console.log('PASS resize: fitted page refits, hand-set zoom stays')

  // 768 with the panel open: the rail gives its room, the page stays large.
  const tablet = await browser.newPage({ viewport: { width: 768, height: 1000 } })
  await withSingleKeys(tablet)
  await open(tablet)
  const before = await zoomValue(tablet)
  await openFoil(tablet)
  await zoomBecomes(tablet, value => value >= 70, 'the page stays large at 768 px with the panel open')
  assert.equal(await tablet.locator('.page-rail').isVisible(), false, 'the rail gives its room to the open panel')
  const at768 = await readingPointSteady(tablet, '768 with the panel')
  assert.ok(at768.Stift.docked && at768.Rechteck.docked, `768: both bars docked (${JSON.stringify(at768)})`)
  // Before T25.2 the bars over the page took 239 px in Schwärzen (two-row bar under the two-row top bar).
  assert.ok(at768.redaction.pagesTop <= 190, `768: the page starts high in Schwärzen (${at768.redaction.pagesTop} px)`)
  const source768 = await sourceSteady(tablet, '768 with the panel')
  console.log(`PASS 768 with the panel: reading point steady, docked bars one row ${JSON.stringify(at768)}, Text ändern ${JSON.stringify(source768)}`)
  // The page keeps its place when the bar docks (T25.2); scrolled to the start it begins below the bar, never under it.
  await chooseTool(tablet, 'Stift')
  await tablet.waitForFunction(() => document.querySelector('.drawing-toolbar:not(.shape-toolbar)')?.dataset.dock === 'top')
  await tablet.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await tablet.waitForTimeout(100)
  const [tabletBar, tabletSheet] = [await box(tablet.getByRole('group', { name: 'Zeichenoptionen' })), await box(tablet.locator('.pages .page').first())]
  assert.ok(tabletBar.bottom <= tabletSheet.top, `768: the docked drawing bar ends above the page start (${JSON.stringify({ tabletBar, tabletSheet })})`)
  await tablet.keyboard.press('Escape')
  await tablet.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  const tabletShapeBar = await shapeBarSteady(tablet, '768 with the panel')
  await returnToSelection(tablet)
  console.log(`PASS 768: shape bar ${tabletShapeBar} px with the panel open, page steady while drawing`)
  await tablet.locator('.foil-panel .foil-collapse').click()
  await zoomBecomes(tablet, value => value === before, 'closing the panel gives the zoom back')
  assert.equal(await tablet.locator('.page-rail').isVisible(), true, 'and the rail comes back')
  await tablet.close()
  console.log(`PASS 768: page ${before} % → ≥ 70 % with the panel open, rail back after closing`)

  // Phone 390 with touch.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await withSingleKeys(phone)
  const small = await phone.newPage()
  await open(small)
  const tabsTop = (await box(tabBar(small))).top

  // The file menu is a sheet above the tab bar; Esc gives the focus back to the file button.
  await small.locator('header .bar-file').tap()
  const menu = small.getByRole('menu', { name: 'Datei' })
  await menu.waitFor()
  const menuBox = await box(menu)
  assert.ok(Math.abs(menuBox.bottom - tabsTop) <= 2 && menuBox.left <= 1 && menuBox.right >= 389, `the file menu is a sheet above the tabs (${JSON.stringify(menuBox)})`)
  assert.equal(await small.locator('.sheet-scrim').isVisible(), true, 'with a scrim')
  await small.keyboard.press('Escape')
  assert.equal(await small.locator('header .bar-file').evaluate(el => el === document.activeElement), true, 'Esc returns the focus to the file button')

  const at390 = await readingPointSteady(small, '390', true)
  assert.ok(at390.Stift.docked && at390.Rechteck.docked && at390.redaction.height <= 110, `390: docked bars one row, redaction two rows (${JSON.stringify(at390)})`)
  const source390 = await sourceSteady(small, '390', true)
  console.log(`PASS 390: reading point steady ${JSON.stringify(at390)}, Text ändern ${JSON.stringify(source390)}`)
  await small.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  const phoneShapeBar = await shapeBarSteady(small, '390', true)
  await small.locator('.shape-toolbar').getByRole('button', { name: 'Element löschen' }).tap()
  console.log(`PASS 390: shape bar ${phoneShapeBar} px, page steady while drawing`)
  // The shape bar docks at the top like the drawing bar; the page starts below it.
  await chooseTool(small, 'Rechteck', 'tap')
  await small.evaluate(() => (document.activeElement instanceof HTMLElement) && document.activeElement.blur())
  await small.keyboard.press('Enter')
  const shapes = small.getByRole('group', { name: 'Formoptionen' })
  await shapes.waitFor()
  await small.waitForTimeout(300)
  assert.equal(await shapes.getAttribute('data-dock'), 'top', 'the shape bar docks at the top on phones')
  const [shapeBar, firstPage] = [await box(shapes), await box(small.locator('.pages .page').first())]
  assert.ok(shapeBar.top < 140 && shapeBar.bottom < tabsTop, `the shape bar sits at the top (${JSON.stringify(shapeBar)})`)
  assert.ok(firstPage.top >= shapeBar.bottom - 1 || (await small.locator('.pages').evaluate(el => el.scrollTop)) > 0, 'the page starts below the bar')
  await small.locator('.drawing-toolbar.shape-toolbar').getByRole('button', { name: 'Element löschen' }).tap()

  // Redaction: two rows, about half the old 230 px, and one heavy button.
  await small.keyboard.press('s')
  await small.keyboard.press('Enter')
  await small.locator('.redaction-overlay').first().waitFor()
  const redaction = await box(small.locator('.redaction-bar'))
  assert.ok(redaction.height <= 130, `the redaction bar is low on phones (${redaction.height} px)`)
  for (const name of ['Bereich entfernen', 'Vormerkungen verwerfen', 'Schwärzung anwenden …'])
    assert.equal(await small.getByRole('button', { name, exact: true }).count(), 1, `„${name}“ keeps its full name`)
  // Filled = a fill other than the bar it stands in (T26.10: „Exportieren“ stands in the footer row now, in the flow; its lock
  // fades the fill out, so the colour transitions settle first).
  await small.evaluate(() => Promise.all(document.getAnimations().filter(a => a instanceof CSSTransition).map(a => a.finished.catch(() => {}))))
  const fills = await small.evaluate(() => [...document.querySelectorAll('.redaction-bar button, .export-button')]
    .filter(el => el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).backgroundColor !== getComputedStyle(el.closest('.redaction-bar, .app-footer, header') ?? document.body).backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(el).backgroundColor))
    .map(el => el.getAttribute('aria-label') ?? el.textContent))
  assert.deepEqual(fills, ['Anwenden …Schwärzung anwenden …'], `one filled button while a redaction is pending (${JSON.stringify(fills)})`)
  await small.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).tap()

  // The signature field takes the sheet; once ready, the signature rests faint in the middle of the visible page.
  await tabBar(small).getByRole('button', SIGN_BUTTON).tap()
  const pad = small.getByRole('dialog', { name: 'Unterschrift', exact: true })
  await pad.waitFor()
  const surface = pad.getByRole('img', { name: /^Unterschriftsfläche/ })
  await small.waitForTimeout(200)
  const field = await box(surface)
  assert.ok(field.height >= 250, `the signature field uses the sheet (${field.height} px high)`)
  const client = await small.context().newCDPSession(small)
  const touch = (type, x, y) => client.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] })
  await touch('touchStart', field.left + 60, field.top + field.height * .6)
  for (let step = 1; step <= 10; step++) await touch('touchMove', field.left + 60 + step * 22, field.top + field.height * (.6 - (step % 2) * .15))
  await touch('touchEnd')
  await small.locator('.signature-dialog[data-state="drawn"]').waitFor() // Under load the stroke can finish after the touch events return.
  // A tap right after the stroke counts as a double tap (see signature-smoke); Enter sets without that timing.
  await pad.getByRole('button', { name: 'Setzen', exact: true }).focus()
  await small.keyboard.press('Enter')
  await pad.waitFor({ state: 'detached' })
  const ghost = small.locator('.signature-ghost')
  await ghost.waitFor()
  const [ghostBox, view] = [await box(ghost.locator('rect')), await box(small.locator('.pages'))]
  const middle = (ghostBox.top + ghostBox.bottom) / 2
  assert.ok(middle > view.top && middle < view.bottom, `the ghost rests in the visible page (${JSON.stringify({ ghostBox, view })})`)
  await small.locator('.pages .page').first().tap({ position: { x: 120, y: 120 } })
  await ghost.waitFor({ state: 'detached' })
  assert.equal(await small.locator('.shape-overlay').count(), 1, 'a tap sets the signature')
  await phone.close()
  console.log(`PASS phone: file sheet, shape bar on top, redaction bar ${Math.round(redaction.height)} px with one heavy button, signature field ${Math.round(field.height)} px, resting ghost`)

  assert.deepEqual(errors, [], 'no runtime errors')
} finally {
  await browser.close()
}
})
