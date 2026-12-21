// qa: dev-server (test hooks, /src modules or page.route)
// T27.3: „Text ändern“ in the middle of the document. It opens the page the reader sees most of, where the document showed it
// (at most 2 px at 390 and 768 px, whichever page fills more of the view). T28.2: then the page rides up to its place under
// the head and no room stays above it (with reduced motion it fades in there); scrolling ends the ride at once. „Beenden“
// gives the document the place from before opening: the page rides back down there (with reduced motion it fades). From 1280 px the head is one row and covers no text at
// the start of the page; on a phone the head shows the instruction until a paragraph is opened, the paragraph zoom keeps
// line ends on screen while typing, and a paragraph that would zoom by a small step keeps the zoom.
import { chooseTool, collectErrors, finishSourceButton, frameDrawn, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('source-text-steady', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5238'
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

async function open(width, height, touch, { reducedMotion = 'no-preference', file = input } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'Mitte.pdf', mimeType: 'application/pdf', buffer: file })
  await pageReady(page)
  if (file === input) await page.locator('.pages .page[data-page-index="2"]').waitFor()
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

/** From now on, the first place the page of „Text ändern“ is drawn at, and how it moves on from there (`data-lead-motion`). */
const watchOpening = page => page.evaluate(() => {
  const seen = window.__opening = { first: null, motion: 'none' }
  const tick = () => {
    const canvas = document.querySelector('.source-page-stage canvas')
    if (!canvas) { requestAnimationFrame(tick); return }
    seen.first = canvas.getBoundingClientRect().top
    seen.motion = document.querySelector('.source-scroller').dataset.leadMotion ?? 'none'
  }
  requestAnimationFrame(tick)
})
const opening = page => page.waitForFunction(() => window.__opening.first !== null && !document.querySelector('.source-scroller[data-lead-motion]')).then(() => page.evaluate(() => window.__opening))
/** After the ride: no room left above the page, which stands at the start of the content just under the head. */
const roomAbove = page => page.locator('.source-scroller').evaluate(el => {
  const page = el.querySelector('.source-page-stage').getBoundingClientRect(), view = el.getBoundingClientRect()
  return { lead: el.style.getPropertyValue('--steady-lead'), gap: Math.round(page.top - view.top - parseFloat(getComputedStyle(el).paddingTop)), scroll: el.scrollTop, running: el.querySelector('.source-page-stage').getAnimations().length }
})

async function steadyInTheMiddle(width, height, touch, reducedMotion) {
  const { context, page, action } = await open(width, height, touch, { reducedMotion })
  const moves = []
  // 0.45: page 2 fills more of the view and opens; 0.7: page 1 does.
  for (const [share, index] of [[0.45, 1], [0.7, 0]]) {
    await scrollBetween(page, share)
    const before = await docTop(page, index)
    await watchOpening(page)
    await chooseTool(page, 'Text ändern', action)
    await page.locator('.source-run-hit').first().waitFor()
    const seen = await opening(page)
    await frameDrawn(page)
    await page.waitForTimeout(300)
    assert.equal(await sourcePage(page), index + 1, `${width}: the page seen most (${index + 1}) opens`)
    assert.ok(Math.abs(seen.first - before) <= STEADY, `${width}, page ${index + 1} at ${share} of the view: „Text ändern“ opens with the page where it was (${before} → ${seen.first})`)
    // Page 2 stood lower than „Text ändern“ starts its page: it moves up. Page 1 stood above that start: the scroll puts it there.
    const lower = index === 1
    assert.equal(seen.motion, lower ? (reducedMotion === 'reduce' ? 'fade' : 'ride') : 'none', `${width}, page ${index + 1}: how the page moves on to its place (${reducedMotion ?? 'motion'})`)
    const room = await roomAbove(page)
    assert.ok(!room.lead && room.running === 0 && (!lower || (room.gap <= 1 && room.scroll === 0)), `${width}, page ${index + 1}: after the move no room stays above the page (${JSON.stringify(room)})`)
    const settled = await sourceTop(page)
    if (lower) assert.ok(settled < before - 40, `${width}, page ${index + 1}: the page has moved up to the head (${before} → ${settled})`)
    // How the document's page moves on from where „Text ändern“ showed it (`data-lead-motion` on the document's scroller).
    await page.evaluate(() => {
      const seen = window.__back = { motion: 'none' }
      const watch = new MutationObserver(() => {
        const motion = document.querySelector('.pages')?.dataset.leadMotion
        if (motion) { seen.motion = motion; watch.disconnect() }
      })
      watch.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-lead-motion'] })
      setTimeout(() => watch.disconnect(), 3000)
    })
    await finishSourceButton(page)[action]()
    await page.locator('.source-correction').waitFor({ state: 'detached' })
    await pageReady(page)
    await frameDrawn(page)
    await page.waitForTimeout(300)
    const after = await docTop(page, index), back = await page.evaluate(() => window.__back.motion)
    assert.ok(Math.abs(after - before) <= STEADY, `${width}, page ${index + 1} at ${share} of the view: „Beenden“ gives the document the place from before opening (${before} → ${settled} → ${after})`)
    assert.equal(back, lower ? (reducedMotion === 'reduce' ? 'fade' : 'ride') : 'none', `${width}, page ${index + 1}: how the page goes back to its place (${reducedMotion ?? 'motion'})`)
    assert.equal(await page.locator('.pages').evaluate(el => el.dataset.leadMotion ?? 'none'), 'none', 'nothing keeps riding')
    moves.push({ page: index + 1, open: Math.round(seen.first - before), rose: Math.round(before - settled), end: Math.round(after - before), back })
  }
  await context.close()
  return moves
}

/** Scrolling while the page rides ends the ride at once: the page is drawn at its place, nothing is left running. */
async function scrollEndsTheRide() {
  const { context, page } = await open(768, 1024, false)
  await scrollBetween(page, 0.45)
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const scroller = document.querySelector('.source-scroller[data-lead-motion]')
      if (!scroller) return
      observer.disconnect()
      scroller.dispatchEvent(new WheelEvent('wheel', { bubbles: true, deltaY: 10 }))
      const stage = scroller.querySelector('.source-page-stage')
      window.__wheeled = {
        running: stage.getAnimations().filter(animation => animation.playState !== 'finished').length,
        gap: Math.round(stage.getBoundingClientRect().top - scroller.getBoundingClientRect().top - parseFloat(getComputedStyle(scroller).paddingTop)),
      }
    })
    observer.observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-lead-motion'] })
  })
  await chooseTool(page, 'Text ändern')
  await page.waitForFunction(() => window.__wheeled)
  const wheeled = await page.evaluate(() => window.__wheeled)
  assert.ok(wheeled.running === 0 && wheeled.gap <= 1, `768: scrolling ends the ride at once (${JSON.stringify(wheeled)})`)
  await context.close()
  return wheeled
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

