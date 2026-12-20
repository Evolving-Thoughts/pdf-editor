// T26.7: the foil on narrow widths. Where the column beside the page has no room (768 with the panel, 1280 with the panel,
// phones), the notes stand in a strip under the page: number and first line in pin order, a tap opens the pin, the pin lights
// up its row and the row its pin. At 1280 opening the panel no longer moves the page (also not during the panel's slide).
// A page with more notes than the column holds beside it uses the strip too, so no note runs past the page into the next.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/note-strip-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, frameDrawn, pageReady, pdfInput, returnToSelection, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('note-strip', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/note-strip-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const sheet = doc.addPage([595, 842])
sheet.drawText('Mietvertrag', { x: 70, y: 760, size: 20, font: bold })
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich. Dazu kommen Vorauszahlungen auf die\nBetriebskosten von 180 Euro.', { x: 70, y: 700, size: 11, font, lineHeight: 16 })
sheet.drawText('Die Mieterin leistet eine Kaution in Höhe von drei Nettokaltmieten.', { x: 70, y: 600, size: 11, font })
doc.addPage([595, 842])
const input = Buffer.from(await doc.save())

const errors = []
const browser = await launchBrowser()
const firstPage = page => page.locator('.pages .page').first()
const rows = page => page.locator('.pages .page-slot').first().locator('.note-strip-row')
const panelOpen = page => page.locator('#foil-panel:not([data-collapsed])').count()

async function open(view) {
  const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  collectErrors(page, errors)
  await page.goto(base)
  await page.evaluate(() => localStorage.removeItem('pdf-editor.foilPanel'))
  await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await page.waitForTimeout(400)
  return { context, page }
}

/** Comments at page points (y upwards); `act` is click or tap. */
async function comment(page, notes, act) {
  for (const [x, y, text] of notes) {
    await chooseTool(page, 'Kommentieren', act)
    const box = await firstPage(page).boundingBox(), k = box.width / 595
    await page.mouse.click(box.x + x * k, box.y + (842 - y) * k)
    await page.getByRole('textbox', { name: 'Kommentartext' }).fill(text)
    await page.getByRole('button', { name: 'Fertig', exact: true })[act]()
    await page.keyboard.press('Escape')
  }
  await returnToSelection(page)
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
}

const NOTES = [[160, 704, 'Grundmiete 850 Euro prüfen'], [300, 604, 'Kaution: drei oder zwei?'], [380, 420, 'Unterschrift fehlt']]

/** The strip: under the page, before the next page, the rows in pin order with number and first line, none on the text. */
async function checkStrip(page, label, count) {
  const shape = await page.evaluate(() => {
    const slot = document.querySelector('.pages .page-slot'), sheet = slot.querySelector('.page').getBoundingClientRect()
    const strip = slot.querySelector('.note-strip').getBoundingClientRect(), next = document.querySelectorAll('.pages .page-slot')[1].getBoundingClientRect()
    return { sheetBottom: sheet.bottom, top: strip.top, bottom: strip.bottom, nextTop: next.top, column: document.querySelectorAll('.margin-note').length,
      hidden: slot.querySelector('.note-strip').getAttribute('aria-hidden') }
  })
  assert.ok(shape.top > shape.sheetBottom + 6, `${label}: the strip stands under the page and its foil edge ${JSON.stringify(shape)}`)
  assert.ok(shape.bottom <= shape.nextTop - 8, `${label}: the strip ends before the next page ${JSON.stringify(shape)}`)
  assert.equal(shape.column, 0, `${label}: no column beside the page`)
  assert.equal(shape.hidden, 'true', `${label}: screen readers get the notes from the pins`)
  const texts = await rows(page).evaluateAll(els => els.map(el => el.textContent))
  assert.deepEqual(texts, NOTES.slice(0, count).map(([, , text], i) => `${i + 1}${text}`), `${label}: number and first line in pin order`)
}

