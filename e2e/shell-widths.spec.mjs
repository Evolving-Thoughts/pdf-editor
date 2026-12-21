// The shell across widths (offene Punkte, Dezember 2026):
// - Focus on a phone tab or the phone's „Exportieren“ stays on that control when the window grows past 640 px, and back: the
//   control is drawn in another place (`.tab-dock`/`.view-dock` against the head), so the focus goes to its counterpart there.
// - The hints about setting with Enter (`aria-description`) are left out on a touch phone, which has no Enter; with a mouse or
//   on wider screens they stay.
// - At 320 px a tap right on the save line's 12 px check opens the file menu, as a tap anywhere else on the save line.
// - Measured with getBoundingClientRect: 320 („nur auf diesem Gerät“ has room, ⓘ's pressed look keeps off it), 1280 and 1439
//   (two rows, the file button far wider than the 199 px of one row), 1440 (one row), 390 (the redaction bar's height, the paragraph zoom keeps the frame's left edge).
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { openInline } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const NAME = 'Mietvertrag Wohnung Garten 2026.pdf'
async function pdf() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < 2; i++) doc.addPage([595, 842]).drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links.', { x: 70, y: 760, size: 11, font })
  return Buffer.from(await doc.save())
}

async function open(browser, baseURL, errors, viewport, touch = false) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles({ name: NAME, mimeType: 'application/pdf', buffer: await pdf() })
  await pageReady(page)
  return { context, page }
}

const activeIs = (page, selector) => page.evaluate(s => document.activeElement?.matches(s) ?? false, selector)
async function expectFocus(page, selector, message) {
  for (let tries = 0; tries < 40 && !(await activeIs(page, selector)); tries++) await page.waitForTimeout(25)
  assert.ok(await activeIs(page, selector), `${message} (focus on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))})`)
}

test('focus follows a control across 640 px', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const { context, page } = await open(browser, baseURL, errors, { width: 390, height: 800 })
  const moves = [
    // [selector at 390, selector above 640, what]
    ['.tab-dock [data-command="comment"]', 'header [data-command="comment"]', 'the tab „Notiz“'],
    ['.app-footer .export-button', 'header .export-button', '„Exportieren“'],
    ['.tab-dock .more-menu > button', 'header .more-menu > button', '„Mehr“'],
    ['.view-dock .bar-foil', '.foil-panel .foil-expand', 'the foil counter (wider: the closed panel)'],
    ['.view-dock button[aria-label="Vergrößern"]', 'header button[aria-label="Vergrößern"]', 'zoom in'],
    ['header .bar-search', 'header .bar-search', 'search, drawn anew in the head'],
  ]
  for (const [phone, wide, what] of moves) {
    await page.locator(phone).focus()
    await page.setViewportSize({ width: 1000, height: 800 })
    await expectFocus(page, wide, `${what} keeps the focus when the window grows past 640 px`)
    await page.setViewportSize({ width: 390, height: 800 })
    await expectFocus(page, phone, `${what} keeps the focus when the window narrows to a phone`)
  }
  // A focus elsewhere (the page body) is left alone: a resize never pulls it into the bar.
  await page.locator('.tab-dock [data-command="text"]').focus()
  await page.evaluate(() => document.activeElement.blur())
  await page.setViewportSize({ width: 1000, height: 800 })
  await page.waitForTimeout(100)
  assert.ok(await page.evaluate(() => document.activeElement === document.body), 'a focus on the body stays there')
  assert.deepEqual(errors, [])
  await context.close()
})

