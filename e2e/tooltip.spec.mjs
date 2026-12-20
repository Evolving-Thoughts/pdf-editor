// T26.12: recognising things. The app's own tooltips show on hover, at once on keyboard focus and on touch by a long press,
// linked by aria-describedby; the key as `kbd` also below 1600 px while single keys are on; none while a menu is open.
// The lock at a redacted page explains itself (tooltip, a word in the page rail, the „Text ändern“ button); the place of the
// last tool says „Zuletzt“; „Mehr“ stands in groups with headings, nothing left out.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/tooltip-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chooseTool, collectErrors, confirmRedaction, pageReady, pdfInput, returnToSelection, topBar, withSingleKeys } from './browser-helper.mjs'
import { redactionFixtures } from '../scripts/fixtures/redaction-fixtures.mjs'
import { test } from './smoke-fixtures.mjs'

test('tooltip', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/tooltip-smoke'
mkdirSync(artifacts, { recursive: true })
const r1 = (await redactionFixtures()).find(f => f.id === 'R1')
const errors = []
const browser = await launchBrowser()

const tip = page => page.locator('#app-tip')
const tipShown = page => page.locator('#app-tip[data-shown]')
const described = locator => locator.evaluate(el => (el.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(Boolean))
async function open(context) {
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: 'Mietvertrag Weber.pdf', mimeType: 'application/pdf', buffer: Buffer.from(r1.bytes) })
  await pageReady(page)
  return page
}
const away = async page => { await page.mouse.move(700, 600); await tipShown(page).waitFor({ state: 'detached' }) }

