// Objekte auf eine andere Seite (T31.2): eine Unterschrift von Seite 1 auf Seite 2 ziehen, mit Mitscrollen am Fensterrand,
// Rückgängig holt sie zurück; Alt+Bild↓ und „Auf Seite verschieben“ per Tastatur; eine Gruppe wandert als Ganzes.
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { chooseTool, collectErrors, returnToSelection, pageReady, pdfInput, SIGN_BUTTON, redactSelectionButton, signatureDialog, topBar, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('page-carry', async ({ launchBrowser, baseURL }) => {
const artifactDir = process.env.SMOKE_ARTIFACT_DIR ?? mkdtempSync(join(tmpdir(), 'pdf-editor-page-carry-'))
mkdirSync(artifactDir, { recursive: true })
const baseUrl = baseURL ?? 'http://localhost:5199'
const browser = await launchBrowser()
const errors = []
const signature = page => page.locator('.pages .shape-overlay[aria-label="Unterschrift"]')
/** The page index the signature stands on. */
const signaturePage = page => signature(page).evaluate(el => Number(el.closest('.page[data-page-index]').dataset.pageIndex))
async function waitForPage(page, index, message) {
  for (let tries = 0; tries < 40; tries++) {
    if (await signature(page).count() === 1 && await signaturePage(page).catch(() => -1) === index) return
    await page.waitForTimeout(50)
  }
  assert.fail(`${message}: signature on page ${await signaturePage(page).catch(() => '?')}, not ${index}`)
}
const focusInSignature = page => page.evaluate(() => !!document.activeElement?.closest('.shape-overlay[aria-label="Unterschrift"]'))

try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (const n of [1, 2, 3]) doc.addPage([595, 842]).drawText(`Seite ${n}`, { x: 50, y: 780, size: 14, font })
  const pdf = Buffer.from(await doc.save())

  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  await withSingleKeys(context)
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(baseUrl)
  await pdfInput(page).setInputFiles({ name: 'seiten.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)

  // A typed signature, set on page 1.
  await topBar(page).getByRole('button', SIGN_BUTTON).click()
  const dialog = signatureDialog(page)
  await dialog.getByRole('tab', { name: 'Tippen' }).click()
  await page.keyboard.type('Erika Mustermann')
  await page.keyboard.press('Enter')
  await dialog.waitFor({ state: 'detached' })
  const first = await page.locator('.pages .page[data-page-index="0"]').boundingBox()
  await page.mouse.click(first.x + 200, first.y + 300)
  await waitForPage(page, 0, 'Set on page 1')
  await page.keyboard.press('Escape')

  // V1 (T32.1): a click that wanders 2 px moves nothing and leaves no step; the only step is still setting the signature.
  const resting = await signature(page).boundingBox()
  await page.mouse.move(resting.x + resting.width / 2, resting.y + resting.height / 2)
  await page.mouse.down()
  await page.mouse.move(resting.x + resting.width / 2 + 2, resting.y + resting.height / 2, { steps: 2 })
  await page.mouse.up()
  const after = await signature(page).boundingBox()
  assert.ok(Math.abs(after.x - resting.x) < 0.5 && Math.abs(after.y - resting.y) < 0.5, `A 2 px click does not move it: ${after.x},${after.y} vs ${resting.x},${resting.y}`)
  await page.keyboard.press('Control+z')
  await signature(page).waitFor({ state: 'detached' })
  await page.keyboard.press('Control+y')
  await waitForPage(page, 0, 'Redo sets it again')
  await page.keyboard.press('Escape')

  // Drag it down over the page edge: the view scrolls along at the window edge, and it lands on page 2 where it is dropped.
  const box = await signature(page).boundingBox()
  const pages = await page.locator('.pages').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + 40, { steps: 4 })
  const scrolled = await page.locator('.pages').evaluate(el => el.scrollTop)
  await page.mouse.move(box.x + box.width / 2, pages.y + pages.height - 8, { steps: 8 })
  const second = page.locator('.pages .page[data-page-index="1"]')
  for (let tries = 0; tries < 80; tries++) {
    const top = (await second.boundingBox())?.y ?? Infinity
    if (top < pages.y + pages.height - 260) break
    await page.waitForTimeout(50)
  }
  assert.ok(await page.locator('.pages').evaluate(el => el.scrollTop) > scrolled + 100, 'The view scrolled along at the window edge')
  const target = await second.boundingBox()
  const drop = { x: target.x + 260, y: target.y + 120 }
  await page.mouse.move(drop.x, drop.y, { steps: 6 })
  await page.locator('.pages .page.carry-target[data-page-index="1"]').waitFor()
  await page.locator('.carry-ghost').waitFor()
  await page.screenshot({ path: join(artifactDir, 'page-carry-dragging.png') })
  await page.mouse.up()
  await waitForPage(page, 1, 'Dropped on page 2')
  assert.equal(await page.locator('.carry-ghost').count(), 0, 'The outline goes with the drop')
  assert.equal(await page.locator('.carry-target').count(), 0, 'The target page is no longer outlined')
  const landed = await signature(page).boundingBox()
  assert.ok(Math.abs(landed.width - box.width) < 1.5 && Math.abs(landed.height - box.height) < 1.5, 'It keeps its size')
  // Where it was let go: the grab point stays under the pointer.
  assert.ok(Math.abs(landed.x + landed.width / 2 - drop.x) < 3 && Math.abs(landed.y + landed.height / 2 - drop.y) < 3,
    `It lands where it is dropped: ${landed.x + landed.width / 2},${landed.y + landed.height / 2} vs ${drop.x},${drop.y}`)
  assert.ok(await focusInSignature(page), 'Selected on page 2 with the focus')
  await page.screenshot({ path: join(artifactDir, 'page-carry-dropped.png') })

  // One step: undo brings it back to page 1, redo takes it to page 2 again.
  await page.keyboard.press('Control+z')
  await waitForPage(page, 0, 'Undo brings it back')
  await page.keyboard.press('Control+y')
  await waitForPage(page, 1, 'Redo carries it again')

  // Keyboard: Alt+Bild↓ takes the focused signature to the next page and keeps the focus on it.
  await signature(page).click()
  assert.ok(await focusInSignature(page), 'The click put the focus on the signature')
  await page.keyboard.press('Alt+PageDown')
  await waitForPage(page, 2, 'Alt+PageDown carries it to page 3')
  assert.ok(await focusInSignature(page), 'The focus went along to page 3')
  await page.keyboard.press('Alt+PageUp')
  await waitForPage(page, 1, 'Alt+PageUp carries it back to page 2')

  // „Auf Seite verschieben“ in its bar, by keyboard only: Enter opens it, the page number, Enter moves it.
  const carry = page.locator('.signature-bar').getByRole('button', { name: 'Auf Seite verschieben', exact: true })
  await carry.focus()
  await page.keyboard.press('Enter')
  const field = page.locator('.page-move-popover').getByRole('spinbutton', { name: 'Seite' })
  await field.waitFor()
  assert.equal(await field.evaluate(el => el === document.activeElement), true, 'The page number has the focus')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('1')
  await page.keyboard.press('Enter')
  await waitForPage(page, 0, '„Auf Seite verschieben“ takes it to page 1')
  assert.ok(await focusInSignature(page), 'After the move the signature has the focus on its new page')

  // With the mouse: a click on the button opens the page field instead of starting a drag of the signature beneath it.
  await carry.click()
  await field.waitFor()
  assert.equal(await signaturePage(page), 0, 'The click did not move the signature')
  await field.fill('3')
  await page.locator('.page-move-popover').getByRole('button', { name: 'Verschieben', exact: true }).click()
  await waitForPage(page, 2, 'A mouse click on „Auf Seite verschieben“ jumps straight to page 3')

  // Two lines chosen together are a group: „Auf Seite verschieben“ in the group bar takes both to page 3, then a drag of one
  // of its lines carries the whole drawing back up onto page 2, scrolling along at the top edge.
  const lineCount = index => page.locator(`.pages .page[data-page-index="${index}"] .stroke`).count()
  await page.keyboard.press('Escape')
  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await chooseTool(page, 'Stift')
  const sheet = await page.locator('.pages .page[data-page-index="0"]').boundingBox()
  for (const y of [400, 600]) {
    await page.mouse.move(sheet.x + 150, sheet.y + y)
    await page.mouse.down()
    await page.mouse.move(sheet.x + 350, sheet.y + y, { steps: 8 })
    await page.mouse.up()
  }
  await page.keyboard.press('Escape')
  assert.equal(await lineCount(0), 2, 'Two lines on page 1')
  await returnToSelection(page)
  // A frame drawn over free paper chooses both lines.
  await page.mouse.move(sheet.x + 120, sheet.y + 370)
  await page.mouse.down()
  await page.mouse.move(sheet.x + 380, sheet.y + 630, { steps: 8 })
  await page.mouse.up()
  await page.locator('.group-bar').getByText('2 gewählt').waitFor()
  const groupCarry = page.locator('.group-bar').getByRole('button', { name: 'Auf Seite verschieben', exact: true })
  await groupCarry.focus()
  await page.keyboard.press('Enter')
  await page.keyboard.press('Control+a')
  await page.keyboard.type('3')
  await page.keyboard.press('Enter')
  for (let tries = 0; tries < 40 && await lineCount(2) < 2; tries++) await page.waitForTimeout(50)
  assert.equal(await lineCount(2), 2, 'The whole drawing went to page 3')
  assert.equal(await lineCount(0), 0, 'Nothing of it stayed on page 1')
  await page.locator('.pages .page[data-page-index="2"] .group-frame:not([hidden])').waitFor()
  assert.ok(await page.evaluate(() => document.activeElement?.matches('.group-frame')), 'The group frame on page 3 has the focus')

  const moved = await page.locator('.pages .page[data-page-index="2"] .stroke').first().boundingBox()
  const view = await page.locator('.pages').boundingBox()
  await page.mouse.move(moved.x + moved.width * 0.4, moved.y + moved.height / 2)
  await page.mouse.down()
  await page.mouse.move(moved.x + moved.width * 0.4, moved.y - 30, { steps: 4 })
  await page.mouse.move(moved.x + moved.width * 0.4, view.y + 6, { steps: 8 })
  const upper = page.locator('.pages .page[data-page-index="1"]')
  for (let tries = 0; tries < 120; tries++) {
    const box = await upper.boundingBox()
    if (box && box.y + box.height > view.y + 400) break
    await page.waitForTimeout(50)
  }
  const onTwo = await upper.boundingBox()
  await page.mouse.move(onTwo.x + 200, onTwo.y + onTwo.height - 200, { steps: 6 })
  await page.mouse.up()
  for (let tries = 0; tries < 40 && await lineCount(1) < 2; tries++) await page.waitForTimeout(50)
  assert.equal(await lineCount(1), 2, 'Dragged up, the whole drawing landed on page 2')
  assert.equal(await lineCount(2), 0, 'Nothing of it stayed on page 3')
  await page.keyboard.press('Control+z')
  for (let tries = 0; tries < 40 && await lineCount(2) < 2; tries++) await page.waitForTimeout(50)
  assert.equal(await lineCount(2), 2, 'Undo brings the drawing back to page 3 in one step')

  // A textbox dragged by its grip first sideways, then onto page 1: the grip lands under the pointer (measured where it began,
  // not where the preview had it).
  await page.keyboard.press('Escape')
  const one = page.locator('.pages .page[data-page-index="0"]')
  await page.locator('.pages').evaluate(el => { el.scrollTop = 500 })
  await page.waitForTimeout(200)
  await page.evaluate(() => document.querySelector('[data-command="text"]')?.click())
  const top = await one.boundingBox()
  await page.mouse.click(top.x + 120, top.y + 780)
  await page.keyboard.type('Ort, Datum')
  await page.keyboard.press('Escape')
  const grip = page.getByRole('button', { name: /^Textfeld verschieben/ }).first()
  const start = await grip.boundingBox()
  const startPoint = { x: start.x + start.width / 2, y: start.y + start.height / 2 }
  await page.mouse.move(startPoint.x, startPoint.y)
  await page.mouse.down()
  await page.mouse.move(startPoint.x + 200, startPoint.y, { steps: 6 })
  const two = await page.locator('.pages .page[data-page-index="1"]').boundingBox()
  const textDrop = { x: startPoint.x + 200, y: two.y + 120 }
  await page.mouse.move(textDrop.x, textDrop.y, { steps: 8 })
  await page.mouse.up()
  const textPage = () => page.locator('.pages textarea').first().evaluate(el => Number(el.closest('.page[data-page-index]').dataset.pageIndex))
  for (let tries = 0; tries < 40 && await textPage() !== 1; tries++) await page.waitForTimeout(50)
  assert.equal(await textPage(), 1, 'The textbox went to page 2')
  const end = await page.getByRole('button', { name: /^Textfeld verschieben/ }).first().boundingBox()
  assert.ok(Math.abs(end.x + end.width / 2 - textDrop.x) < 4 && Math.abs(end.y + end.height / 2 - textDrop.y) < 4,
    `The textbox's grip lands under the pointer: ${end.x + end.width / 2},${end.y + end.height / 2} vs ${textDrop.x},${textDrop.y}`)

  // V2/V3 (T32.2): an area blacked out from text stays on its page; one set by hand changes page, by drag and on a phone too.
  await page.keyboard.press('Escape')
  const marks = index => page.locator(`.pages .page[data-page-index="${index}"] .redaction-overlay`)
  const markCarry = page.locator('.redaction-bar .redaction-carry')
  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await page.waitForTimeout(200)
  await page.locator('.pages .page').first().locator('.textLayer span').first().click({ clickCount: 3 })
  await redactSelectionButton(page).click()
  await marks(0).first().waitFor()
  const bound = marks(0).first()
  await bound.click()
  await page.locator('.redaction-overlay.selected').waitFor()
  assert.equal(await markCarry.count(), 0, 'An area bound to text offers no „Auf Seite verschieben“')
  const held = await bound.boundingBox()
  const scroller = await page.locator('.pages').boundingBox()
  const pageTwoSheet = page.locator('.pages .page[data-page-index="1"]')
  await page.mouse.move(held.x + held.width / 2, held.y + held.height / 2)
  await page.mouse.down()
  await page.mouse.move(held.x + held.width / 2, held.y + 40, { steps: 4 })
  await page.mouse.move(held.x + held.width / 2, scroller.y + scroller.height - 6, { steps: 8 })
  await page.waitForTimeout(1500)
  const pageTwo = await pageTwoSheet.boundingBox()
  await page.mouse.move(held.x + held.width / 2, Math.min(pageTwo.y + 100, scroller.y + scroller.height - 20), { steps: 6 })
  await page.mouse.up()
  assert.equal(await marks(1).count(), 0, 'Dragged over the edge, the bound area does not go to page 2')
  assert.equal(await marks(0).count(), 1, 'The bound area stays on page 1')

  await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
  await page.waitForTimeout(200)
  await chooseTool(page, 'Schwärzen')
  const sheetOne = await page.locator('.pages .page[data-page-index="0"]').boundingBox()
  // High enough that the note „Das liegt auf Text“ at the bottom of the view does not cover the area at 1280 × 860 (two-row bar).
  await page.mouse.move(sheetOne.x + 100, sheetOne.y + 380)
  await page.mouse.down()
  await page.mouse.move(sheetOne.x + 300, sheetOne.y + 440, { steps: 4 })
  await page.mouse.up()
  await page.locator('.redaction-overlay.selected').waitFor()
  assert.equal(await markCarry.count(), 1, 'An area set by hand offers „Auf Seite verschieben“')
  await returnToSelection(page)
  const drawn = await page.locator('.redaction-overlay.selected').boundingBox()
  await page.mouse.move(drawn.x + drawn.width / 2, drawn.y + drawn.height / 2)
  await page.mouse.down()
  await page.mouse.move(drawn.x + drawn.width / 2, drawn.y + 40, { steps: 4 })
  await page.mouse.move(drawn.x + drawn.width / 2, scroller.y + scroller.height - 6, { steps: 8 })
  for (let tries = 0; tries < 120; tries++) {
    const box = await pageTwoSheet.boundingBox()
    if (box && box.y < scroller.y + scroller.height - 300) break
    await page.waitForTimeout(50)
  }
  const markTarget = await pageTwoSheet.boundingBox()
  await page.mouse.move(drawn.x + drawn.width / 2, markTarget.y + 150, { steps: 6 })
  await page.mouse.up()
  for (let tries = 0; tries < 40 && await marks(1).count() < 1; tries++) await page.waitForTimeout(50)
  assert.equal(await marks(1).count(), 1, 'The area set by hand went to page 2')
  assert.equal(await marks(0).count(), 1, 'Only the bound area is left on page 1')

  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(300)
  await marks(1).first().scrollIntoViewIfNeeded()
  await marks(1).first().click()
  await page.locator('.redaction-overlay.selected').waitFor()
  await markCarry.waitFor()
  await markCarry.click()
  const phoneField = page.locator('.page-move-popover').getByRole('spinbutton', { name: 'Seite' })
  await phoneField.waitFor()
  const popoverBox = await page.locator('.page-move-popover').boundingBox()
  assert.ok(popoverBox.x >= 0 && popoverBox.x + popoverBox.width <= 390, `The page field stays on a phone screen: ${popoverBox.x}…${popoverBox.x + popoverBox.width}`)
  await phoneField.fill('3')
  await page.locator('.page-move-popover').getByRole('button', { name: 'Verschieben', exact: true }).click()
  for (let tries = 0; tries < 40 && await marks(2).count() < 1; tries++) await page.waitForTimeout(50)
  assert.equal(await marks(2).count(), 1, 'On a phone „Auf Seite verschieben“ takes the drawn area to page 3')
  await page.setViewportSize({ width: 1280, height: 860 })

  if (errors.length) throw new Error(`Browser errors: ${errors.join('\n')}`)
  console.log('PASS Aus Text geschwärzt bleibt, von Hand gesetzt wandert, auch am Handy (V2, V3), 2-px-Klick verschiebt nichts (V1), Ziehen auf Seite 2 mit Mitscrollen, Rückgängig/Wiederholen, Alt+Bild↓/↑, „Auf Seite verschieben“ per Tastatur, Gruppe per Leiste und Ziehen')
} finally {
  await browser.close()
}
})
