// T25.4: touch targets and the foil sheet on a phone (390, touch).
// - Every visible control of the text bar, its size picker, the top bar, the zoom row, the tabs and the footer is at least 44 px
//   (a desktop rule with a higher specificity once shrank B/I/U to 26 px: measured here for all of them, not by name).
// - „Textfeld verschieben“/„drehen“: an invisible 44 px target, the visible handle never on text (the form label stays readable).
// - „Text ändern“ at 62 %: a paragraph standing alone is at least 44 px to tap, dense paragraphs share the space between them
//   halfway and never overlap.
// - Lifting the foil closes the sheet, the banner „Folie wieder auflegen“ is tappable; the tabs rest under the scrim; another tab
//   closes the sheet and the focus goes back cleanly.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/touch-targets-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { chooseTool, collectErrors, dismissFieldSuggestions, pageReady, pdfInput, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('touch-targets', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/touch-targets-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const sheet = doc.addPage([595, 842])
sheet.drawText('Mietvertrag', { x: 70, y: 770, size: 20, font: bold })
// Dense: three paragraphs one leading apart.
sheet.drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links, bestehend aus drei\nZimmern, Küche und Bad.', { x: 70, y: 720, size: 11, font, lineHeight: 15 })
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich, zahlbar bis zum dritten Werktag.', { x: 70, y: 690, size: 11, font })
sheet.drawText('Die Kaution beträgt drei Monatsmieten.', { x: 70, y: 675, size: 11, font })
// Alone: far from everything else.
sheet.drawText('Hausordnung gilt.', { x: 70, y: 580, size: 11, font })
sheet.drawText('Haustiere nach Absprache.', { x: 70, y: 490, size: 11, font })
// A form line: label, then the line to write on.
sheet.drawText('Name:', { x: 70, y: 380, size: 11, font })
sheet.drawLine({ start: { x: 104, y: 378 }, end: { x: 300, y: 378 }, thickness: 0.6, color: rgb(0, 0, 0) })
sheet.drawText('Ort, Datum:', { x: 70, y: 290, size: 11, font })
const input = Buffer.from(await doc.save())

const errors = []
const browser = await launchBrowser()
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
await withSingleKeys(context)
const page = await context.newPage()
page.setDefaultTimeout(15000)
collectErrors(page, errors)

/** Visible controls inside `scope` smaller than 44 px in either direction. */
const smallControls = scope => page.evaluate(selector => [...document.querySelectorAll(selector)].flatMap(root =>
  [...root.querySelectorAll('button, select, input:not([type="hidden"]), summary, [role="button"]')].filter(el => {
    const r = el.getBoundingClientRect(), style = getComputedStyle(el)
    return r.width > 2 && r.height > 2 && style.visibility !== 'hidden' && !el.closest('[hidden], [inert]') && (r.width < 43.5 || r.height < 43.5)
  }).map(el => `${el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 20)} ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`)), scope)
