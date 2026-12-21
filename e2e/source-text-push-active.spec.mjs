// qa: dev-server (test hooks, /src modules or page.route)
// The open paragraph moves down with a push that another paragraph's check takes over: its identity changes with it. Until the
// new analysis of the page arrives, its editor stays open where it was, keeps the focus, the caret and every key typed; then it
// carries on in the same editor. The test holds the analysis worker's replies from the moment the check passed, so the gap
// is there every time.
import { chooseTool, collectErrors, pageReady, pdfInput, previewBar, sourceWay, sourceWays } from './browser-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { caret, checked, inlineInput, openInline, setInlineText } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('source-text-push-active', async ({ launchBrowser, baseURL }) => {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  const first = 'This paragraph contains several short words that can flow naturally through the existing lines without moving the following paragraph.'
  const measure = text => [...text].reduce((sum, c) => sum + font.widthOfTextAtSize(c, 12), 0)
  const lines = []; let line = ''
  for (const word of first.split(' ')) { const next = line ? line + ' ' + word : word; if (measure(next) > 220) { lines.push(line); line = word } else line = next }
  lines.push(line)
  doc.addPage([595, 842]).drawText(lines.join('\n'), { x: 50, y: 700, size: 12, font, lineHeight: 20 })
  doc.getPages()[0].drawText('Following paragraph stays here.', { x: 50, y: 540, font, size: 12 })
  const input = Buffer.from(await doc.save())
  const browser = await launchBrowser()
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })
  const errors = []; collectErrors(page, errors)
  // Replies of the text-analysis worker wait while `__holdAnalysis` is on; `__releaseAnalysis()` delivers them.
  await page.addInitScript(() => {
    const own = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage'), held = []
    window.__holdAnalysis = false
    Object.defineProperty(Worker.prototype, 'onmessage', {
      configurable: true,
      get() { return own.get.call(this) },
      set(handler) {
        own.set.call(this, typeof handler !== 'function' ? handler : function (event) {
          if (!window.__holdAnalysis) return handler.call(this, event)
          held.push(() => handler.call(this, event))
        })
      },
    })
    window.__releaseAnalysis = () => { window.__holdAnalysis = false; for (const send of held.splice(0)) send() }
    window.__holdWhenChecked = () => {
      const seen = new MutationObserver(() => {
        if (!/^Geprüft · passt/.test(document.querySelector('.source-correction .source-status')?.textContent ?? '')) return
        seen.disconnect()
        window.__holdAnalysis = true
      })
      seen.observe(document.body, { subtree: true, childList: true, characterData: true })
    }
  })
  try {
    await page.goto(baseURL)
    await pdfInput(page).setInputFiles({ name: 'push.pdf', mimeType: 'application/pdf', buffer: input })
    await pageReady(page)
    await chooseTool(page, 'Text ändern')
    await page.locator('.source-block-outline').first().waitFor()
    await openInline(page, 'This paragraph')
    await setInlineText(page, [first, first, first].join(' '))
    await sourceWays(page).waitFor()
    await sourceWay(page, 'Absätze darunter nachrücken').click()
    await previewBar(page).waitFor()
    await page.evaluate(() => window.__holdWhenChecked())
    await previewBar(page).getByRole('button', { name: 'Nachrücken übernehmen', exact: true }).click()
    // While the check runs, the paragraph that will move is opened from the keyboard and typed into.
    await page.getByRole('button', { name: 'Zeile auswählen: Following paragraph stays here.' }).focus()
    await page.keyboard.press('Enter')
    await inlineInput(page).waitFor()
    await page.waitForFunction(() => document.activeElement?.classList.contains('source-inline-input'))
    await page.keyboard.press('End')
    await page.keyboard.type(' A')
    await page.waitForFunction(() => window.__holdAnalysis)
    // Taken over, the page waits for its new analysis: the moved paragraph keeps its editor, the focus and the caret.
    assert.equal(await page.locator('.source-inline:not(.source-inline-passive)').count(), 1, 'the open paragraph keeps its editor')
    assert.ok(await page.evaluate(() => document.activeElement?.classList.contains('source-inline-input')), 'the focus stays in the paragraph')
    assert.equal(await inlineInput(page).inputValue(), 'Following paragraph stays here. A')
    await page.keyboard.type('B')
    assert.equal(await inlineInput(page).inputValue(), 'Following paragraph stays here. AB', 'a key typed meanwhile lands in the paragraph')
    assert.deepEqual(await caret(page), [34, 34])
    const editor = await page.locator('.source-inline-input').elementHandle()
    await page.evaluate(() => window.__releaseAnalysis())
    await checked(page)
    await page.locator('.source-selection-layer[data-analysis-state="ready"]').waitFor()
    // The new analysis knows the paragraph at its new place: the same editor carries on.
    assert.ok(await editor.evaluate(el => el.isConnected && el === document.activeElement), 'the same editor, still focused')
    assert.equal(await inlineInput(page).inputValue(), 'Following paragraph stays here. AB')
    assert.deepEqual(await caret(page), [34, 34])
    await page.keyboard.type('C')
    assert.equal(await inlineInput(page).inputValue(), 'Following paragraph stays here. ABC')
    assert.deepEqual(errors, [])
    console.log('PASS the moved open paragraph keeps editor, focus, caret and keys while the page is analysed again.')
  } finally {
    await browser.close()
  }
})
