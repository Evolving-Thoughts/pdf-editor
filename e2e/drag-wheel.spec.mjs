// Scrolling with the wheel while an object is held (review of the merge): the object stays under the pointer, as before a tap
// that docks a bar stopped counting the view's own scrolling as the finger's way.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, pdfInput, returnToSelection } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

const fixture = fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url))

test('drag-wheel: a held object follows the pointer when the wheel scrolls the pages', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage(), errors = []
  collectErrors(page, errors)
  try {
    await page.goto(baseURL)
    await pdfInput(page).setInputFiles(fixture)
    await page.waitForFunction(() => document.querySelector('.page canvas')?.width > 0)
    const sheet = await page.locator('.pages .page').first().boundingBox()
    await chooseTool(page, 'Rechteck')
    const x = sheet.x + 0.2 * sheet.width, y = sheet.y + 0.3 * sheet.height
    await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 80, y + 40, { steps: 5 }); await page.mouse.up()
    await returnToSelection(page)
    const shape = page.locator('.pages .shape-overlay').first(), before = await shape.boundingBox()
    const grab = { x: before.x + before.width / 2, y: before.y + before.height / 2 }
    await page.mouse.move(grab.x, grab.y)
    await page.mouse.down()
    await page.mouse.move(grab.x + 10, grab.y + 10, { steps: 3 })
    const scroller = page.locator('.pages'), top = await scroller.evaluate(el => el.scrollTop)
    await page.mouse.wheel(0, 200)
    await page.waitForFunction(was => document.querySelector('.pages').scrollTop > was + 150, top)
    await page.mouse.move(grab.x + 20, grab.y + 20, { steps: 3 })
    await page.mouse.up()
    const after = await shape.boundingBox()
    // The pointer ended 20 px right and 20 px below where it grabbed, on screen: the object's middle is there too.
    assert.ok(Math.abs(after.x + after.width / 2 - (grab.x + 20)) < 4, `x follows the pointer: ${after.x + after.width / 2} vs ${grab.x + 20}`)
    assert.ok(Math.abs(after.y + after.height / 2 - (grab.y + 20)) < 4, `y follows the pointer: ${after.y + after.height / 2} vs ${grab.y + 20}`)
    assert.deepEqual(errors, [])
    console.log('PASS drag-wheel: the held object stays under the pointer while the wheel scrolls')
  } finally { await browser.close() }
})