try {
  // Desktop, keys off (as shipped): hover, focus, Esc, a menu.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await open(context)
    const fill = topBar(page).getByRole('button', { name: 'Ausfüllen', exact: true })
    assert.equal(await fill.getAttribute('title'), null, 'no native title beside the own tooltip')
    await fill.hover()
    await page.waitForTimeout(150)
    assert.equal(await tipShown(page).count(), 0, 'hover waits a moment before the tip shows')
    await tipShown(page).waitFor()
    assert.equal(await tip(page).locator('.app-tip-text').innerText(), 'Text auf die Seite schreiben, zum Beispiel in ein Formularfeld')
    assert.equal(await tip(page).locator('kbd').count(), 0, 'keys off: no key in the tip')
    assert.equal(await tip(page).getAttribute('role'), 'tooltip')
    assert.ok((await described(fill)).includes('app-tip'), 'the tip is linked by aria-describedby')
    const [tipBox, fillBox] = [await tip(page).boundingBox(), await fill.boundingBox()]
    assert.ok(tipBox.y >= fillBox.y + fillBox.height, `the tip stands below the button (${JSON.stringify({ tipBox, fillBox })})`)
    await away(page)
    assert.ok(!(await described(fill)).includes('app-tip'), 'leaving unlinks the tip')

    // A click hides it and keeps it away while the pointer stays.
    await fill.hover(); await tipShown(page).waitFor()
    await fill.click()
    assert.equal(await tipShown(page).count(), 0, 'a click hides the tip')
    await page.waitForTimeout(700)
    assert.equal(await tipShown(page).count(), 0, 'and it stays away while the pointer rests')
    await returnToSelection(page)
    await away(page).catch(() => {})

    // Keyboard: the focus shows the tip at once, Esc closes it, Tab onto the next control shows that one.
    await page.locator('.bar-file').focus()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    await page.keyboard.press('Tab')
    assert.equal(await page.evaluate(() => document.activeElement?.dataset.command), 'text')
    await tipShown(page).waitFor({ timeout: 300 })
    assert.equal(await tip(page).getAttribute('data-cause'), 'focus')
    assert.ok((await described(fill)).includes('app-tip'))
    // The tool's own description (what Enter does) is not lost behind aria-describedby.
    assert.match(await page.evaluate(() => document.getElementById('app-tip-more')?.textContent), /Enter/)
    assert.ok((await described(fill)).includes('app-tip-more'))
    await page.keyboard.press('Escape')
    await tipShown(page).waitFor({ state: 'detached' })
    await page.keyboard.press('Tab')
    await tipShown(page).waitFor({ timeout: 300 })
    assert.match(await tip(page).innerText(), /^Unterschrift zeichnen/, 'Tab onto the next control shows its tip')
    await page.keyboard.press('Shift+Tab')
    await page.mouse.move(700, 600)

    // With „Mehr“ open, the bar shows no tips over it; inside, an entry's tip stands beside the menu.
    await topBar(page).getByRole('button', { name: 'Mehr', exact: true }).click()
    const menu = page.getByRole('menu', { name: 'Weitere Werkzeuge' })
    await fill.hover()
    await page.waitForTimeout(700)
    assert.equal(await tipShown(page).count(), 0, 'no tip over an open menu')
    await menu.getByRole('menuitem', { name: 'Ellipse', exact: true }).hover()
    await tipShown(page).waitFor()
    const [menuBox, entryTip] = [await menu.boundingBox(), await tip(page).boundingBox()]
    assert.ok(entryTip.x >= menuBox.x + menuBox.width || entryTip.x + entryTip.width <= menuBox.x, `an entry's tip stands beside the menu (${JSON.stringify({ menuBox, entryTip })})`)
    assert.equal(await tip(page).innerText(), 'Ellipse aufziehen')

    // „Mehr“ in groups with headings, separators between them, every tool still there in its order.
    const groups = await menu.getByRole('group').evaluateAll(list => list.map(group => [group.getAttribute('aria-labelledby') && document.getElementById(group.getAttribute('aria-labelledby')).textContent,
      [...group.querySelectorAll('[role="menuitem"] .menu-label')].map(label => label.textContent)]))
    assert.deepEqual(groups, [
      ['Formen', ['Rechteck', 'Ellipse', 'Linie', 'Pfeil']],
      ['Einfügen', ['Bild einfügen', 'Symbol', 'Stempel', 'Formularfeld']],
      ['Zeichnen', ['Markieren', 'Stift', 'Radierer']],
      ['Seiteninhalt', ['Schwärzen', 'Tabelle exportieren', 'Text erkennen']],
      [null, ['Hilfe']],
    ])
    assert.equal(await menu.getByRole('group', { name: 'Hilfe', exact: true }).count(), 1, 'the help group is named without a heading (T26.17)')
    assert.equal(await menu.getByRole('group', { name: 'Formen', exact: true }).count(), 1, 'a group is named by its heading')
    assert.equal(await menu.getByRole('separator').count(), 4)
    assert.equal(await menu.getByRole('menuitem').count(), 15, 'nothing removed, „Hilfe“ and „Formularfeld“ (T39.4) added')
    await page.screenshot({ path: join(artifacts, 'menu-1440.png') })
    await page.keyboard.press('Escape')
    await context.close()
  }

  // Keys on, 1280: the key shows in the tip although the bar has no room for it; „Zuletzt“ at the last tool.
  for (const width of [1280, 1800]) {
    const context = await browser.newContext({ viewport: { width, height: 860 } })
    await withSingleKeys(context)
    const page = await open(context)
    const fill = topBar(page).getByRole('button', { name: 'Ausfüllen', exact: true })
    if (width === 1280) {
      assert.equal(await fill.locator('kbd').isVisible(), false, '1280: the bar shows no key')
      await fill.hover(); await tipShown(page).waitFor()
      assert.equal(await tip(page).locator('kbd').innerText(), 'T', '1280: the tip shows the key as kbd')
      assert.ok((await tip(page).innerText()).includes('T'))
      await away(page)
    }
    assert.equal(await page.locator('.bar-recent-word').count(), 0, 'no word while the place is empty')
    await chooseTool(page, 'Rechteck')
    await returnToSelection(page)
    const word = page.locator('header .bar-recent-word')
    assert.equal(await word.innerText(), 'Zuletzt')
    // The text itself, not its box: under the icon it must fit the 44 px place.
    const slot = await page.locator('header .bar-recent-slot').boundingBox()
    const wordBox = await word.evaluate(el => { const range = document.createRange(); range.selectNodeContents(el); const r = range.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } })
    assert.ok(wordBox.width > 20 && wordBox.x >= slot.x - 0.5 && wordBox.x + wordBox.width <= slot.x + slot.width + 0.5 && wordBox.y >= slot.y && wordBox.y + wordBox.height <= slot.y + slot.height,
      `${width}: the word stands inside the place (${JSON.stringify({ slot, wordBox })})`)
    assert.ok(await word.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 12), 'the word is at least 12 px')
    const recent = page.locator('header .bar-recent-slot').getByRole('button', { name: 'Zuletzt: Rechteck', exact: true })
    assert.equal(await recent.count(), 1, 'the button keeps the tool\'s name')
    assert.equal(await recent.getAttribute('data-tip-key'), 'R')
    await page.screenshot({ path: join(artifacts, `recent-${width}.png`), clip: { x: 0, y: 0, width, height: 120 } })
    await context.close()
  }

  // Phone: a long press shows the tip and does not also press the tab; a short tap still works.
  {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
    const page = await open(context)
    const cdp = await context.newCDPSession(page)
    const fill = topBar(page).getByRole('button', { name: 'Ausfüllen', exact: true })
    const box = await fill.boundingBox(), point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    await page.waitForTimeout(250)
    assert.equal(await tipShown(page).count(), 0, 'not yet: a tap is no long press')
    await tipShown(page).waitFor({ timeout: 1000 })
    assert.equal(await tip(page).getAttribute('data-cause'), 'press')
    const tipBox = await tip(page).boundingBox()
    assert.ok(tipBox.y + tipBox.height <= box.y, `on the tab bar the tip stands above (${JSON.stringify({ tipBox, box })})`)
    await page.screenshot({ path: join(artifacts, 'press-390.png') })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(200)
    assert.equal(await fill.getAttribute('aria-pressed'), 'false', 'the long press only asked; the tool stays off')
    assert.equal(await tipShown(page).count(), 1, 'the tip stays a moment after letting go')
    await tipShown(page).waitFor({ state: 'detached', timeout: 3000 })
    await fill.tap()
    assert.equal(await fill.getAttribute('aria-pressed'), 'true', 'a short tap still chooses the tool')
    assert.equal(await tipShown(page).count(), 0, 'a tap shows no tip')
    await fill.tap()
    // T26.13: in the „Mehr“ sheet a long press shows the tip at the entry, not up at the sheet's top over the file name.
    await topBar(page).getByRole('button', { name: 'Mehr', exact: true }).tap()
    const entry = page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Stift', exact: true })
    const entryBox = await entry.boundingBox(), at = { x: entryBox.x + entryBox.width / 2, y: entryBox.y + entryBox.height / 2 }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] })
    await tipShown(page).waitFor({ timeout: 1500 })
    const sheetTip = await tip(page).boundingBox()
    await page.screenshot({ path: join(artifacts, 'press-sheet-390.png') })
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    assert.ok(sheetTip.y + sheetTip.height <= entryBox.y + 1 && entryBox.y - (sheetTip.y + sheetTip.height) <= 12,
      `the tip stands right above the pressed entry (${JSON.stringify({ sheetTip, entryBox })})`)
    // T26.14: „Details“ (ⓘ) in the phone head explains itself like the other icon buttons; the long press does not open it.
    await page.keyboard.press('Escape')
    await tipShown(page).waitFor({ state: 'detached', timeout: 3000 })
    const info = page.locator('header .save-details summary'), infoBox = await info.boundingBox()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: infoBox.x + infoBox.width / 2, y: infoBox.y + infoBox.height / 2 }] })
    await tipShown(page).waitFor({ timeout: 1500 })
    assert.equal(await tip(page).innerText(), 'Wo deine zuletzt bearbeiteten PDFs liegen')
    const infoTip = await tip(page).boundingBox()
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await page.waitForTimeout(200)
    assert.ok(infoTip.x >= 0 && infoTip.x + infoTip.width <= 390 && infoTip.y >= infoBox.y + infoBox.height - 1, `the ⓘ tip stands under the head, on screen (${JSON.stringify({ infoTip, infoBox })})`)
    assert.equal(await page.locator('header .save-details').getAttribute('open'), null, 'the long press only asked; the note stays closed')
    await context.close()
  }

  // The lock at a redacted page: a word in the rail, the sentence in the tooltip, and at „Text ändern“.
  {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
    const page = await open(context)
    await chooseTool(page, 'Schwärzen')
    const sheet = page.locator('.pages .page').first()
    const box = await sheet.boundingBox(), scale = box.width / 595, area = r1.areas[0], top = box.height / scale
    await page.mouse.move(box.x + area.x * scale, box.y + (top - area.y - area.height) * scale)
    await page.mouse.down()
    await page.mouse.move(box.x + (area.x + area.width) * scale, box.y + (top - area.y) * scale, { steps: 4 })
    await page.mouse.up()
    await page.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
    await page.locator('.redaction-plan').waitFor({ timeout: 60_000 })
    await confirmRedaction(page)
    await page.waitForFunction(() => !document.querySelector('.redaction-overlay') && !document.querySelector('.pages[data-rebuilding]'))
    const rail = page.locator('.rail-page').first()
    await page.locator('.rail-lock').first().waitFor()
    assert.equal(await page.locator('.rail-lock').first().innerText(), 'geschwärzt', 'the lock in the rail says its word')
    const [labelBox, sheetBox] = [await rail.locator('.rail-label').boundingBox(), await rail.locator('.rail-sheet').boundingBox()]
    assert.ok(labelBox.x >= sheetBox.x - 0.5 && labelBox.x + labelBox.width <= sheetBox.x + sheetBox.width + 0.5, `„geschwärzt“ stays under the thumbnail (T27.6): ${JSON.stringify({ labelBox, sheetBox })}`)
    const sentence = /^Diese Seite ist genau geschwärzt, fest in der Seite: Was unter den Balken stand, ist entfernt/
    assert.match(await rail.getAttribute('aria-description'), sentence)
    await rail.hover(); await tipShown(page).waitFor()
    assert.match(await tip(page).innerText(), sentence)
    const [railBox, lockTip] = [await page.locator('.page-rail').boundingBox(), await tip(page).boundingBox()]
    assert.ok(lockTip.x >= railBox.x + railBox.width, 'the tip stands beside the rail, not on the next page')
    assert.deepEqual(await described(rail), ['app-tip'], 'the same sentence is not linked twice')
    await page.screenshot({ path: join(artifacts, 'lock-1440.png') })
    await away(page)
    const textButton = topBar(page).getByRole('button', { name: 'Text ändern', exact: true })
    assert.equal(await textButton.locator('.bar-limit').count(), 1, 'the button carries the lock')
    assert.match(await textButton.getAttribute('data-tip'), /Seite 1 ist genau geschwärzt, fest in der Seite: .* auf anderen Seiten schon\.$/)
    await textButton.hover(); await tipShown(page).waitFor()
    assert.match(await tip(page).innerText(), /Seite 1 ist genau geschwärzt/)
    await context.close()
  }

  assert.deepEqual(errors, [], 'no runtime errors')
  console.log('PASS T26.12: own tooltips on hover, focus (Esc, Tab) and long press, linked by aria-describedby, key as kbd at 1280, none over an open menu, beside menus and the rail; lock at a redacted page with word, tooltip and button sentence; „Zuletzt“ at the last tool (1280, 1800); „Mehr“ in four groups with headings, nothing removed')
} finally {
  await browser.close()
}
})
