// T26.10: the text bar on a phone (390 × 844, touch), the focus while formatting, the handles of a turned textbox and the
// targets of very short lines and headings in „Text ändern“.
// - The text bar is one row (font, B/I/U, size, bin) as a sheet over the tab bar, where the save line is: it covers no line of the
//   page and not the textbox being typed in.
// - B/I/U, the size presets and the other bar buttons leave the caret in the field: typing goes on without a new tap.
// - A turned textbox places its handles freely like an unturned one: off the form label, off the form line it sits on.
// - „Name:“ and a heading have a 44 px target that grows into free paper, never onto a neighbour paragraph's target or line.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/phone-textbar-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { chooseTool, collectErrors, dismissFieldSuggestions, pageReady, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('phone-textbar', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/phone-textbar-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold)
const sheet = doc.addPage([595, 842])
sheet.drawText('Mietvertrag', { x: 70, y: 770, size: 20, font: bold })
sheet.drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links, bestehend aus drei\nZimmern, Küche und Bad, sowie ein Kellerraum mit der Nummer vier.', { x: 70, y: 730, size: 11, font, lineHeight: 15 })
// A heading after a section break, dense text right below it.
sheet.drawText('§ 2 Miete', { x: 70, y: 646, size: 13, font: bold })
sheet.drawText('Die Grundmiete beträgt 850 Euro monatlich, zahlbar bis zum dritten Werktag\ndes Monats auf das Konto der Vermieterin. Dazu kommen die Betriebskosten\nvon 180 Euro, über die jährlich abgerechnet wird.', { x: 70, y: 628, size: 11, font, lineHeight: 15 })
// A form line: the label, then the line to write on.
sheet.drawText('Name:', { x: 70, y: 380, size: 11, font })
sheet.drawLine({ start: { x: 104, y: 378 }, end: { x: 300, y: 378 }, thickness: 0.8, color: rgb(0, 0, 0) })
sheet.drawText('Ort, Datum:', { x: 70, y: 290, size: 11, font })
const input = Buffer.from(await doc.save())

const errors = []
const browser = await launchBrowser()
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
const page = await context.newPage()
page.setDefaultTimeout(15000)
collectErrors(page, errors)