const zoomLabel = page => page.locator('.zoom-label').first().innerText()
/** The phone's head shows the instruction until a paragraph is opened; then the row is gone. */
const guide = page => page.locator('.source-lead').evaluate(el => {
  const box = el.getBoundingClientRect(), head = el.closest('.source-head').getBoundingClientRect()
  return { shown: getComputedStyle(el).display !== 'none' && box.height > 0 && box.bottom <= head.bottom, text: el.textContent }
})

/** On a phone the zoomed paragraph stays on screen while it is typed into, its line ends included. */
async function zoomKeepsLineEnds() {
  const { context, page } = await open(390, 844, true)
  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await chooseTool(page, 'Text ändern', 'tap')
  const paragraph = page.locator('.source-run-hit').filter({ hasText: 'Zwischen Anna Weber' }).first()
  await paragraph.waitFor()
  await page.waitForTimeout(300)
  const guided = await guide(page)
  assert.ok(guided.shown && /antippen/.test(guided.text), `390: the head shows the instruction (${JSON.stringify(guided)})`)
  const fitted = await zoomLabel(page)
  await paragraph.tap()
  await page.locator('.source-page-stage:not(.source-page-loading):not([data-zoom-motion])').waitFor()
  await page.waitForTimeout(600)
  const frame = () => page.locator('.source-inline:not(.source-inline-passive) .source-inline-frame').evaluate(el => {
    const r = el.getBoundingClientRect()
    return { left: Math.round(r.left), right: Math.round(r.right), view: innerWidth }
  })
  const opened = await frame()
  assert.ok(opened.left >= 0 && opened.right <= opened.view, `390: the paragraph opens whole on screen (${JSON.stringify(opened)})`)
  const zoomed = await zoomLabel(page)
  assert.ok(parseInt(zoomed) >= parseInt(fitted) * 1.25, `390: a paragraph much narrower than the screen is zoomed (${fitted} → ${zoomed})`)
  assert.equal((await guide(page)).shown, false, '390: with a paragraph opened the instruction leaves the head')
  await page.keyboard.press('End')
  await page.keyboard.type(' Zusätzlich gilt die Hausordnung.')
  await page.waitForTimeout(600)
  const typed = await frame()
  assert.ok(typed.left >= 0 && typed.right <= typed.view, `390: typing keeps the line ends on screen (${JSON.stringify(typed)})`)
  await context.close()
  return { opened, typed, zoom: `${fitted} → ${zoomed}` }
}