const focused = selector => page.evaluate(s => document.activeElement?.matches(s) ?? false, selector)
async function expectFocus(selector, message) {
  for (let tries = 0; tries < 40 && !(await focused(selector)); tries++) await page.waitForTimeout(50)
  assert.ok(await focused(selector), `${message} (focus on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))})`)
}

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
  await page.waitForFunction(() => document.querySelectorAll('.textLayer span').length > 5)
  await dismissFieldSuggestions(page, 'tap')

  // Chrome of the phone: bar, zoom row, tabs, footer.
  assert.deepEqual(await smallControls('header.toolbar, .tab-dock .bar-tasks, .app-footer'), [], 'every control of the bars is 44 px on touch')

  // A textbox right after the form label „Name:“.
  // The page's text, relative to the page (the text layer is there only with the selection tool).
  const pageText = await page.evaluate(() => {
    const at = document.querySelector('.page').getBoundingClientRect()
    return [...document.querySelectorAll('.textLayer span')].filter(el => el.textContent.trim()).map(el => {
      const r = el.getBoundingClientRect()
      return { text: el.textContent.trim(), box: { x: r.x - at.x, y: r.y - at.y, width: r.width, height: r.height } }
    })
  })
  const label = pageText.find(text => text.text === 'Name:').box
  await chooseTool(page, 'Ausfüllen', 'tap')
  await page.locator('.page').first().tap({ position: { x: label.x + label.width + 8, y: label.y + label.height / 2 } })
  await page.locator('.textbox textarea').first().waitFor()
  await page.keyboard.type('Lena Hoffmann')
  const minibar = page.getByRole('toolbar', { name: 'Texteinstellungen' })
  await minibar.waitFor()
  for (const name of ['Fett', 'Kursiv', 'Unterstrichen']) {
    const box = await minibar.getByRole('button', { name, exact: true }).boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44, `„${name}“ is 44 px on touch (${box.width}×${box.height})`)
  }
  assert.deepEqual(await smallControls('.minibar'), [], 'every control of the text bar is 44 px on touch')
  await minibar.getByRole('button', { name: /^Schriftgröße/ }).tap()
  await page.locator('.font-size-popover').waitFor()
  assert.deepEqual(await smallControls('.font-size-popover'), [], 'every control of the size picker is 44 px on touch')
  await page.keyboard.press('Escape')
  await page.locator('.font-size-popover').waitFor({ state: 'detached' })

  // The handles: off the label, 44 px to tap.
  const meets = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5
  for (const name of ['Textfeld verschieben', 'Textfeld drehen']) {
    const handle = page.getByRole('button', { name, exact: true })
    await handle.waitFor()
    const box = await handle.evaluate(el => { const r = el.getBoundingClientRect(), at = el.closest('.page').getBoundingClientRect(); return { x: r.x - at.x, y: r.y - at.y, width: r.width, height: r.height } })
    const hidden = pageText.filter(text => meets(box, text.box)).map(text => text.text)
    assert.deepEqual(hidden, [], `„${name}“ lies on no text (${JSON.stringify(box)})`)
    const target = await handle.evaluate(el => { const style = getComputedStyle(el, '::before'); return { width: parseFloat(style.width), height: parseFloat(style.height), side: el.dataset.side } })
    assert.ok(target.width >= 44 && target.height >= 44, `„${name}“ has a 44 px target on touch (${JSON.stringify(target)})`)
    // A tap 16 px from the visible handle, away from the box, still takes it.
    const away = await handle.evaluate(el => {
      const r = el.getBoundingClientRect(), box = el.closest('.textbox').querySelector('textarea').getBoundingClientRect()
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2
      const side = el.dataset.side, grip = el.classList.contains('textbox-grip')
      const point = side === 'beside' ? { x: grip ? r.left - 8 : r.right + 8, y: cy } : side === 'below' ? { x: cx, y: r.bottom + 8 } : { x: cx, y: r.top - 8 }
      return { hit: document.elementFromPoint(point.x, point.y) === el, inBox: point.x > box.left && point.x < box.right && point.y > box.top && point.y < box.bottom }
    })
    assert.ok(away.hit && !away.inBox, `a tap beside the visible „${name}“ still takes it (${JSON.stringify(away)})`)
  }
  assert.notEqual(await page.getByRole('button', { name: 'Textfeld verschieben', exact: true }).getAttribute('data-side'), 'beside', 'with the label left of the box the grip moves away from it')
  await page.screenshot({ path: `${artifacts}/textbox-handles-390.png` })
  console.log('PASS touch: bars, text bar, size picker 44 px; textbox handles off the label with 44 px targets')

  // „Text ändern“ at 62 %: paragraph targets.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await chooseTool(page, 'Text ändern', 'tap')
  await page.locator('.source-run-hit').first().waitFor()
  await page.waitForTimeout(400)
  const zoomText = await page.locator('.zoom-label').first().textContent()
  const blocks = await page.evaluate(() => [...document.querySelectorAll('.source-block')].map(block => {
    const bands = [...block.querySelectorAll(':scope > .source-run-hit')].map(hit => {
      // The invisible target is the ::before, placed from inside the hit's border.
      const r = hit.getBoundingClientRect(), own = getComputedStyle(hit), style = getComputedStyle(hit, '::before')
      const inner = { top: r.top + parseFloat(own.borderTopWidth), bottom: r.bottom - parseFloat(own.borderBottomWidth) }
      const target = style.content === 'none' ? { top: r.top, bottom: r.bottom } : { top: Math.min(r.top, inner.top + parseFloat(style.top)), bottom: Math.max(r.bottom, inner.bottom - parseFloat(style.bottom)) }
      return { left: r.left, right: r.right, ...target, lineTop: r.top, lineBottom: r.bottom }
    })
    return { text: block.querySelector('.source-run-hit')?.getAttribute('aria-label')?.replace(/^\w+ auswählen: /, '').slice(0, 24), top: Math.min(...bands.map(b => b.top)), bottom: Math.max(...bands.map(b => b.bottom)), left: Math.min(...bands.map(b => b.left)), right: Math.max(...bands.map(b => b.right)), lineHeight: Math.max(...bands.map(b => b.lineBottom - b.lineTop)) }
  }))
  assert.ok(blocks.length >= 6, `the paragraphs are there (${blocks.length}, zoom ${zoomText})`)
  for (const name of ['Hausordnung', 'Haustiere']) {
    const block = blocks.find(b => b.text.startsWith(name))
    assert.ok(block, `paragraph „${name}“ found`)
    assert.ok(block.bottom - block.top >= 43.5, `„${name}“ alone is 44 px to tap at ${zoomText} (line ${block.lineHeight.toFixed(1)} px, target ${(block.bottom - block.top).toFixed(1)} px)`)
  }
  const sharesWidth = (a, b) => a.left < b.right && b.left < a.right
  for (const a of blocks) for (const b of blocks) {
    if (a === b || !sharesWidth(a, b)) continue
    assert.ok(a.bottom <= b.top + 0.75 || b.bottom <= a.top + 0.75, `paragraph targets never overlap („${a.text}“ ${a.top.toFixed(1)}–${a.bottom.toFixed(1)}, „${b.text}“ ${b.top.toFixed(1)}–${b.bottom.toFixed(1)})`)
  }
  const dense = ['Vermietet', 'Die Grundmiete'].map(name => blocks.find(b => b.text.startsWith(name)))
  assert.ok(dense.every(Boolean), 'dense paragraphs found')
  assert.ok(Math.abs(dense[0].bottom - dense[1].top) <= 1, `dense paragraphs share the space between them halfway (${dense[0].bottom.toFixed(1)} / ${dense[1].top.toFixed(1)})`)
  assert.ok(dense[0].bottom - dense[0].top > dense[0].lineHeight + 2, 'a dense paragraph still grows beyond its line')
  // A tap just above the lone line, outside its glyphs, opens it.
  const lone = blocks.find(b => b.text.startsWith('Hausordnung'))
  const opened = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.source-block')?.querySelector('.source-run-hit')?.getAttribute('aria-label') ?? null, { x: lone.left + 20, y: lone.top + 3 })
  assert.ok(opened?.includes('Hausordnung'), `a tap at the edge of the target takes the paragraph (${opened})`)
  await page.screenshot({ path: `${artifacts}/paragraph-targets-390.png` })
  await page.getByRole('button', { name: 'Text ändern beenden', exact: true }).tap()
  await page.locator('.source-correction').waitFor({ state: 'detached' })
  await pageReady(page)
  console.log(`PASS touch: paragraph targets at ${zoomText} (alone ≥ 44 px, dense halfway, never overlapping)`)

  // The foil sheet: tabs rest under the scrim, lifting closes the sheet, the banner is tappable.
  const counter = page.locator('.view-dock .bar-foil')
  const sheetOpen = () => page.locator('#foil-panel:not([data-collapsed])').isVisible()
  await counter.tap()
  await page.locator('#foil-panel').waitFor()
  assert.equal(await page.locator('.tab-dock').getAttribute('inert'), '', 'the tabs are inert under the sheet')
  // T26.7: removing an entry is 44 px to tap, like every other control of the sheet.
  assert.ok(await page.locator('#foil-panel .foil-remove').count() > 0, 'the sheet lists an entry to remove')
  assert.deepEqual(await smallControls('#foil-panel'), [], 'every control of the foil sheet is 44 px on touch')
  const notiz = page.locator('.bar-tasks [data-command="comment"]')
  const notizBox = await notiz.boundingBox()
  assert.equal(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.className, { x: notizBox.x + notizBox.width / 2, y: notizBox.y + notizBox.height / 2 }), 'sheet-scrim', 'a tap on a tab lands on the scrim')
  await page.mouse.click(notizBox.x + notizBox.width / 2, notizBox.y + notizBox.height / 2)
  await page.locator('#foil-panel').waitFor({ state: 'detached' })
  assert.notEqual(await notiz.getAttribute('aria-pressed'), 'true', 'the tap only closed the sheet, the tab did not switch under it')
  assert.equal(await page.locator('.tab-dock').getAttribute('inert'), null, 'without the sheet the tabs work again')

  await counter.tap()
  await page.getByRole('switch', { name: 'Folie abheben' }).tap()
  await page.locator('#foil-panel').waitFor({ state: 'detached' })
  assert.equal(await sheetOpen(), false, 'lifting the foil closes the sheet')
  assert.equal(await page.locator('.sheet-scrim').isVisible(), false, 'no scrim over the original')
  const back = page.locator('.lift-banner').getByRole('button', { name: 'Folie wieder auflegen', exact: true })
  await back.waitFor()
  await expectFocus('.lift-banner button', 'the banner takes the focus')
  const backBox = await back.boundingBox()
  assert.ok(backBox.y + backBox.height <= (await page.locator('.app-footer').boundingBox()).y + 0.5, 'the banner stands above the save line')
  assert.equal(await back.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === el }), true, 'nothing covers the banner')
  const backTarget = await back.evaluate(el => Math.max(el.getBoundingClientRect().height, parseFloat(getComputedStyle(el, '::before').height) || 0))
  assert.ok(backTarget >= 44, `„Folie wieder auflegen“ is 44 px to tap (${backTarget})`)
  await page.screenshot({ path: `${artifacts}/foil-lifted-390.png` })
  await back.tap()
  await page.locator('.lift-banner').waitFor({ state: 'detached' })
  await expectFocus('.view-dock .bar-foil', 'laid back, the focus returns to the foil counter')

  // Another tab (here by its key, from inside the sheet) closes the sheet; the focus goes to that tab.
  await counter.tap()
  await page.locator('#foil-panel').waitFor()
  await page.locator('#foil-panel .foil-collapse').focus()
  await page.keyboard.press('k')
  await page.locator('#foil-panel').waitFor({ state: 'detached' })
  assert.equal(await notiz.getAttribute('aria-pressed'), 'true', 'the key switched the tab')
  await expectFocus('.bar-tasks [data-command="comment"]', 'the focus went from the sheet to the chosen tab')
  assert.deepEqual(errors, [])
  console.log('PASS touch: lifting closes the foil sheet, banner tappable, tabs inert under the scrim, another tab closes the sheet, focus returns')
} finally {
  await browser.close()
}
})
