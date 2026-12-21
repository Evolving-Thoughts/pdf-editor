// T23.3: „Text ändern“ on a phone. One head row (page switch, „Mehr dazu“, „Beenden“), an opened
// paragraph is zoomed to its width and closing gives the zoom back, the ways out never cover it,
// and „zu lang“ is said once at a time.
// T24.5: a heading opens at reading size, the view follows the caret sideways and returns when the paragraph is
// left, the flag at an open paragraph is one line and covers no neighbour, everyday words in the sheet.
// T26.14: the page rides from the old zoom into the new one (with reduced motion it only fades in); turning the phone while a
// paragraph is zoomed keeps it zoomed, fitted to the new width, and closing still gives back the page's fit.
import { chooseTool, collectErrors, confirmDiscardOpen, discardOpenDialog, finishSourceButton, openFoil, pageReady, pdfInput, sourceWays, tabBar } from './browser-helper.mjs'
import { fit, inlineInput, openInline, setInlineText } from './source-inline-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('source-text-phone', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5237'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? '/tmp/pdf-editor-source-text-phone'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
for (let n = 1; n <= 3; n++) {
  const sheet = doc.addPage([595, 842])
  sheet.drawText(`Heading of part ${n}`, { x: 60, y: 770, size: 18, font })
  sheet.drawText('The monthly rent is due on the third working day\nof each month and is paid to the landlord account.', { x: 60, y: 700, size: 11, font, lineHeight: 16 })
  sheet.drawText('Following paragraph stays here.', { x: 60, y: 600, size: 11, font })
}
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
const errors = []; collectErrors(page, errors)
const zoomLabel = () => page.locator('.zoom-label').first().innerText()
const pageSwitch = page.getByRole('navigation', { name: 'Seite wechseln', exact: true })
const frame = () => page.locator('.source-inline:not(.source-inline-passive) .source-inline-frame').boundingBox()
const stageSettled = () => page.locator('.source-page-stage:not(.source-page-loading):not([data-zoom-motion])').waitFor()
/** The zoom moves (`data-zoom-motion`) seen on the stage from now on. */
const watchMotion = () => page.evaluate(() => {
  window.zoomMotions = []
  window.zoomWatch?.disconnect()
  window.zoomWatch = new MutationObserver(changes => changes.forEach(change => { const motion = change.target.getAttribute('data-zoom-motion'); if (motion) window.zoomMotions.push(motion) }))
  window.zoomWatch.observe(document.querySelector('.source-scroller'), { subtree: true, attributes: true, attributeFilter: ['data-zoom-motion'] })
})
const motions = () => page.evaluate(() => window.zoomMotions)
const scroller = page.locator('.source-scroller')
const scrollLeft = () => scroller.evaluate(el => el.scrollLeft)
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'phone.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await tabBar(page).locator('button').first().waitFor()
  const fitted = await zoomLabel()
  // A comment on page 3 locks its paragraph there.
  await chooseTool(page, 'Kommentieren')
  const third = page.locator('.pages .page[data-page-index="2"]')
  await third.scrollIntoViewIfNeeded()
  const k = (await third.boundingBox()).width / 595
  await third.click({ position: { x: 200 * k, y: (842 - 705) * k } })
  await page.getByRole('textbox', { name: 'Kommentartext' }).fill('Check')
  await page.getByRole('button', { name: 'Fertig', exact: true }).click()
  await page.locator('.pages .page[data-page-index="0"]').evaluate(el => el.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(300)
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-block-outline').first().waitFor()

  // One row on top: page switch, „Mehr dazu“, „Beenden“ (its name stays „Text ändern beenden“); under it, until a paragraph
  // is opened, the instruction (T28.2).
  const head = await page.locator('.source-head').boundingBox(), guide = await page.locator('.source-lead').boundingBox()
  assert.ok(guide && guide.y >= head.y + 44 && guide.y + guide.height <= head.y + head.height, 'the instruction stands under the row of the head')
  assert.ok(guide.y - head.y <= 56 && head.height - guide.height <= 56 + 8, 'the head is one row on the phone, and the instruction: ' + head.height)
  const finish = finishSourceButton(page)
  assert.equal((await finish.innerText()).trim(), 'Beenden')
  const finishBox = await finish.boundingBox()
  assert.ok(finishBox.y + finishBox.height <= head.y + head.height && finishBox.height >= 44, '„Beenden“ is in the head row, 44 px high')
  for (const name of ['Vorherige Seite', 'Nächste Seite']) assert.ok((await pageSwitch.getByRole('button', { name, exact: true }).boundingBox()).height >= 44, name + ' is 44 px')
  await pageSwitch.getByText('Seite 1 von 3', { exact: true }).waitFor({ state: 'attached' })
  assert.equal(await pageSwitch.getByRole('button', { name: 'Vorherige Seite', exact: true }).getAttribute('aria-disabled'), 'true')

  // The page switch in the head works like the page rail.
  await pageSwitch.getByRole('button', { name: 'Nächste Seite', exact: true }).click()
  await page.locator('.source-run-hit').filter({ hasText: 'Heading of part 2' }).waitFor()
  await pageSwitch.getByText('Seite 2 von 3', { exact: true }).waitFor({ state: 'attached' })
  // The card of a locked paragraph stands below it and is brought into view, without covering it.
  await pageSwitch.getByRole('button', { name: 'Nächste Seite', exact: true }).click()
  await pageSwitch.getByText('Seite 3 von 3', { exact: true }).waitFor({ state: 'attached' })
  const locked = page.locator('.source-block-locked').first()
  await locked.waitFor({ timeout: 15000 })
  await locked.locator('[role="button"]').first().click()
  const card = page.locator('.source-refuse-beside')
  await card.waitFor()
  await page.waitForTimeout(200)
  const para = await locked.locator('.source-block-outline').boundingBox(), cardBox = await card.boundingBox()
  assert.ok(cardBox.y >= para.y + para.height, `the card is below the paragraph: ${cardBox.y} ≥ ${para.y + para.height}`)
  assert.ok(cardBox.y + 44 <= (await tabBar(page).boundingBox()).y, 'the card is in view above the tab bar')
  await page.screenshot({ path: artifacts + '/phone-card.png' })
  await card.getByRole('button', { name: 'Hinweis schließen', exact: true }).click()
  for (const n of [2, 1]) await pageSwitch.getByRole('button', { name: 'Vorherige Seite', exact: true }).click()
  await page.locator('.source-run-hit').filter({ hasText: 'Heading of part 1' }).waitFor()

  // A heading opens at reading size (16 px for its 18 pt), not at its width (it used to reach over 200 %).
  const leftBefore = await scrollLeft()
  await openInline(page, 'Heading of part 1')
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent !== before, fitted)
  await stageSettled()
  const headingZoom = parseInt(await zoomLabel())
  assert.ok(headingZoom > parseInt(fitted) && headingZoom <= Math.floor(1600 / 18), `a heading of 18 pt zooms in up to reading size: ${fitted} → ${headingZoom} %`)
  // Typing a longer heading: it grows to the right, the view follows the caret.
  await inlineInput(page).focus()
  await page.keyboard.press('End')
  for (const word of ' with a much longer title than it had'.split(/(?= )/)) await page.keyboard.insertText(word)
  await page.waitForTimeout(150)
  const caretBox = await page.locator('.source-inline-caret').boundingBox(), viewBox = await scroller.boundingBox()
  assert.ok(caretBox && caretBox.x >= viewBox.x + 8 && caretBox.x <= viewBox.x + viewBox.width - 8, `the caret stays in view while typing: ${JSON.stringify(caretBox)}`)
  assert.ok(await scrollLeft() > leftBefore, 'the view followed the caret sideways')
  // T24.7: the room flag of the open heading is one line, in view and over no other text (it stood two lines below, over the next paragraph).
  const roomFlag = await page.locator('.source-flag').filter({ hasText: /Zeile|Platz/ }).first().evaluate(el => {
    const box = el.getBoundingClientRect(), view = el.closest('.source-scroller').getBoundingClientRect()
    const over = [...document.querySelectorAll('.source-run-hit')].filter(run => { const r = run.getBoundingClientRect(); return r.left < box.right && box.left < r.right && r.top < box.bottom && box.top < r.bottom }).map(run => run.textContent)
    return { text: el.textContent, height: box.height, place: el.dataset.place, inView: box.left >= view.left - 1 && box.right <= view.right + 1, over }
  })
  assert.ok(roomFlag.height <= 24 && roomFlag.place && roomFlag.inView && !roomFlag.over.length, `the room flag is one line in view over no text: ${JSON.stringify(roomFlag)}`)
  await page.screenshot({ path: artifacts + '/phone-heading.png' })
  // Back to the old text (nothing to check), then leave: zoom and sideways scroll are as before.
  await page.keyboard.press('ControlOrMeta+a')
  await page.keyboard.insertText('Heading of part 1')
  await page.keyboard.press('Escape')
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent === before, fitted)
  await stageSettled()
  await page.waitForTimeout(100)
  assert.equal(await scrollLeft(), leftBefore, 'no sideways offset after leaving the paragraph')

  // Opening a paragraph zooms to its width and keeps it on screen; the page rides into the new zoom.
  await watchMotion()
  await openInline(page, 'monthly rent')
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent !== before, fitted)
  await stageSettled()
  assert.deepEqual(await motions(), ['ride'], 'the page rides from the old zoom into the new one')
  const zoomedIn = await zoomLabel()
  assert.ok(parseInt(zoomedIn) > parseInt(fitted), `the paragraph zooms in: ${fitted} → ${zoomedIn}`)
  await page.waitForTimeout(100)
  let box = await frame()
  assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.width > 300, 'the paragraph fills the width and stays inside it: ' + JSON.stringify(box))
  assert.ok(box.y >= head.y + head.height, 'the paragraph is below the head: ' + box.y)
  assert.ok(box.y + box.height <= (await tabBar(page).boundingBox()).y, 'the paragraph is above the tab bar')

  // Turning the phone: the paragraph stays zoomed, fitted to the new width, and in view; turning back gives its phone zoom again.
  const inView = async () => {
    const frameBox = await frame(), viewBox = await scroller.boundingBox()
    return frameBox.x >= viewBox.x - 1 && frameBox.x + frameBox.width <= viewBox.x + viewBox.width + 1 && frameBox.y >= viewBox.y - 1 && frameBox.y + 20 <= viewBox.y + viewBox.height
  }
  await page.setViewportSize({ width: 844, height: 390 })
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent !== before, zoomedIn)
  await stageSettled()
  await page.waitForTimeout(300)
  const turned = parseInt(await zoomLabel())
  // The page alone would fit the new width, at most 100 %; the paragraph stays zoomed past that.
  const pageFit = await scroller.evaluate(el => { const style = getComputedStyle(el); return Math.min(100, Math.floor((el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)) / 595 * 100)) })
  assert.ok(turned > pageFit, `turned, the paragraph stays zoomed: ${turned} % (page fit ${pageFit} %)`)
  assert.ok(await inView(), 'turned, the paragraph is in view: ' + JSON.stringify(await frame()))
  await page.screenshot({ path: artifacts + '/phone-turned.png' })
  // With reduced motion the zoom only fades in.
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await watchMotion()
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent === before, zoomedIn)
  await stageSettled()
  await page.waitForTimeout(300)
  assert.deepEqual(await motions(), ['fade'], 'with reduced motion the zoom fades in instead of riding')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.ok(await inView(), 'turned back, the paragraph is in view at its phone zoom')

  // Too long: the sheet with the ways out says why, the paragraph stays above it, the head only names the lines.
  await setInlineText(page, 'The monthly rent is due on the third working day of each month and is paid to the landlord account. ' + 'More words that do not fit any more. '.repeat(5))
  await sourceWays(page).waitFor()
  await page.waitForFunction(() => /^Passt nicht · \d/.test(document.querySelector('#source-fit')?.textContent ?? ''))
  assert.doesNotMatch(await fit(page), /zu lang/, 'the head does not repeat the reason of the sheet')
  // The head counts the same lines as the sheet: needed minus room is what is too long.
  const [, needed, room] = /(\d+) Zeilen, Platz für (\d+)/.exec(await fit(page)).map(Number)
  const over = needed - room
  await sourceWays(page).getByText(`Der Text ist ${over === 1 ? 'eine Zeile' : `${over} Zeilen`} zu lang`).first().waitFor()
  await page.waitForTimeout(200)
  box = await frame()
  const sheet = await sourceWays(page).boundingBox()
  assert.ok(box.y + box.height <= sheet.y, `the paragraph stays above the sheet: ${box.y + box.height} ≤ ${sheet.y}`)
  assert.ok(box.y >= head.y + head.height, 'and below the head')
  await page.screenshot({ path: artifacts + '/phone-ways.png' })

  // Leaving gives the zoom back; the reason stands once, beside the paragraph.
  await inlineInput(page).focus(); await page.keyboard.press('Escape')
  await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent === before, fitted)
  const flag = page.locator('.source-flag[data-tone="bad"]').filter({ hasText: /^Offen · .*zu lang/ })
  await flag.waitFor()
  await stageSettled()
  await page.waitForTimeout(100)
  assert.equal(await scrollLeft(), leftBefore, 'no sideways offset after leaving the paragraph')
  // One line, inside the page, and clear of the next paragraph (at 62 % it used to cover it).
  const flagBox = await flag.boundingBox(), stageBox = await page.locator('.source-page-stage').boundingBox()
  assert.ok(flagBox.height <= 24, 'the flag is one line: ' + flagBox.height)
  assert.ok(flagBox.x >= stageBox.x && flagBox.x + flagBox.width <= stageBox.x + stageBox.width + 1, 'the flag stays on the page')
  const next = await page.locator('.source-block').filter({ has: page.locator('.source-run-hit', { hasText: 'Following paragraph' }) }).locator('.source-block-outline').boundingBox()
  assert.ok(!overlaps(flagBox, next), `the flag covers no neighbouring paragraph: ${JSON.stringify(flagBox)} / ${JSON.stringify(next)}`)
  assert.ok(!(await page.locator('body').innerText()).includes('Zuschnittgrenze'), 'everyday words, no „Zuschnittgrenze“')
  const foil = await openFoil(page)
  assert.doesNotMatch(await foil.locator('.foil-item[data-kind="draft"]').innerText(), /zu lang/, 'the foil names the paragraph, not the reason again')
  // The sheet takes the focus a frame after opening; Esc belongs to it from then on.
  await page.waitForFunction(() => document.querySelector('#foil-panel')?.contains(document.activeElement))
  await page.keyboard.press('Escape')
  await page.locator('#foil-panel').waitFor({ state: 'detached' }).catch(() => {})
  assert.equal(await discardOpenDialog(page).count(), 0, 'Esc only closes the foil sheet')

  // „Beenden“ asks about the open change and ends Text ändern.
  await finish.click()
  await discardOpenDialog(page).waitFor()
  await confirmDiscardOpen(page)
  await page.locator('.source-correction').waitFor({ state: 'detached' })
  assert.equal(await zoomLabel(), fitted, 'the document keeps the zoom from before')
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'no phone overflow')
  assert.deepEqual(errors, [])
  console.log('source text phone smoke passed')
} finally {
  await browser.close()
}
})
