// T26.6: comment pins. A pin set on a word moves to the word's edge (its point stays, marked by a dot) and covers no word;
// pins never lie on each other – neither when set on one nor when dragged onto one; „Neuer Kommentar daneben“ in the note
// sets a pin right below with a gap, by pointer and by keyboard; pointer or focus on a pin lights up its note in the column
// and the other way round. At 1440 (notes in the column), 768 and on a phone (touch, only the pins). T27.2: in a dense
// paragraph of long lines too, no pin covers a word.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/comment-pins-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageReady, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('comment-pins', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/comment-pins-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const sheet = doc.addPage([595, 842])
sheet.drawText('Mietvertrag', { x: 70, y: 760, size: 20, font: bold })
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich. Dazu kommen Vorauszahlungen auf die\nBetriebskosten von 180 Euro. Die Miete ist bis zum dritten Werktag zu zahlen auf\ndas Konto bei der Sparkasse.', { x: 70, y: 700, size: 11, font, lineHeight: 16 })
// T27.2: a dense paragraph of long lines (16 pt apart), where nothing near a word is free.
const dense = 'Zwischen Anna Weber (Vermieterin) und Lena Hoffmann (Mieterin) wird ein Mietvertrag geschlossen.'
for (let n = 0; n < 6; n++) sheet.drawText(dense, { x: 60, y: 620 - n * 16, size: 11, font })
const input = Buffer.from(await doc.save())
// Inside „Grundmiete“, in page points (y upwards).
const onWord = { x: 70 + font.widthOfTextAtSize('Die ', 11) + 12, y: 704 }

const errors = []
const browser = await launchBrowser()
const pins = page => page.locator('.pages .comment-pin')
const pinNamed = (page, text) => page.locator('.pages').getByRole('button', { name: new RegExp(`^Kommentar [0-9]+: ${text}$`) })
const note = page => page.getByRole('textbox', { name: 'Kommentartext', exact: true })
const sheetBox = page => page.locator('.pages .page').first().boundingBox()
const toScreen = (box, point) => [box.x + point.x * box.width / 595, box.y + (842 - point.y) * box.width / 595]
const pinBoxes = page => pins(page).evaluateAll(els => els.map(el => { const r = el.getBoundingClientRect(); return { id: el.dataset.commentId, left: r.left, top: r.top, right: r.right, bottom: r.bottom, name: el.getAttribute('aria-label') } }))
const meets = (a, b, slack = 0.5) => a.left < b.right - slack && b.left < a.right - slack && a.top < b.bottom - slack && b.top < a.bottom - slack
function assertApart(boxes, label) {
  boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => assert.ok(!meets(a, b), `${label}: „${a.name}“ and „${b.name}“ lie on each other ${JSON.stringify([a, b])}`)))
}
/** The words of the page's text layer, as drawn. */
const wordBoxes = page => page.evaluate(() => {
  const boxes = []
  for (const span of document.querySelectorAll('.pages .textLayer span')) {
    for (const node of span.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue
      for (const match of node.textContent.matchAll(/\S+/g)) {
        const range = document.createRange()
        range.setStart(node, match.index)
        range.setEnd(node, match.index + match[0].length)
        const r = range.getBoundingClientRect()
        if (r.width > 0 && r.height > 0) boxes.push({ word: match[0], left: r.left, top: r.top, right: r.right, bottom: r.bottom })
      }
    }
  }
  return boxes
})
async function setComment(page, view, at, text) {
  await chooseTool(page, 'Kommentieren', view.act)
  await page.mouse.click(at[0], at[1])
  await note(page).fill(text)
  await page.getByRole('button', { name: 'Fertig', exact: true })[view.act]()
  await page.keyboard.press('Escape')
  await page.waitForTimeout(150)
}

