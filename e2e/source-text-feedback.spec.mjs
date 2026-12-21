// How „Text ändern“ answers: „Geprüft · passt“ fades in once when a change is taken over (with reduced motion only the fade),
// never while typing.
import { chooseTool, collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { checked, inlineInput, openInline, setInlineText } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const first = 'This paragraph contains several short words that can flow naturally through the existing lines without moving the following paragraph.'

async function twoPages() {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const measure = text => [...text].reduce((sum, c) => sum + font.widthOfTextAtSize(c, 12), 0)
  const lines = []; let line = ''
  for (const word of first.split(' ')) { const next = line ? line + ' ' + word : word; if (measure(next) > 220) { lines.push(line); line = word } else line = next }
  lines.push(line)
  for (let n = 1; n <= 2; n++) {
    const sheet = doc.addPage([595, 842])
    sheet.drawText(lines.join('\n'), { x: 50, y: 700, size: 12, font, lineHeight: 20 })
    sheet.drawText(`Following paragraph on page ${n} stays here.`, { x: 50, y: 540, font, size: 12 })
  }
  return Buffer.from(await doc.save())
}

async function open(browser, errors, baseURL, { width = 1440, height = 1000, touch = false, reducedMotion = 'no-preference' } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch, reducedMotion })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles({ name: 'antwort.pdf', mimeType: 'application/pdf', buffer: await twoPages() })
  await pageReady(page)
  await chooseTool(page, 'Text ändern', touch ? 'tap' : 'click')
  await page.locator('.source-block-outline').first().waitFor()
  return { context, page }
}

/** From now on, every element that starts coming in (`data-appear`), with its motion and its keyframes. */
const watchAppear = page => page.evaluate(() => {
  const seen = window.appearLog = []
  new MutationObserver(records => {
    for (const record of records) {
      const element = record.target
      if (!(element instanceof HTMLElement) || !element.dataset.appear) continue
      const frames = element.getAnimations().flatMap(animation => animation.effect?.getKeyframes?.() ?? [])
      seen.push({ what: element.classList.contains('source-status') ? 'status' : element.classList.contains('source-flag-checked') ? 'flag' : element.className, motion: element.dataset.appear, moves: frames.some(frame => frame.transform && frame.transform !== 'none'), fades: frames.some(frame => Number(frame.opacity) === 0) })
    }
  }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-appear'] })
})
const appeared = page => page.evaluate(() => window.appearLog)

async function checkedFadesInOnce(browser, errors, baseURL, reducedMotion) {
  const { context, page } = await open(browser, errors, baseURL, { reducedMotion })
  await watchAppear(page)
  await openInline(page, 'This paragraph')
  await setInlineText(page, 'This paragraph contains short words.')
  assert.deepEqual(await appeared(page), [], 'typing brings nothing in')
  await inlineInput(page).focus()
  await page.keyboard.press('Escape')
  await checked(page)
  await page.locator('.source-flag-checked').waitFor()
  await page.waitForTimeout(600)
  const once = await appeared(page)
  const motion = reducedMotion === 'reduce' ? 'fade' : 'rise'
  assert.deepEqual(once.map(item => item.what).sort(), ['flag', 'status'], `„Geprüft · passt“ comes in once in the head and at the paragraph (${JSON.stringify(once)})`)
  assert.ok(once.every(item => item.motion === motion && item.fades && item.moves === (motion === 'rise')), `${reducedMotion}: ${motion === 'rise' ? 'a fade with a short rise' : 'only the fade'} (${JSON.stringify(once)})`)
  // Typing in another paragraph says nothing new: nothing comes in, key by key.
  await openInline(page, 'Following paragraph on page 1')
  await page.keyboard.press('End')
  await page.keyboard.type(' Typed key by key.')
  await page.waitForTimeout(400)
  assert.equal((await appeared(page)).length, once.length, 'typing brings nothing in')
  await context.close()
  return once
}

test('source-text-feedback', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const errors = []
  const results = {}
  try {
    results.checked = await checkedFadesInOnce(browser, errors, baseURL, 'no-preference')
    results.checkedReduced = await checkedFadesInOnce(browser, errors, baseURL, 'reduce')
    assert.deepEqual(errors, [])
    console.log(`PASS source-text-feedback ${JSON.stringify(results)}`)
  } finally {
    await browser.close()
  }
})