const meets = (a, b) => a.x < b.x + b.width - 0.5 && b.x < a.x + a.width - 0.5 && a.y < b.y + b.height - 0.5 && b.y < a.y + a.height - 0.5
const typingField = () => page.evaluate(() => document.activeElement?.matches('.textbox textarea') ?? false)
async function expectTyping(message) {
  for (let tries = 0; tries < 30 && !(await typingField()); tries++) await page.waitForTimeout(50)
  assert.ok(await typingField(), `${message} (focus on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))})`)
}
const bar = page.getByRole('toolbar', { name: 'Texteinstellungen' })

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  await page.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
  await page.waitForFunction(() => document.querySelectorAll('.textLayer span').length > 5)
  await dismissFieldSuggestions(page, 'tap')
  const pageText = await page.evaluate(() => [...document.querySelectorAll('.textLayer span')].filter(el => el.textContent.trim()).map(el => {
    const r = el.getBoundingClientRect(), at = el.closest('.page').getBoundingClientRect()
    return { text: el.textContent.trim(), box: { x: r.x - at.x, y: r.y - at.y, width: r.width, height: r.height } }
  }))
  const k = (await page.locator('.page').first().boundingBox()).width / 595

  // The fixed controls of the phone: head, save line, tabs.
  const chrome = await page.evaluate(() => ['header.toolbar', '.app-footer', '.bar-tasks'].map(s => document.querySelector(s).getBoundingClientRect().height))
  console.log(`INFO phone chrome ${chrome.map(Math.round).join(' + ')} = ${Math.round(chrome.reduce((a, b) => a + b, 0))} px of 844`)

  // A textbox in the middle of the dense paragraph.
  await chooseTool(page, 'Ausfüllen', 'tap')
  await page.locator('.page').first().tap({ position: { x: 300 * k, y: (842 - 650) * k } })
  await page.locator('.textbox textarea').first().waitFor()
  await page.keyboard.type('Lena')
  await bar.waitFor()
  await page.waitForTimeout(300)
  const controls = await bar.evaluate(el => [...el.children].filter(c => c.getBoundingClientRect().width > 0).map(c => {
    const r = c.getBoundingClientRect()
    return { name: c.getAttribute('aria-label') ?? c.querySelector('[aria-label]')?.getAttribute('aria-label'), top: r.top, bottom: r.bottom, right: r.right }
  }))
  const barBox = await bar.boundingBox()
  assert.ok(controls.length >= 6, `the bar holds font, B/I/U, size and bin (${controls.map(c => c.name)})`)
  assert.ok(controls.every(c => Math.abs(c.top - controls[0].top) < 1), `the text bar is one row (${JSON.stringify(controls.map(c => [c.name, Math.round(c.top)]))})`)
  assert.ok(controls.some(c => c.name === 'Textfeld löschen'), 'the bin stands in the same row')
  assert.ok(controls.every(c => c.right <= 390.5), 'the row fits the screen')
  assert.ok(barBox.height <= 52, `the bar is one row high (${barBox.height})`)
  const tabs = await page.locator('.bar-tasks').boundingBox(), pages = await page.locator('.pages').boundingBox()
  assert.ok(Math.abs(barBox.y + barBox.height - tabs.y) <= 1, `the bar stands right over the tab bar (${barBox.y + barBox.height} / ${tabs.y})`)
  assert.ok(barBox.y >= pages.y + pages.height - 0.5, `the bar covers nothing of the pages (${barBox.y} / ${pages.y + pages.height})`)
  const field = await page.locator('.textbox textarea').first().boundingBox()
  assert.ok(!meets(barBox, field), 'the bar does not cover the textbox')
  assert.equal(await page.locator('.app-footer .export-button').evaluate(el => getComputedStyle(el).visibility), 'hidden', '„Exportieren“ waits under the bar')
  await page.screenshot({ path: `${artifacts}/textbar-390.png` })
  console.log('PASS phone text bar: one row over the tab bar with the bin, covers neither the page nor the textbox')

  // Formatting keeps the caret in the field.
  await expectTyping('the new textbox takes the caret')
  for (const name of ['Fett', 'Kursiv', 'Unterstrichen']) {
    await bar.getByRole('button', { name, exact: true }).tap()
    assert.equal(await bar.getByRole('button', { name, exact: true }).getAttribute('aria-pressed'), 'true', `„${name}“ is on`)
    await expectTyping(`after „${name}“ the caret stays in the field`)
  }
  await page.keyboard.type(' Hoffmann')
  assert.equal(await page.locator('.textbox textarea').first().inputValue(), 'Lena Hoffmann', 'typing goes on without another tap')
  await bar.getByRole('button', { name: /^Schriftgröße \d/ }).tap()
  await bar.locator('.font-size-popover button', { hasText: /^14$/ }).tap()
  await bar.getByRole('button', { name: 'Schriftgröße 14 pt', exact: true }).waitFor()
  await expectTyping('after a size from the list the caret is back in the field')
  await page.keyboard.type('!')
  assert.equal(await page.locator('.textbox textarea').first().inputValue(), 'Lena Hoffmann!', 'typing goes on after the size')
  console.log('PASS phone focus: B/I/U and the size list keep the caret in the field')

  // A turned textbox on the form line right after „Name:“.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await chooseTool(page, 'Ausfüllen', 'tap')
  const label = pageText.find(text => text.text === 'Name:').box
  await page.locator('.page').first().tap({ position: { x: label.x + label.width + 8, y: label.y + label.height / 2 } })
  await page.waitForFunction(() => document.querySelectorAll('.textbox textarea').length === 2)
  await page.keyboard.type('Lena Hoffmann')
  const rotate = page.getByRole('button', { name: 'Textfeld drehen', exact: true })
  await rotate.focus()
  await page.keyboard.press('Shift+ArrowLeft')
  await bar.getByRole('button', { name: 'Drehung zurücksetzen', exact: true }).waitFor()
  await page.waitForTimeout(200)
  const formLine = { x: 104 * k, y: (842 - 378) * k - 1, width: 196 * k, height: 2 }
  const turned = {}
  for (const name of ['Textfeld verschieben', 'Textfeld drehen']) {
    const handle = page.getByRole('button', { name, exact: true })
    const box = await handle.evaluate(el => { const r = el.getBoundingClientRect(), at = el.closest('.page').getBoundingClientRect(); return { x: r.x - at.x, y: r.y - at.y, width: r.width, height: r.height } })
    turned[name] = await handle.getAttribute('data-side')
    assert.deepEqual(pageText.filter(text => meets(box, text.box)).map(text => text.text), [], `turned: „${name}“ lies on no text (${JSON.stringify(box)})`)
    assert.ok(!meets(box, formLine), `turned: „${name}“ is not on the form line (${JSON.stringify(box)}, line at ${formLine.y.toFixed(1)})`)
  }
  assert.notEqual(turned['Textfeld verschieben'], 'beside', 'turned too, the grip leaves the label free instead of always standing beside the box')
  await page.screenshot({ path: `${artifacts}/turned-handles-390.png` })
  console.log(`PASS turned textbox: handles placed freely (${JSON.stringify(turned)}), off the label and off the form line`)

  // „Text ändern“: very short lines and the heading.
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await chooseTool(page, 'Text ändern', 'tap')
  await page.locator('.source-run-hit').first().waitFor()
  await page.locator('.source-scroller').evaluate(el => { el.scrollTop = 0 })
  await page.waitForTimeout(400)
  const targets = await page.evaluate(() => [...document.querySelectorAll('.source-run-hit')].map(hit => {
    const r = hit.getBoundingClientRect(), own = getComputedStyle(hit), style = getComputedStyle(hit, '::before')
    const inner = { left: r.left + parseFloat(own.borderLeftWidth), right: r.right - parseFloat(own.borderRightWidth), top: r.top + parseFloat(own.borderTopWidth), bottom: r.bottom - parseFloat(own.borderBottomWidth) }
    const t = style.content === 'none' ? r : { left: Math.min(r.left, inner.left + parseFloat(style.left)), right: Math.max(r.right, inner.right - parseFloat(style.right)), top: Math.min(r.top, inner.top + parseFloat(style.top)), bottom: Math.max(r.bottom, inner.bottom - parseFloat(style.bottom)) }
    const block = hit.closest('.source-block')
    return { block: block?.dataset.blockId ?? hit.dataset.sourceId, text: hit.textContent.trim().slice(0, 20), line: { x: r.left, y: r.top, width: r.width, height: r.height }, target: { x: t.left, y: t.top, width: t.right - t.left, height: t.bottom - t.top } }
  }))
  const find = text => targets.find(t => t.text.startsWith(text))
  for (const name of ['Name:', '§ 2 Miete']) {
    const t = find(name)
    assert.ok(t, `„${name}“ is a target`)
    console.log(`INFO ${name}: line ${t.line.width.toFixed(1)}×${t.line.height.toFixed(1)}, target ${t.target.width.toFixed(1)}×${t.target.height.toFixed(1)}`)
    assert.ok(t.target.width >= 43.5 && t.target.height >= 43.5, `„${name}“ is 44 px to tap (${t.target.width.toFixed(1)}×${t.target.height.toFixed(1)})`)
  }
  for (const a of targets) for (const b of targets) {
    if (a.block === b.block) continue
    assert.ok(!meets(a.target, b.target), `targets of different paragraphs never overlap („${a.text}“ / „${b.text}“)`)
    assert.ok(!meets(a.target, b.line), `a target never lies on another paragraph's line („${a.text}“ on „${b.text}“)`)
  }
  // A tap beside „Name:“, on free paper, opens it.
  const name = find('Name:')
  const tapped = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('.source-run-hit')?.textContent.trim() ?? null, { x: name.line.x + name.line.width + 8, y: name.line.y + name.line.height / 2 })
  assert.equal(tapped, 'Name:', 'a tap just right of „Name:“ takes the line')
  await page.screenshot({ path: `${artifacts}/short-lines-390.png` })
  console.log('PASS touch: „Name:“ and the heading 44 px to tap, grown into free paper, no target on a neighbour')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
})