const views = [
  { name: '1440', width: 1440, height: 900, act: 'click', column: true },
  { name: '768', width: 768, height: 1000, act: 'click', column: false },
  { name: '390', width: 390, height: 844, phone: true, act: 'tap', column: false },
]
try {
  for (const view of views) {
    const context = await browser.newContext({ viewport: { width: view.width, height: view.height }, ...(view.phone ? { isMobile: true, hasTouch: true } : {}) })
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    collectErrors(page, errors)
    await page.goto(base)
    await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
    await pageReady(page)
    await page.waitForTimeout(500)

    // 1. Set on a word: the pin moves to the word's edge, a dot marks the point, no word is covered.
    const clicked = toScreen(await sheetBox(page), onWord)
    await setComment(page, view, clicked, 'Grundmiete prüfen')
    const first = pins(page).first()
    await page.waitForFunction(() => document.querySelector('.pages .comment-pin')?.hasAttribute('data-beside'), null, { timeout: 5000 })
      .catch(() => assert.fail(`${view.name}: the pin set on „Grundmiete“ did not move off the word`))
    const dot = await page.locator('.comment-anchor circle').first().boundingBox()
    assert.ok(Math.abs(dot.x + dot.width / 2 - clicked[0]) < 2.5 && Math.abs(dot.y + dot.height / 2 - clicked[1]) < 2.5, `${view.name}: the dot marks the point that was clicked ${JSON.stringify({ dot, clicked })}`)
    const pinBox = await first.boundingBox()
    assert.ok(Math.hypot(pinBox.x - clicked[0], pinBox.y - clicked[1]) < 160, `${view.name}: the pin stays near its word`)
    assert.equal(await page.getByRole('button', { name: 'Kommentar 1: Grundmiete prüfen' }).count(), 1, `${view.name}: the pin keeps its name`)

    // 2. Set right on another pin (the critique: pin 3 over pin 2): it moves aside by the pin size.
    const free = toScreen(await sheetBox(page), { x: 300, y: 400 })
    await setComment(page, view, free, 'Zweiter')
    const second = (await pinBoxes(page)).find(box => box.name.includes('Zweiter'))
    // Just outside the pin's target (24 px, on touch 44 px around it), so the new pin still overlaps it.
    const outside = view.phone ? 14 : 6
    await setComment(page, view, [second.left - outside, second.top - outside], 'Dritter')
    assert.equal(await pins(page).count(), 3, `${view.name}: three pins`)
    assertApart(await pinBoxes(page), `${view.name}, set`)

    // 3. Dragged onto another pin: it moves aside too.
    await chooseTool(page, 'Kommentieren', view.act)
    const boxes = await pinBoxes(page)
    const third = boxes.find(box => box.name.includes('Dritter')), target = boxes.find(box => box.name.includes('Zweiter'))
    await page.mouse.move((third.left + third.right) / 2, (third.top + third.bottom) / 2)
    await page.mouse.down()
    await page.mouse.move((target.left + target.right) / 2 + 2, (target.top + target.bottom) / 2 + 1, { steps: 8 })
    await page.mouse.up()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    const dragged = await pinBoxes(page)
    assertApart(dragged, `${view.name}, dragged`)
    const thirdNow = dragged.find(box => box.name.includes('Dritter'))
    assert.ok(Math.hypot(thirdNow.left - target.left, thirdNow.top - target.top) < 60, `${view.name}: the dragged pin stays next to where it was dropped`)

    // 4. „Neuer Kommentar daneben“: right below with a gap, the new note open for typing.
    await pinNamed(page, 'Zweiter')[view.act]()
    await note(page).waitFor()
    await page.getByRole('button', { name: 'Neuer Kommentar daneben', exact: true })[view.act]()
    await page.waitForTimeout(200)
    assert.equal(await pins(page).count(), 4, `${view.name}: „Neuer Kommentar daneben“ set a pin`)
    assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Kommentartext', `${view.name}: the focus is in the new note`)
    assert.equal(await note(page).inputValue(), '', `${view.name}: the new note is empty`)
    const opened = await page.locator('.pages .comment-pin[aria-expanded="true"]').boundingBox()
    const from = (await pinBoxes(page)).find(box => box.name.includes('Zweiter'))
    assert.ok(opened.x > from.right && opened.y > from.bottom, `${view.name}: the new pin stands right below ${JSON.stringify({ opened, from })}`)
    await page.keyboard.type('Vierter')
    await page.getByRole('button', { name: 'Fertig', exact: true })[view.act]()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(150)
    assertApart(await pinBoxes(page), `${view.name}, beside`)
    await page.screenshot({ path: `${artifacts}/${view.name}-pins.png` })

    if (!view.phone) {
      // By keyboard: pin → note → „Neuer Kommentar daneben“ → Enter; Esc on the empty note takes it away again.
      await pinNamed(page, 'Vierter').focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), 'Neuer Kommentar daneben', `${view.name}: the button follows the note`)
      await page.keyboard.press('Enter')
      await page.waitForTimeout(200)
      assert.equal(await pins(page).count(), 5, `${view.name}: Enter set a pin beside`)
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Kommentartext', `${view.name}: by keyboard too the focus is in the new note`)
      assertApart(await pinBoxes(page), `${view.name}, beside by keyboard`)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(150)
      assert.equal(await pins(page).count(), 4, `${view.name}: the empty note is no comment`)
    }

    // T27.2: set mid-line in the dense paragraph, on neighbouring lines: the pins move beside the lines or between them.
    await setComment(page, view, toScreen(await sheetBox(page), { x: 300, y: 620 - 2 * 16 + 4 }), 'Dicht eins')
    await setComment(page, view, toScreen(await sheetBox(page), { x: 340, y: 620 - 3 * 16 + 4 }), 'Dicht zwei')
    assert.equal(await pins(page).count(), 6, `${view.name}: two more pins in the dense paragraph`)

    // 5. No pin covers a word (the text layer belongs to the select tool).
    await returnToSelection(page)
    await page.locator('.pages .textLayer span').first().waitFor()
    await page.waitForTimeout(200)
    const words = await wordBoxes(page)
    assert.ok(words.length > 20, `${view.name}: the words are measured`)
    const covered = (await pinBoxes(page)).flatMap(pin => words.filter(word => meets(pin, word, 1)).map(word => `${pin.name} → ${word.word}`))
    assert.deepEqual(covered, [], `${view.name}: no pin covers a word`)
    assertApart(await pinBoxes(page), `${view.name}, select tool`)

    // 6. Pin and note light up together (with the column).
    if (view.column) {
      const id = (await pinBoxes(page)).find(box => box.name.includes('Zweiter')).id
      const marginNote = page.locator(`.margin-note[data-comment-id="${id}"]`), pin = page.locator(`.comment-pin[data-comment-id="${id}"]`)
      const pinNow = await pin.boundingBox()
      await page.mouse.move(pinNow.x + pinNow.width / 2, pinNow.y + pinNow.height / 2)
      await page.waitForTimeout(100)
      assert.equal(await marginNote.getAttribute('data-linked'), 'true', `${view.name}: hovering the pin lights up its note`)
      await page.mouse.move(5, view.height - 5)
      await page.waitForTimeout(100)
      assert.equal(await marginNote.getAttribute('data-linked'), null, `${view.name}: leaving the pin ends it`)
      const noteBox = await marginNote.boundingBox()
      await page.mouse.move(noteBox.x + noteBox.width / 2, noteBox.y + noteBox.height / 2)
      await page.waitForTimeout(100)
      assert.equal(await pin.getAttribute('data-linked'), 'true', `${view.name}: hovering the note lights up its pin`)
      await page.screenshot({ path: `${artifacts}/${view.name}-note-hover.png` })
      await page.mouse.move(5, view.height - 5)
      await page.waitForTimeout(100)
      assert.equal(await pin.getAttribute('data-linked'), null, `${view.name}: leaving the note ends it`)
      await pin.focus()
      await page.waitForTimeout(100)
      assert.equal(await marginNote.getAttribute('data-linked'), 'true', `${view.name}: the focus on the pin lights up its note`)
    }
    console.log(`PASS ${view.name}: pin off the word, pins apart when set and dragged, „Neuer Kommentar daneben“${view.column ? ', pin and note linked' : ''}`)
    await context.close()
  }
  assert.deepEqual(errors, [], 'no page errors')
  console.log('PASS comment-pins-smoke')
} finally {
  await browser.close()
}
})
