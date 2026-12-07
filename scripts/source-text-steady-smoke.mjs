// T27.3: „Text ändern“ in the middle of the document. It opens the page the reader sees most of, where the document showed it,
// and „Beenden“ gives the document back where it was: at most 2 px at 390 and 768 px, whichever page fills more of the view.
// From 1280 px the head is one row and covers no text at the start of the page; on a phone the paragraph zoom keeps
// line ends on screen while typing.
import { chooseTool, collectErrors, finishSourceButton, frameDrawn, launchBrowser, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
const base = process.env.SMOKE_URL ?? 'http://127.0.0.1:5238'
const STEADY = 2

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const lines = [
  'Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin) wird folgender',
  'Mietvertrag über die Wohnung Gartenstraße 12, 2. Obergeschoss, geschlossen.',
  'Die Grundmiete beträgt 820 Euro monatlich, zahlbar bis zum dritten Werktag.',
]
for (let n = 1; n <= 3; n++) {
  const sheet = doc.addPage([595, 842])
  sheet.drawText(`Teil ${n}`, { x: 70, y: 770, size: 20, font: bold })
  lines.forEach((text, i) => sheet.drawText(text, { x: 70, y: 708 - i * 16, size: 11, font }))
  for (let i = 0; i < 20; i++) sheet.drawText(`Seite ${n}, Zeile ${i + 1}: Die Kaution beträgt drei Monatsmieten.`, { x: 70, y: 620 - i * 20, size: 11, font })
}
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
const results = {}

async function open(width, height, touch) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'Mitte.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await page.locator('.pages .page[data-page-index="2"]').waitFor()
  await page.waitForTimeout(300)
  return { context, page, action: touch ? 'tap' : 'click' }
}

/** Scrolls so the top of the second page stands at `share` of the view's height. */
async function scrollBetween(page, share) {
  await page.locator('.pages').evaluate((el, share) => {
    const second = el.querySelector('.page[data-page-index="1"]'), view = el.getBoundingClientRect()
    el.scrollTop += second.getBoundingClientRect().top - view.top - share * el.clientHeight
  }, share)
  await frameDrawn(page)
  await page.waitForTimeout(200)
}
const docTop = (page, index) => page.locator(`.pages .page[data-page-index="${index}"] canvas`).evaluate(el => el.getBoundingClientRect().top)
const sourceTop = page => page.locator('.source-page-stage canvas').evaluate(el => el.getBoundingClientRect().top)
/** The page „Text ändern“ shows (its page switch counts on every width, shown only on phones). */
const sourcePage = async page => Number((await page.locator('.source-page-count [aria-hidden="true"]').textContent()).split('/')[0])

async function steadyInTheMiddle(width, height, touch) {
  const { context, page, action } = await open(width, height, touch)
  const moves = []
  // 0.45: page 2 fills more of the view and opens; 0.7: page 1 does.
  for (const [share, index] of [[0.45, 1], [0.7, 0]]) {
    await scrollBetween(page, share)
    const before = await docTop(page, index)
    await chooseTool(page, 'Text ändern', action)
    await page.locator('.source-run-hit').first().waitFor()
    await frameDrawn(page)
    await page.waitForTimeout(300)
    assert.equal(await sourcePage(page), index + 1, `${width}: the page seen most (${index + 1}) opens`)
    const opened = await sourceTop(page)
    assert.ok(Math.abs(opened - before) <= STEADY, `${width}, page ${index + 1} at ${share} of the view: „Text ändern“ opens with the page where it was (${before} → ${opened})`)
    await finishSourceButton(page)[action]()
    await page.locator('.source-correction').waitFor({ state: 'detached' })
    await pageReady(page)
    await frameDrawn(page)
    await page.waitForTimeout(300)
    const after = await docTop(page, index)
    assert.ok(Math.abs(after - before) <= STEADY, `${width}, page ${index + 1} at ${share} of the view: „Beenden“ gives the document back where it was (${before} → ${after})`)
    moves.push({ page: index + 1, open: Math.round(opened - before), end: Math.round(after - before) })
  }
  await context.close()
  return moves
}

/** From 1280 px: one row of head, and the text at the start of the page stands below it. */
async function oneRowHead(width) {
  const { context, page } = await open(width, 900, false)
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-run-hit').first().waitFor()
  await page.waitForTimeout(300)
  const head = await page.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect()
    const row = ['.source-intro h2', '.source-more-toggle', '.source-finish'].map(box)
    const lead = document.querySelector('.source-lead')
    return {
      height: box('.source-head').height, bottom: box('.source-head').bottom, firstText: box('.source-run-hit').top,
      oneRow: row.every(r => r.top < row[0].bottom && r.bottom > row[0].top), leadWhole: lead.scrollWidth <= lead.clientWidth,
    }
  })
  assert.ok(head.oneRow && head.height <= 60, `${width}: the head of „Text ändern“ is one row (${JSON.stringify(head)})`)
  assert.ok(head.leadWhole, `${width}: the instruction is shown whole`)
  assert.ok(head.firstText >= head.bottom, `${width}: the first text of the page is not cut by the head (${head.firstText} below ${head.bottom})`)
  await context.close()
  return { height: Math.round(head.height), gap: Math.round(head.firstText - head.bottom) }
}

/** On a phone the zoomed paragraph stays on screen while it is typed into, its line ends included. */
async function zoomKeepsLineEnds() {
  const { context, page } = await open(390, 844, true)
  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await chooseTool(page, 'Text ändern', 'tap')
  const paragraph = page.locator('.source-run-hit').filter({ hasText: 'Zwischen Anna Weber' }).first()
  await paragraph.waitFor()
  await page.waitForTimeout(300)
  await paragraph.tap()
  await page.locator('.source-page-stage:not(.source-page-loading):not([data-zoom-motion])').waitFor()
  await page.waitForTimeout(600)
  const frame = () => page.locator('.source-inline:not(.source-inline-passive) .source-inline-frame').evaluate(el => {
    const r = el.getBoundingClientRect()
    return { left: Math.round(r.left), right: Math.round(r.right), view: innerWidth }
  })
  const opened = await frame()
  assert.ok(opened.left >= 0 && opened.right <= opened.view, `390: the paragraph opens whole on screen (${JSON.stringify(opened)})`)
  await page.keyboard.press('End')
  await page.keyboard.type(' Zusätzlich gilt die Hausordnung.')
  await page.waitForTimeout(600)
  const typed = await frame()
  assert.ok(typed.left >= 0 && typed.right <= typed.view, `390: typing keeps the line ends on screen (${JSON.stringify(typed)})`)
  await context.close()
  return { opened, typed }
}

try {
  results[390] = await steadyInTheMiddle(390, 844, true)
  results[768] = await steadyInTheMiddle(768, 1024, false)
  results.head1440 = await oneRowHead(1440)
  results.head1280 = await oneRowHead(1280)
  results.zoom390 = await zoomKeepsLineEnds()
  assert.deepEqual(errors, [])
  console.log(`PASS source-text-steady ${JSON.stringify(results)}`)
} finally {
  await browser.close()
}
