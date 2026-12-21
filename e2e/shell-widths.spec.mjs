// The shell across widths (offene Punkte, Dezember 2026):
// - Focus on a phone tab or the phone's „Exportieren“ stays on that control when the window grows past 640 px, and back: the
//   control is drawn in another place (`.tab-dock`/`.view-dock` against the head), so the focus goes to its counterpart there.
// - The hints about setting with Enter (`aria-description`) are left out on a touch phone, which has no Enter; with a mouse or
//   on wider screens they stay.
// - At 320 px a tap right on the save line's 12 px check opens the file menu, as a tap anywhere else on the save line.
// - Measured with getBoundingClientRect: 320 („nur auf diesem Gerät“ has room, ⓘ's pressed look keeps off it), 1280 (the file
//   button shows no less of the name than at 768), 390 (the redaction bar's height, the paragraph zoom keeps the frame's left edge).
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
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