/** A tap on a row opens its pin; the opened pin and its row light up. */
async function checkOpen(page, label, act) {
  await page.locator('.pages').evaluate(el => { el.scrollTop = el.scrollHeight })
  await rows(page).nth(1)[act]()
  await page.getByRole('toolbar', { name: 'Kommentar 2', exact: true }).waitFor()
  assert.equal(await page.getByRole('textbox', { name: 'Kommentartext' }).inputValue(), 'Kaution: drei oder zwei?', `${label}: the tap opened pin 2`)
  const pin = page.locator(`.pages .comment-pin[data-comment-id="${await rows(page).nth(1).getAttribute('data-comment-id')}"]`)
  const inView = await pin.evaluate(el => { const r = el.getBoundingClientRect(), view = el.closest('.pages').getBoundingClientRect(); return r.top >= view.top + 24 && r.bottom <= view.bottom - 24 })
  assert.ok(inView, `${label}: the opened pin is in view`)
  assert.notEqual(await rows(page).nth(1).getAttribute('data-selected'), null, `${label}: the opened pin lights up its row`)
  await page.keyboard.press('Escape')
}

try {
  // 768 with the panel: the strip, tap, pointer on the pin and on the row.
  {
    const { context, page } = await open({ width: 768, height: 1000 })
    if (!(await panelOpen(page))) await page.getByRole('button', { name: /^Auf der Folie:/ }).first().click()
    await page.waitForTimeout(500)
    await comment(page, NOTES, 'click')
    await checkStrip(page, '768+panel', 3)
    const pin = await page.locator('.pages .comment-pin').first().boundingBox()
    await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2)
    await page.waitForFunction(() => document.querySelector('.note-strip-row')?.hasAttribute('data-linked'))
    await page.mouse.move(1, 1)
    await page.waitForFunction(() => !document.querySelector('.note-strip-row')?.hasAttribute('data-linked'))
    await rows(page).nth(2).hover()
    const third = await rows(page).nth(2).getAttribute('data-comment-id')
    await page.waitForFunction(id => document.querySelector(`.comment-pin[data-comment-id="${id}"]`)?.hasAttribute('data-linked'), third)
    // Focus on a pin lights up its row too.
    await page.locator('.pages .comment-pin').first().focus()
    await page.waitForFunction(() => document.querySelector('.note-strip-row')?.hasAttribute('data-linked'))
    await page.keyboard.press('Escape')
    await page.mouse.move(1, 1)
    await checkOpen(page, '768+panel', 'click')
    await page.screenshot({ path: `${artifacts}/768-strip.png` })
    console.log('PASS 768+panel: notes in the strip, a click opens the pin, pin and row light up together')
    await context.close()
  }

  // Phone: touch rows of 44 px, a tap opens the pin.
  {
    const { context, page } = await open({ width: 390, height: 844, phone: true })
    await comment(page, NOTES, 'tap')
    await checkStrip(page, '390', 3)
    const heights = await rows(page).evaluateAll(els => els.map(el => el.getBoundingClientRect().height))
    assert.ok(heights.every(h => h >= 43.5), `390: each row is 44 px to tap (${heights})`)
    await checkOpen(page, '390', 'tap')
    await page.screenshot({ path: `${artifacts}/390-strip.png` })
    console.log('PASS 390: notes in the strip, 44 px rows, a tap opens the pin')
    await context.close()
  }

  // 1280: opening the panel leaves the page where it is, also while the panel slides; the notes go to the strip.
  {
    const { context, page } = await open({ width: 1280, height: 860 })
    assert.equal(await panelOpen(page), 0, '1280 starts with the panel closed')
    await comment(page, NOTES.slice(0, 2), 'click')
    assert.equal(await page.locator('.margin-note').count(), 2, '1280 without the panel: notes in the column')
    const before = await firstPage(page).evaluate(el => el.getBoundingClientRect().left)
    // Measured after each frame was drawn (a task after the frame), as it was painted.
    const slide = selector => page.evaluate(button => new Promise(resolve => {
      const sheet = document.querySelector('.pages .page'), seen = []
      const sample = () => { seen.push(sheet.getBoundingClientRect().left); if (seen.length < 30) requestAnimationFrame(() => setTimeout(sample)); else resolve(seen) }
      document.querySelector(button).click()
      requestAnimationFrame(() => setTimeout(sample))
    }), selector)
    const lefts = await slide('.foil-expand')
    await frameDrawn(page)
    const after = await firstPage(page).evaluate(el => el.getBoundingClientRect().left)
    assert.ok(Math.abs(after - before) <= 1, `1280: the open panel does not move the page (${before} → ${after})`)
    const moved = lefts.map(left => Math.abs(left - before))
    assert.ok(Math.max(...moved) <= 2, `1280: the page stands still while the panel slides (${moved.map(m => m.toFixed(1))})`)
    await checkStrip(page, '1280+panel', 2)
    await page.screenshot({ path: `${artifacts}/1280-panel.png` })
    // Closing: the page stands still again, the column comes back.
    const closing = (await slide('.foil-collapse')).map(left => Math.abs(left - before))
    assert.ok(Math.max(...closing) <= 2, `1280: the page stands still while the panel closes (${closing.map(m => m.toFixed(1))})`)
    await page.waitForFunction(() => document.querySelectorAll('.margin-note').length === 2 && !document.querySelector('.note-strip'))
    console.log(`PASS 1280: the panel opens and closes without moving the page (max ${Math.max(...moved, ...closing).toFixed(1)} px while sliding), notes in the strip, closed in the column`)
    await context.close()
  }

  // 1440 zoomed out: more notes than the column holds beside the page go to the strip, never past the page.
  {
    const { context, page } = await open({ width: 1440, height: 900 })
    const zoomOut = topBar(page).getByRole('button', { name: 'Verkleinern', exact: true })
    await zoomOut.click(); await zoomOut.click()
    await page.waitForFunction(() => /50 %/.test(document.querySelector('.toolbar')?.textContent ?? ''))
    await pageReady(page)
    const many = Array.from({ length: 16 }, (_, i) => [90 + (i % 4) * 120, 520 - Math.floor(i / 4) * 110, `Notiz ${i + 1}`])
    await comment(page, many.slice(0, 15), 'click')
    assert.equal(await page.locator('.margin-note').count(), 15, '1440 at 50 %: 15 notes still fit beside the page')
    const column = await page.evaluate(() => {
      const notes = [...document.querySelectorAll('.margin-note')].map(el => el.getBoundingClientRect()), sheet = document.querySelector('.pages .page').getBoundingClientRect()
      return { top: Math.min(...notes.map(n => n.top)), bottom: Math.max(...notes.map(n => n.bottom)), sheetTop: sheet.top, sheetBottom: sheet.bottom }
    })
    assert.ok(column.top >= column.sheetTop - 0.5 && column.bottom <= column.sheetBottom + 0.5, `the column stays beside the page ${JSON.stringify(column)}`)
    await comment(page, many.slice(15), 'click')
    await page.waitForFunction(() => !document.querySelector('.margin-note') && document.querySelectorAll('.note-strip-row').length === 16)
    const strip = await page.evaluate(() => {
      const box = document.querySelector('.note-strip').getBoundingClientRect(), next = document.querySelectorAll('.pages .page-slot')[1].getBoundingClientRect()
      return { bottom: box.bottom, nextTop: next.top }
    })
    assert.ok(strip.bottom <= strip.nextTop - 8, `16 notes: the strip ends before the next page ${JSON.stringify(strip)}`)
    await page.screenshot({ path: `${artifacts}/1440-many.png` })
    console.log('PASS 1440 at 50 %: 15 notes beside the page, the 16th moves all of them into the strip, nothing runs into the next page')
    await context.close()
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
})
