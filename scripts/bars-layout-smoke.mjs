// T23.6: bars dock at the top instead of over the page start, the page refits with its room, long file names are
// shortened in the middle, and the phone gets a file sheet, a two-row redaction bar, a tall signature field and a resting ghost.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/bars-layout-smoke.mjs
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { chooseTool, collectErrors, launchBrowser, openFoil, pageReady, pdfInput, SIGN_BUTTON, tabBar } from './browser-helper.mjs'

const baseUrl = process.env.SMOKE_URL ?? 'http://localhost:5199'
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

try {
  // 1280 with the panel open: no room beside the page for the drawing bar, so it docks above the page.
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await open(page, LONG)
  // The long name keeps its end and „.pdf“; the full name stays the accessible name and the title.
  const file = page.locator('header .bar-file')
  assert.equal(await file.getAttribute('title'), LONG)
  assert.match(await file.evaluate(el => el.textContent), new RegExp(`${LONG.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} · 2 Seiten$`))
  const tail = page.locator('header .file-name-tail')
  assert.equal(await tail.textContent(), 'endgültig.pdf')
  const [tailBox, fileBox] = [await box(tail), await box(file)]
  assert.ok(tailBox.right <= fileBox.right && tailBox.width > 60, `„endgültig.pdf“ stays readable at 1280 px (${JSON.stringify({ tailBox, fileBox })})`)
  assert.ok(await page.locator('header .file-name-head').evaluate(el => el.scrollWidth > el.clientWidth), 'the start of the name gives way')

  await openFoil(page)
  await chooseTool(page, 'Stift')
  const bar = page.getByRole('group', { name: 'Zeichenoptionen' })
  await page.waitForFunction(() => document.querySelector('.drawing-toolbar:not(.shape-toolbar)')?.dataset.dock === 'top')
  await page.waitForTimeout(100)
  const [barBox, sheet] = [await box(bar), await box(page.locator('.pages .page').first())]
  assert.ok(barBox.bottom <= sheet.top, `the docked drawing bar ends above the page (${JSON.stringify({ barBox, sheet })})`)
  await page.keyboard.press('Escape')
  console.log('PASS 1280: long file name shortened in the middle; drawing bar docked above the page with the panel open')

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
  await open(tablet)
  const before = await zoomValue(tablet)
  await openFoil(tablet)
  await zoomBecomes(tablet, value => value >= 70, 'the page stays large at 768 px with the panel open')
  assert.equal(await tablet.locator('.page-rail').isVisible(), false, 'the rail gives its room to the open panel')
  await tablet.locator('.foil-panel .foil-collapse').click()
  await zoomBecomes(tablet, value => value === before, 'closing the panel gives the zoom back')
  assert.equal(await tablet.locator('.page-rail').isVisible(), true, 'and the rail comes back')
  await tablet.close()
  console.log(`PASS 768: page ${before} % → ≥ 70 % with the panel open, rail back after closing`)

  // Phone 390 with touch.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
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
  const fills = await small.evaluate(() => [...document.querySelectorAll('.redaction-bar button, .export-button')]
    .filter(el => el.offsetParent && getComputedStyle(el).backgroundColor !== getComputedStyle(document.querySelector('.redaction-bar')).backgroundColor && !/rgba\(0, 0, 0, 0\)|transparent/.test(getComputedStyle(el).backgroundColor))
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
