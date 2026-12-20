import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, collectErrors, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('textbox-focus', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 1100 }, hasTouch: true }), errors = []
collectErrors(p, errors)
const button = name => p.getByRole('button', { name, exact: true })
async function place(pageIndex, x, y) {
  await p.locator('.pages .page').nth(pageIndex).click({ position: { x, y } })
}
async function activeBox() {
  const box = p.locator('.textbox.selected')
  assert.equal(await box.count(), 1, 'Exactly the newly created/focused textbox stays selected')
  assert.equal(await p.locator('.minibar').count(), 1, 'Formatting bar is present immediately')
  assert.equal(await box.locator('textarea').evaluate(el => el === document.activeElement), true, 'Textbox has typing focus')
  return box
}
try {
  const doc = await PDFDocument.create(); doc.addPage([600, 800]); doc.addPage([600, 800])
  await p.goto(baseURL ?? 'http://localhost:5208')
  await pdfInput(p).setInputFiles({ name: 'focus.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await p.waitForFunction(() => document.querySelector('.page canvas')?.dataset.renderState === 'ready')
  await chooseTool(p, 'Ausfüllen')
  await place(0, 120, 200); await activeBox()
  // No typing and no Escape: blur cleanup must not clear the *next* box selection.
  for (const [x, y] of [[300, 320], [120, 420], [300, 520]]) {
    await place(0, x, y); await activeBox()
    assert.equal(await p.locator('.textbox').count(), 1, 'Previous empty box is cleaned up')
  }
  await p.keyboard.type('Erster Text')
  await place(0, 120, 240); let box = await activeBox()
  assert.equal(await p.locator('.textbox').count(), 2, 'Completed textbox remains')
  assert.equal(await p.locator('.textbox textarea').first().inputValue(), 'Erster Text')
  // A font change in an empty textbox must keep it alive and return typing focus.
  await p.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true }).selectOption('carlito')
  box = await activeBox(); await p.keyboard.type('Carlito direkt tippen')
  assert.equal(await box.locator('textarea').inputValue(), 'Carlito direkt tippen')
  // Changing an existing text preserves the insertion point, rather than replacing content.
  await box.locator('textarea').press('Home')
  await p.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true }).selectOption('lato')
  box = await activeBox(); await p.keyboard.type('Neu: ')
  assert.equal(await box.locator('textarea').inputValue(), 'Neu: Carlito direkt tippen')
  // Keyboard selection also restores text focus; Caveat retains its native-style rules.
  const font = p.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true })
  await font.focus(); await p.keyboard.press('Home'); await p.keyboard.press('ArrowDown')
  box = await activeBox()
  await p.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true }).selectOption('caveat')
  box = await activeBox(); assert.equal(await p.locator('.minibar').getByRole('button', { name: 'Kursiv', exact: true }).isDisabled(), true)
  await p.keyboard.type('!')
  assert.ok((await box.locator('textarea').inputValue()).includes('!'))
  await place(1, 120, 220); await activeBox()
  await place(0, 320, 620); box = await activeBox()
  assert.equal(await p.locator('.textbox').count(), 3, 'Cross-page empty cleanup preserves nonempty textboxes')
  await p.keyboard.press('Escape')
  assert.equal(await p.locator('.textbox').count(), 2, 'Escape still cleans up the selected empty box')
  // On phones the page fits the width (T21.9), so it is about 500 px tall here.
  await p.setViewportSize({ width: 390, height: 844 })
  await chooseTool(p, 'Ausfüllen')
  await p.locator('.pages .page').first().tap({ position: { x: 80, y: 320 } })
  box = await activeBox()
  await p.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true }).selectOption('eb-garamond')
  box = await activeBox(); await p.keyboard.type('Mobil')
  assert.equal(await box.locator('textarea').inputValue(), 'Mobil')
  await p.locator('.pages .page').first().tap({ position: { x: 80, y: 420 } })
  await activeBox()
  await p.locator('.pages .page').first().tap({ position: { x: 80, y: 460 } })
  await activeBox()

  // T26.13: a box placed beside a label sits on the label's line, wherever in the line's height the click lands.
  const labelled = await PDFDocument.create(), sheet = labelled.addPage([600, 800])
  sheet.drawText('Vermieterin:', { x: 60, y: 600, size: 12, font: await labelled.embedFont(StandardFonts.Helvetica) })
  const q = await browser.newPage({ viewport: { width: 1440, height: 1100 } })
  collectErrors(q, errors)
  await q.goto(baseURL ?? 'http://localhost:5208')
  await pdfInput(q).setInputFiles({ name: 'label.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await labelled.save()) })
  await q.waitForFunction(() => document.querySelector('.page canvas')?.dataset.renderState === 'ready')
  await q.waitForTimeout(400)
  await chooseTool(q, 'Ausfüllen')
  const scale = await q.locator('.pages .page').first().evaluate(el => el.getBoundingClientRect().width / 600)
  const topOf = async (y) => {
    await q.locator('.pages .page').first().click({ position: { x: 150 * scale, y: y * scale } })
    await q.locator('.textbox.selected').waitFor()
    const top = await q.locator('.textbox.selected').evaluate(el => el.getBoundingClientRect().top)
    await q.keyboard.press('Escape')
    await q.locator('.textbox').waitFor({ state: 'detached' })
    return top
  }
  const high = await topOf(193), low = await topOf(199.5), free = await topOf(400)
  assert.ok(Math.abs(high - low) <= 1, `Beside the label the box snaps to its line, wherever the click lands in it (${high} vs ${low})`)
  const freeLow = await topOf(406.5)
  assert.ok(Math.abs(freeLow - free - 6.5 * scale) <= 1, `Away from text the box stays where the click was (${free} → ${freeLow})`)
  await q.close()
  assert.deepEqual(errors, [])
  console.log('PASS repeated text creation, empty cleanup and cross-page focus keep the minibar; font selection returns typing focus/caret for empty and existing text; keyboard selection, Caveat and Escape work.')
} finally { await browser.close() }
})