test('Enter hints only where there are keys', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const hints = page => page.evaluate(() => [...document.querySelectorAll('.bar-tasks [data-command]')]
    .filter(button => button.dataset.command !== 'sourceText').map(button => button.getAttribute('aria-description')))
  {
    const { context, page } = await open(browser, baseURL, errors, { width: 390, height: 800 }, true)
    const found = await hints(page)
    assert.ok(found.length >= 3 && found.every(hint => hint === null), `a touch phone hears no Enter hints (${JSON.stringify(found)})`)
    await page.getByRole('button', { name: 'Mehr', exact: true }).click()
    const more = await page.locator('[role="menu"] [data-item]').evaluateAll(items => items.map(item => item.getAttribute('aria-description')))
    assert.ok(more.length > 3 && more.every(hint => hint === null), `nor in „Mehr“ (${JSON.stringify(more)})`)
    await context.close()
  }
  for (const width of [390, 1280]) {
    const { context, page } = await open(browser, baseURL, errors, { width, height: 800 })
    const found = await hints(page)
    assert.ok(found.length >= 3 && found.every(hint => /Enter/.test(hint ?? '')), `with a mouse at ${width} the Enter hints stay (${JSON.stringify(found)})`)
    await context.close()
  }
  assert.deepEqual(errors, [])
})

test('a tap on the save line check opens the file menu', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const { context, page } = await open(browser, baseURL, errors, { width: 320, height: 640 }, true)
  // Below 384 px the icon stands for the word („Unverändert“, after a save the check for „Gespeichert“) and takes presses for its tooltip.
  await page.locator('header .draft-save-status .status-icon').waitFor()
  const check = await page.locator('header .draft-save-status .status-icon').boundingBox()
  assert.ok(check.width <= 12.5 && check.height <= 12.5, `the check is 12 px (${check.width}×${check.height})`)
  await page.touchscreen.tap(check.x + check.width / 2, check.y + check.height / 2)
  await page.locator('.bar-file[aria-expanded="true"]').waitFor({ timeout: 2000 })
  await page.waitForTimeout(300)
  assert.equal(await page.locator('.app-tip[data-shown]').count(), 0, 'a tap opens the menu, not the tooltip as well')
  assert.deepEqual(errors, [])
  await context.close()
})

const rect = (page, selector) => page.locator(selector).first().evaluate(el => el.getBoundingClientRect().toJSON())

test('320: the save line stands whole and ⓘ shows its press on the icon alone', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const { context, page } = await open(browser, baseURL, errors, { width: 320, height: 640 }, true)
  const where = await rect(page, 'header .save-brief-where'), line = await rect(page, 'header #draft-save-status')
  const end = await rect(page, 'header .bar-end'), summary = await rect(page, 'header .save-details summary')
  // Measured: 3.3 px to the end of the line, 5.3 px to the history buttons' box.
  assert.ok(where.left >= 0 && line.right - where.right >= 3 && end.left - where.right >= 5, `„nur auf diesem Gerät“ stands whole (${where.right} / ${line.right} / ${end.left})`)
  // ⓘ's 44 px target covers „Gerät“; the browser's tap highlight would paint over it.
  assert.ok(summary.right > where.right - 50 && summary.bottom > where.top, 'ⓘ reaches over the words (else this check says nothing)')
  assert.equal(await page.locator('header .save-details summary').evaluate(el => getComputedStyle(el).webkitTapHighlightColor), 'rgba(0, 0, 0, 0)', 'no tap highlight over the words')
  await page.mouse.move(summary.left + summary.width / 2, summary.top + 14)
  await page.mouse.down()
  const pressed = await page.locator('header .save-details-info').evaluate(el => ({ box: el.getBoundingClientRect().toJSON(), fill: getComputedStyle(el).backgroundColor }))
  await page.mouse.up()
  assert.notEqual(pressed.fill, 'rgba(0, 0, 0, 0)', 'the press shows on the icon')
  assert.ok(pressed.box.bottom <= where.top, `the pressed icon keeps off the words (${pressed.box.bottom} ≤ ${where.top})`)
  assert.deepEqual(errors, [])
  await context.close()
})

