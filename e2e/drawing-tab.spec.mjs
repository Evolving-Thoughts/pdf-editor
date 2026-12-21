// A freehand drawing is reached by Tab like any other page object (offener Punkt aus T27.7): in the order of the page, its focus
// chooses the whole drawing, the arrow keys move it, Tab leads through the group bar on to the next object, Entf deletes it.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const focused = page => page.evaluate(() => {
  const el = document.activeElement
  return { label: el?.getAttribute('aria-label') ?? '', inBar: !!el?.closest('.group-bar'), drawing: !!el?.matches('.ink-focus'), shape: el?.dataset.shapeId ?? null }
})

test('drawings are reached by Tab', async ({ launchBrowser, baseURL, artifactDir }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL)
  await pdfInput(page).setInputFiles(fixture)
  await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
  const sheet = await page.locator('.pages .page').first().boundingBox()
  const drag = async (fx, fy, dx, dy) => {
    const x = sheet.x + fx * sheet.width, y = sheet.y + fy * sheet.height
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + dx, y + dy, { steps: 8 })
    await page.mouse.up()
  }
  // Rectangle, drawing of two strokes close together, rectangle: in this order on the page.
  await chooseTool(page, 'Rechteck')
  await drag(0.2, 0.3, 60, 30)
  await chooseTool(page, 'Stift')
  await drag(0.2, 0.5, 100, 0)
  await drag(0.2, 0.52, 100, 0)
  await page.keyboard.press('Escape')
  await chooseTool(page, 'Rechteck')
  await drag(0.2, 0.7, 60, 30)
  await returnToSelection(page)
  const strokes = page.locator('.pages .page').first().locator('.stroke')
  const paths = () => strokes.evaluateAll(nodes => nodes.map(node => node.getAttribute('d')))
  assert.equal(await strokes.count(), 2)
  const first = await page.locator('.pages .shape-overlay').nth(0).getAttribute('data-shape-id')
  const second = await page.locator('.pages .shape-overlay').nth(1).getAttribute('data-shape-id')

  console.log('Tab vom ersten Rechteck erreicht die Zeichnung vor dem zweiten')
  await page.locator(`.pages .shape-overlay[data-shape-id="${first}"]`).focus()
  let now = await focused(page)
  for (let i = 0; i < 12 && !now.drawing && now.shape !== second; i++) { await page.keyboard.press('Tab'); now = await focused(page) }
  assert.ok(now.drawing, `Tab reaches the drawing before the second rectangle (${JSON.stringify(now)})`)
  assert.equal(now.label, 'Zeichnung')
  assert.equal(await page.locator('.group-frame').getAttribute('aria-label'), '1 Ergänzung gewählt', 'its focus chooses the whole drawing')
  await page.screenshot({ path: join(artifactDir, 'drawing-focused.png') })

  console.log('Pfeiltasten bewegen sie, der Fokus bleibt bei ihr')
  const before = await paths()
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  const after = await paths()
  assert.ok(after.every((d, index) => d !== before[index]), 'the arrow keys move both strokes')
  assert.ok((await focused(page)).drawing, 'the focus stays on the drawing')
  await page.keyboard.press('Control+z')
  assert.deepEqual(await paths(), before, 'one undo puts it back')

  console.log('Tab führt durch die Gruppenleiste zum nächsten Objekt, Umschalt+Tab zurück')
  await page.locator('.pages .ink-focus').focus()
  await page.keyboard.press('Tab')
  assert.ok((await focused(page)).inBar, 'Tab goes into the group bar')
  await page.keyboard.press('Shift+Tab')
  assert.ok((await focused(page)).drawing, 'Shift+Tab goes back to the drawing')
  await page.keyboard.press('Tab')
  for (let i = 0; i < 10 && (await focused(page)).inBar; i++) await page.keyboard.press('Tab')
  assert.equal((await focused(page)).shape, second, 'past the bar Tab goes on to the next object on the page')

  console.log('Entf löscht die Zeichnung, Rückgängig holt sie zurück')
  await page.locator('.pages .ink-focus').focus()
  await page.keyboard.press('Delete')
  assert.equal(await strokes.count(), 0)
  await page.keyboard.press('Control+z')
  assert.deepEqual(await paths(), before)
  assert.deepEqual(errors, [])
})
