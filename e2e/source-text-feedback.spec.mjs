// How „Text ändern“ answers: „Geprüft · passt“ fades in once when a change is taken over (with reduced motion only the fade),
// never while typing. On a phone the page switch ‹ n/m › carries a dot while other pages hold open paragraphs, and its name
// says so. After „Nachrücken übernehmen“ or „Enger setzen übernehmen“ the focus goes to the status line, which says what
// happened, with the app's focus ring; not to the page.
import { chooseTool, collectErrors, pageReady, pdfInput, previewBar, sourceWay, sourceWays } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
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

/** The phone's page switch: what it shows, whether it has the dot, and what a screen reader hears. */
const pageSwitch = page => page.locator('.source-page-count').evaluate(el => ({
  shown: el.querySelector('[aria-hidden="true"]').textContent,
  dot: !!el.querySelector('.source-page-open') && getComputedStyle(el.querySelector('.source-page-open')).display !== 'none',
  said: el.querySelector('.visually-hidden').textContent,
}))

async function pageSwitchShowsOpenPages(browser, errors, baseURL) {
  const { context, page } = await open(browser, errors, baseURL, { width: 390, height: 844, touch: true })
  assert.deepEqual(await pageSwitch(page), { shown: '1/2', dot: false, said: 'Seite 1 von 2' }, 'nothing open: no dot')
  // A paragraph on page 1 that does not fit is left: it stays open (changed, not taken over).
  await openInline(page, 'This paragraph')
  await setInlineText(page, [first, first, first, first].join(' '))
  await page.locator('#source-fit, .source-ways').first().waitFor()
  await inlineInput(page).focus()
  await page.keyboard.press('Escape')
  await page.locator('.source-flag[data-tone="bad"]').filter({ hasText: /^Offen · / }).waitFor({ state: 'attached' })
  assert.equal((await pageSwitch(page)).dot, false, 'the open paragraph is on the page shown: no dot')
  await page.getByRole('button', { name: 'Nächste Seite', exact: true }).tap()
  await page.waitForFunction(() => document.querySelector('.source-page-count [aria-hidden="true"]')?.textContent === '2/2')
  const elsewhere = await pageSwitch(page)
  assert.deepEqual(elsewhere, { shown: '2/2', dot: true, said: 'Seite 2 von 2, auf anderen Seiten sind noch Absätze offen' }, 'page 2: the dot, and the words for it')
  await page.locator('.source-page-switch').screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/source-text-feedback'}/page-switch-open.png` })
  await page.getByRole('button', { name: 'Vorherige Seite', exact: true }).tap()
  await page.waitForFunction(() => document.querySelector('.source-page-count [aria-hidden="true"]')?.textContent === '1/2')
  assert.deepEqual(await pageSwitch(page), { shown: '1/2', dot: false, said: 'Seite 1 von 2' }, 'back on page 1 nothing is open elsewhere')
  await context.close()
  return elsewhere
}

/** Takes a way out by keyboard and returns where the focus is and how it is drawn, while checking and once checked. */
async function wayTakenFocus(browser, errors, baseURL, way, confirm, text) {
  const { context, page } = await open(browser, errors, baseURL)
  await openInline(page, 'This paragraph')
  if (typeof text === 'string') await setInlineText(page, text)
  else {
    // Just too long: words are added until it no longer fits, so setting it a little tighter can make it fit.
    await setInlineText(page, text.start)
    while (!/^Passt nicht/.test(await page.locator('#source-fit').innerText())) await page.keyboard.type(' more')
  }
  await sourceWays(page).waitFor()
  const offer = sourceWay(page, way)
  assert.notEqual(await offer.getAttribute('aria-disabled'), 'true', `${way} is offered`)
  await offer.focus()
  await page.keyboard.press('Enter')
  await previewBar(page).waitFor()
  await previewBar(page).getByRole('button', { name: confirm, exact: true }).focus()
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => document.activeElement?.classList.contains('source-status'))
  const focused = () => page.evaluate(() => {
    const element = document.activeElement, style = getComputedStyle(element)
    const focus = getComputedStyle(document.querySelector('.source-correction')).getPropertyValue('--focus').trim()
    return { role: element.getAttribute('role'), text: element.textContent, ring: style.outlineStyle === 'solid' && style.outlineWidth === '2px', focus, color: style.outlineColor, visible: element.getClientRects().length > 0 }
  })
  const checking = await focused()
  await checked(page)
  const done = await focused()
  assert.ok(checking.role === 'status' && checking.visible && checking.ring, `${confirm}: the focus is on the status line, with a ring (${JSON.stringify(checking)})`)
  assert.match(done.text, /^Geprüft · passt/, `${confirm}: the status line says what happened, still focused (${JSON.stringify(done)})`)
  assert.equal(await page.evaluate(() => document.activeElement === document.body), false, 'not on the page body')
  // Tab goes on from there, the line itself is not in the Tab order.
  assert.equal(await page.locator('.source-status').getAttribute('tabindex'), '-1')
  await page.locator('.source-head').screenshot({ path: `${process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/source-text-feedback'}/focus-${way.split(' ')[1]}.png` })
  await context.close()
  return { checking: checking.text, done: done.text }
}

test('source-text-feedback', async ({ launchBrowser, baseURL }) => {
  mkdirSync(process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/source-text-feedback', { recursive: true })
  const browser = await launchBrowser()
  const errors = []
  const results = {}
  try {
    results.checked = await checkedFadesInOnce(browser, errors, baseURL, 'no-preference')
    results.checkedReduced = await checkedFadesInOnce(browser, errors, baseURL, 'reduce')
    results.pageSwitch = await pageSwitchShowsOpenPages(browser, errors, baseURL)
    results.push = await wayTakenFocus(browser, errors, baseURL, 'Absätze darunter nachrücken', 'Nachrücken übernehmen', [first, first, first].join(' '))
    results.tighten = await wayTakenFocus(browser, errors, baseURL, 'Etwas enger setzen', 'Enger setzen übernehmen', { start: [first, first].join(' ') })
    assert.deepEqual(errors, [])
    console.log(`PASS source-text-feedback ${JSON.stringify(results)}`)
  } finally {
    await browser.close()
  }
})