for (const width of [1280, 1439]) {
  test(`${width}: two rows, and the file button keeps its room once the last tool takes its place`, async ({ launchBrowser, baseURL }) => {
    // Up to 1439 the bar is two rows: the file name shares the first row only with the right group. In one row at 1280 it
    // kept only 199 px of „Mietvertrag Wohnung Garten 2026.pdf“.
    const browser = await launchBrowser(), errors = []
    const { context, page } = await open(browser, baseURL, errors, { width, height: 800 })
    const before = await rect(page, 'header .bar-file')
    await page.getByRole('button', { name: 'Mehr', exact: true }).click()
    await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Rechteck', exact: true }).click()
    await page.keyboard.press('Escape')
    await page.locator('header .bar-recent-slot:not([data-empty])').waitFor()
    const file = await rect(page, 'header .bar-file'), tasks = await rect(page, 'header .bar-tasks'), end = await rect(page, 'header .bar-end')
    const head = await rect(page, 'header.toolbar')
    assert.ok(head.height > 80, `two rows (${head.height})`)
    assert.ok(tasks.top >= file.bottom - 0.5 && tasks.top >= end.bottom - 0.5, `the tasks have the second row (${tasks.top} / ${file.bottom} / ${end.bottom})`)
    assert.ok(Math.abs(file.width - before.width) < 0.5 && file.width >= 280, `the file button keeps ${before.width} px, far more than 199 (${file.width})`)
    assert.ok(end.left - file.right >= 0, `nothing overlaps (${file.right} / ${end.left})`)
    assert.match(await page.locator('header .file-name-shown').textContent(), /Garten 2026\.pdf$/, 'the name keeps its last words')
    assert.deepEqual(errors, [])
    await context.close()
  })
}

test('1440: one row, and the file button keeps its room once the last tool takes its place', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const { context, page } = await open(browser, baseURL, errors, { width: 1440, height: 800 })
  const before = await rect(page, 'header .bar-file')
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Rechteck', exact: true }).click()
  await page.keyboard.press('Escape')
  await page.locator('header .bar-recent-slot:not([data-empty])').waitFor()
  const file = await rect(page, 'header .bar-file'), tasks = await rect(page, 'header .bar-tasks'), end = await rect(page, 'header .bar-end')
  const head = await rect(page, 'header.toolbar')
  assert.ok(head.height <= 56.5, `one row (${head.height})`)
  assert.ok(end.left - tasks.right >= 0, `nothing overlaps (${tasks.right} / ${end.left})`)
  assert.ok(Math.abs(file.width - before.width) < 0.5 && file.width >= 180, `the file button keeps ${before.width} px (${file.width})`)
  assert.deepEqual(errors, [])
  await context.close()
})

test('390: the redaction bar leaves the page its room, the paragraph zoom keeps the frame in view', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser(), errors = []
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const sheet = doc.addPage([595, 842])
  sheet.drawText('The monthly rent is due on the third working day\nof each month and is paid to the landlord account.', { x: 60, y: 700, size: 11, font, lineHeight: 16 })
  sheet.drawText('Following paragraph stays here and it is quite a long line of text that goes wide.', { x: 40, y: 600, size: 11, font })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles({ name: 'zoom.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  await page.getByRole('button', { name: 'Mehr', exact: true }).click()
  await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Schwärzen', exact: true }).click()
  await page.locator('.redaction-bar').waitFor()
  await page.waitForTimeout(300)
  // Measured: 102 px (the hint on two lines, then fill, delete, „Verwerfen“, „Anwenden …“ at 44 px); the page keeps 582 of 844.
  const bar = await rect(page, '.redaction-bar'), pages = await rect(page, '.pages')
  assert.ok(bar.height <= 104, `the redaction bar is at most two rows (${bar.height})`)
  assert.ok(pages.height >= 844 / 2 + 100, `the page keeps well over half the height (${pages.height})`)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Text ändern', exact: true }).click()
  await page.locator('.source-block-outline').first().waitFor()
  for (const which of ['The monthly rent', 'Following paragraph']) {
    await openInline(page, which)
    await page.locator('.source-page-stage:not(.source-page-loading):not([data-zoom-motion])').waitFor()
    await page.waitForTimeout(400)
    // Measured: 13.4 / 12.0 px from the left edge, 14.1 / 13.2 px from the right.
    const frame = await rect(page, '.source-inline:not(.source-inline-passive) .source-inline-frame'), view = await rect(page, '.source-scroller')
    assert.ok(frame.left - view.left >= 8 && view.right - frame.right >= 8, `the zoomed paragraph „${which}“ keeps its frame in view (${frame.left} … ${frame.right} in ${view.left} … ${view.right})`)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(400)
  }
  assert.deepEqual(errors, [])
  await context.close()
})