/** A paragraph almost as wide as the page would zoom by a small step (the critique: 62 → 72 %): the zoom stays. */
async function smallStepKeepsZoom() {
  const wide = await PDFDocument.create(), helvetica = await wide.embedFont(StandardFonts.Helvetica), sheet = wide.addPage([595, 842])
  const text = 'Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin) wird ein Mietvertrag über die Wohnung geschlossen.'
  for (let i = 0; i < 4; i++) sheet.drawText(text, { x: 36, y: 760 - i * 14, size: 9.5, font: helvetica })
  const { context, page } = await open(390, 844, true, { file: Buffer.from(await wide.save()) })
  await chooseTool(page, 'Text ändern', 'tap')
  const paragraph = page.locator('.source-run-hit').first()
  await paragraph.waitFor()
  await page.waitForTimeout(300)
  const fitted = await zoomLabel(page)
  await paragraph.tap()
  await page.locator('.source-inline:not(.source-inline-passive) .source-inline-frame').waitFor()
  await page.waitForTimeout(600)
  const after = await zoomLabel(page)
  assert.equal(after, fitted, `390: a paragraph about as wide as the page keeps the zoom (${fitted} → ${after})`)
  await context.close()
  return after
}

/**
 * A worker of the text analysis whose module fails to load while it waits in the pool (full QA runs: the analysis never
 * came). It is dropped and the analysis runs on a working one at once, instead of waiting 30 s for an answer from the
 * failed one; the console names each failure for the log.
 */
async function failedWorkerStart() {
  const { context, page } = await open(1280, 900, false)
  const failures = []
  page.on('console', message => { if (message.text().startsWith('Source text worker failed')) failures.push(message.text()) })
  let refused = 0
  const refusedTwice = new Promise(resolve => page.route(/sourceText\.worker\.ts/, route => {
    if (refused >= 2) return route.continue()
    if (++refused === 2) resolve()
    return route.abort()
  }))
  // The app's own module (the dev server serves one instance): two workers wait in the pool, and both fail to load.
  await page.evaluate(() => import('/src/core/sourceText/client.ts').then(client => client.warmSourceWorkers(2)))
  await refusedTwice
  await page.waitForTimeout(300)
  const started = Date.now()
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-run-hit').first().waitFor({ timeout: 5000 })
  assert.equal(await page.locator('.source-alert').filter({ hasText: 'isolierte Textanalyse' }).count(), 0, 'no failure is shown for workers that never got the request')
  assert.equal(failures.length, 2, `each failed worker is named in the console (${JSON.stringify(failures)})`)
  await context.close()
  return { seconds: Math.round((Date.now() - started) / 100) / 10, failures: failures.length }
}

try {
  results.failedWorker = await failedWorkerStart()
  results[390] = await steadyInTheMiddle(390, 844, true)
  results[768] = await steadyInTheMiddle(768, 1024, false)
  results.reduced390 = await steadyInTheMiddle(390, 844, true, 'reduce')
  results.wheel768 = await scrollEndsTheRide()
  results.smallStep390 = await smallStepKeepsZoom()
  results.head1440 = await oneRowHead(1440)
  results.head1280 = await oneRowHead(1280)
  results.zoom390 = await zoomKeepsLineEnds()
  assert.deepEqual(errors, [])
  console.log(`PASS source-text-steady ${JSON.stringify(results)}`)
} finally {
  await browser.close()
}
})
