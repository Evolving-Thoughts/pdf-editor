// On the phone an entry in the foil sheet gives the focus to the object it chose, as on the desktop (offener Punkt aus T28):
// the sheet closes (its scrim would lie over the object), the rectangle takes the focus, a drawing its group frame.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, openFoil, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))
const focused = page => page.evaluate(() => {
  const el = document.activeElement
  return { label: el?.getAttribute('aria-label') ?? '', shape: el?.dataset.shapeId ?? null, inSheet: !!el?.closest('#foil-panel') }
})

test('phone: a foil entry gives the focus to the object', async ({ launchBrowser, baseURL, artifactDir }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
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
    await page.mouse.move(x + dx, y + dy, { steps: 6 })
    await page.mouse.up()
  }
  await chooseTool(page, 'Rechteck', 'tap')
  await drag(0.3, 0.3, 60, 30)
  await returnToSelection(page)
  await chooseTool(page, 'Stift', 'tap')
  await drag(0.2, 0.6, 100, 0)
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const shapeId = await page.locator('.pages .shape-overlay').getAttribute('data-shape-id')

  for (const [kind, expected] of [['shape', { shape: shapeId }], ['ink', { label: '1 Ergänzung gewählt' }]]) {
    const panel = await openFoil(page)
    await panel.locator(`.foil-item[data-kind="${kind}"] .foil-jump`).tap()
    await page.locator('#foil-panel').waitFor({ state: 'detached' })
    await page.waitForFunction(() => !document.activeElement?.closest('#foil-panel') && document.activeElement !== document.body)
    const now = await focused(page)
    for (const [key, value] of Object.entries(expected)) assert.equal(now[key], value, `${kind}: the focus is on what the entry chose (${JSON.stringify(now)})`)
    await page.screenshot({ path: join(artifactDir, `foil-sheet-${kind}.png`) })
    await page.keyboard.press('Escape')
  }
  assert.deepEqual(errors, [])
})
