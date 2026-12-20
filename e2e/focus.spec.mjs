// Keyboard only (T21.9): popovers, panels, dialogs and sheets give the focus back where it came from.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/focus-smoke.mjs
import { PDFDocument, StandardFonts } from 'pdf-lib'
import assert from 'node:assert/strict'
import { chooseTool, collectErrors, exportDialog, pageReady, pdfInput, returnToSelection, topBar, withSingleKeys } from './browser-helper.mjs'
import { inlineInput } from './source-inline-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('focus', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errors = []
await withSingleKeys(p)
collectErrors(p, errors)
const focused = locator => locator.evaluate(el => el === document.activeElement, undefined, { timeout: 2000 })
async function expectFocus(locator, message) {
  for (let tries = 0; tries < 20 && !(await focused(locator).catch(() => false)); tries++) await p.waitForTimeout(50)
  assert.ok(await focused(locator).catch(() => false), message)
}
async function expectFocusOn(page, locator, message) {
  for (let tries = 0; tries < 20 && !(await focused(locator).catch(() => false)); tries++) await page.waitForTimeout(50)
  assert.ok(await focused(locator).catch(() => false), message)
}
try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('Ein Absatz zum Ändern.', { x: 50, y: 760, size: 12, font })
  await p.goto(baseURL ?? 'http://localhost:5199')
  await p.evaluate(() => localStorage.removeItem('pdf-editor.foilPanel'))
  await pdfInput(p).setInputFiles({ name: 'tastatur.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(p)

  // File menu and its drafts list: arrows walk, Esc goes back to the file button.
  const file = p.locator('.bar-file')
  await file.focus(); await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('menuitem', { name: 'PDF öffnen …' }), 'file menu starts on its first item')
  await p.keyboard.press('Escape'); await expectFocus(file, 'Esc returns to the file button')
  // T39.10: „Scannen …“ stands between „PDF öffnen …“ and „Zuletzt bearbeitet …“.
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown')
  await expectFocus(p.getByRole('menuitem', { name: /^Zuletzt bearbeitet/ }), 'arrows reach the drafts entry')
  await p.keyboard.press('Enter')
  await expectFocus(p.locator('.drafts-menu [role="menuitem"]').first(), 'drafts list starts on its first entry')
  await p.keyboard.press('Escape'); await expectFocus(file, 'Esc in the drafts list returns to the file button')

  // „Mehr“: Esc back to „Mehr“, Tab leaves the menu closed.
  const more = p.getByRole('button', { name: 'Mehr', exact: true })
  await more.focus(); await p.keyboard.press('Enter'); await p.keyboard.press('ArrowDown')
  await expectFocus(p.getByRole('menuitem', { name: /^Ellipse/ }), 'arrow walks the menu')
  await p.keyboard.press('Escape'); await expectFocus(more, 'Esc returns to „Mehr“')

  // Export dialog: Esc closes and returns to „Exportieren“.
  const exportButton = p.getByRole('button', { name: 'Exportieren', exact: true })
  await exportButton.focus(); await p.keyboard.press('Enter'); await exportDialog(p).waitFor()
  await p.keyboard.press('Escape'); await exportDialog(p).waitFor({ state: 'detached' })
  await expectFocus(exportButton, 'closing the export dialog returns to „Exportieren“')

  // T26.5: a click with Kommentieren opens the note; letters typed right away are text for it, never tool keys.
  await chooseTool(p, 'Kommentieren')
  const sheet = await p.locator('.pages .page').first().boundingBox()
  await p.mouse.click(sheet.x + sheet.width * .5, sheet.y + sheet.height * .5)
  await p.keyboard.type('rkus', { delay: 20 })
  const note = p.getByRole('textbox', { name: 'Kommentartext' })
  await expectFocus(note, 'the click opens the note with the focus in it')
  assert.equal(await topBar(p).getByRole('button', { name: 'Kommentieren', exact: true }).getAttribute('aria-pressed'), 'true', 'typing right after the click switches no tool')
  assert.equal(await p.getByRole('dialog').count(), 0, 'and opens no signature pad')
  assert.match(await note.inputValue(), /s$/, 'the letters land in the note')
  await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.press('Backspace')
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
  assert.equal(await p.locator('.comment-pin').count(), 0, 'the emptied note leaves no comment')
  await returnToSelection(p)

  // Foil panel: the toggle the user pressed keeps the focus; lifting moves it to the banner, laying back returns it to the switch
  // (T26.7: the switch comes with the first entry on the foil; T26.13: the banner).
  await chooseTool(p, 'Kommentieren')
  await p.mouse.click(sheet.x + sheet.width * .3, sheet.y + sheet.height * .3)
  await p.keyboard.type('Kaution', { delay: 20 })
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
  assert.equal(await p.locator('.comment-pin').count(), 1, 'one entry on the foil')
  await returnToSelection(p)
  await p.getByRole('button', { name: 'Auf der Folie einklappen' }).focus(); await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('button', { name: /^Auf der Folie:/ }), 'collapsing focuses the expand button')
  await p.keyboard.press('Enter'); await expectFocus(p.getByRole('button', { name: 'Auf der Folie einklappen' }), 'expanding focuses the collapse button')
  const lift = p.getByRole('switch', { name: 'Folie abheben' })
  const back = p.locator('.lift-banner').getByRole('button', { name: 'Folie wieder auflegen', exact: true })
  await lift.focus(); await p.keyboard.press(' '); await p.locator('.lift-banner').waitFor()
  await expectFocus(back, 'T26.13: lifting moves the focus to the way back')
  await p.keyboard.press('Escape'); await p.locator('.lift-banner').waitFor({ state: 'detached' })
  await expectFocus(lift, 'Esc lays the foil back, the focus returns to the switch')
  assert.equal(await lift.getAttribute('aria-checked'), 'false')

  // A key for a locked tool says why at its button (here: lifted foil locks the tools).
  await p.keyboard.press(' '); await p.locator('.lift-banner').waitFor()
  await p.keyboard.press('t')
  await p.locator('.lock-hint[data-visible]').filter({ hasText: 'Die Folie ist abgehoben.' }).waitFor()
  await expectFocus(back, 'the hint does not take the focus')
  await p.keyboard.press('Escape'); await p.locator('.lift-banner').waitFor({ state: 'detached' })

  // Text ändern: Tab reaches the ways out, Esc there goes back into the text.
  await chooseTool(p, 'Text ändern')
  const paragraph = p.locator('.source-run-hit').first()
  await paragraph.focus(); await p.keyboard.press('Enter')
  await expectFocus(inlineInput(p), 'Enter opens the paragraph with the focus in it')
  await p.keyboard.press('ControlOrMeta+End'); await p.keyboard.insertText(' und noch viel mehr Text'.repeat(60))
  await p.locator('.source-ways').waitFor()
  await p.keyboard.press('Tab'); await expectFocus(p.locator('.source-way').first(), 'Tab reaches the first way out')
  await p.keyboard.press('Escape'); await expectFocus(inlineInput(p), 'Esc in the ways goes back to the text')
  await p.keyboard.press('ControlOrMeta+a'); await p.keyboard.insertText('Ein Absatz zum Ändern.')
  await p.keyboard.press('Escape')
  await p.getByRole('button', { name: 'Text ändern beenden', exact: true }).click()
  await p.locator('.source-correction').waitFor({ state: 'detached' })
  await returnToSelection(p)

  // Phone: the foil sheet takes the focus and gives it back to its counter.
  await p.setViewportSize({ width: 390, height: 844 })
  // Until the browser reports the phone width, the desktop panel is still open: wait for the sheet's closed start.
  const counter = p.locator('.bar-foil[aria-expanded="false"]')
  await counter.waitFor()
  await counter.focus(); await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('button', { name: 'Auf der Folie einklappen' }), 'the opened sheet takes the focus')
  assert.ok(await p.locator('.sheet-scrim').isVisible(), 'the page behind the sheet is dimmed')
  await p.keyboard.press('Escape'); await expectFocus(counter, 'Esc closes the sheet back to its counter')
  assert.equal(await p.locator('.sheet-scrim').isVisible(), false)
  // T25.4: the tabs rest under the sheet; lifting closes it and the banner takes the focus, laying back returns it to the counter.
  await counter.focus(); await p.keyboard.press('Enter')
  await expectFocus(p.getByRole('button', { name: 'Auf der Folie einklappen' }), 'the reopened sheet takes the focus')
  assert.equal(await p.locator('.tab-dock').getAttribute('inert'), '', 'the tabs are out of reach under the sheet')
  await p.getByRole('switch', { name: 'Folie abheben' }).focus(); await p.keyboard.press('Enter')
  await p.locator('#foil-panel').waitFor({ state: 'detached' })
  await expectFocus(p.locator('.lift-banner').getByRole('button', { name: 'Folie wieder auflegen', exact: true }), 'lifting closes the sheet, the banner takes the focus')
  assert.equal(await p.locator('.tab-dock').getAttribute('inert'), null, 'without the sheet the tabs are back')
  await p.keyboard.press('Enter')
  await p.locator('.lift-banner').waitFor({ state: 'detached' })
  await expectFocus(p.locator('.bar-foil'), 'laid back, the focus returns to the counter')

  // T24.7: the page rail's tab stop is the page in view, also after a click left the focus on another page;
  // „Text ändern“ starts on the page in view.
  const r = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  await withSingleKeys(r)
  collectErrors(r, errors)
  const three = await PDFDocument.create(), helvetica = await three.embedFont(StandardFonts.Helvetica)
  for (let n = 1; n <= 3; n++) three.addPage([595, 842]).drawText(`Absatz auf Seite ${n}.`, { x: 50, y: 760, size: 12, font: helvetica })
  await r.goto(baseURL ?? 'http://localhost:5199')
  await pdfInput(r).setInputFiles({ name: 'drei.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await three.save()) })
  await pageReady(r)
  const railStop = () => r.evaluate(() => document.querySelector('.page-rail .rail-page[tabindex="0"]')?.getAttribute('aria-label'))
  const scrollPages = async top => {
    await r.locator('.pages').evaluate((el, to) => { el.scrollTop = to === 'end' ? el.scrollHeight : 0 }, top)
    await r.waitForFunction(to => document.querySelector('.rail-page[aria-current="page"]')?.getAttribute('aria-label') === to, top === 'end' ? 'Seite 3' : 'Seite 1')
  }
  assert.equal(await railStop(), 'Seite 1')
  await r.getByRole('navigation', { name: 'Seiten', exact: true }).getByRole('button', { name: 'Seite 3', exact: true }).click()
  await r.waitForFunction(() => document.querySelector('.rail-page[aria-current="page"]')?.getAttribute('aria-label') === 'Seite 3')
  assert.equal(await railStop(), 'Seite 3', 'after the jump the tab stop is the page jumped to')
  await scrollPages('top')
  assert.equal(await railStop(), 'Seite 1', 'scrolled back, the tab stop follows the page in view although the focus stayed on „Seite 3“')
  await r.getByRole('button', { name: 'Exportieren', exact: true }).focus()
  await r.keyboard.press('Tab')
  await expectFocusOn(r, r.getByRole('button', { name: 'Seite 1', exact: true }), 'Tab reaches the rail on the page in view')
  await chooseTool(r, 'Text ändern')
  await r.locator('.source-page-count').filter({ hasText: 'Seite 1 von 3' }).waitFor({ state: 'attached' })
  await r.getByRole('button', { name: 'Text ändern beenden', exact: true }).click()
  await r.locator('.source-correction').waitFor({ state: 'detached' })
  await pageReady(r)
  // The document view first returns to the page it showed; then the reader scrolls on.
  await r.waitForFunction(() => document.querySelector('.rail-page[aria-current="page"]')?.getAttribute('aria-label') === 'Seite 1')
  await r.waitForTimeout(300)
  await scrollPages('end')
  await chooseTool(r, 'Text ändern')
  await r.locator('.source-page-count').filter({ hasText: 'Seite 3 von 3' }).waitFor({ state: 'attached' })
  // T25.5: opened by its key, Text ändern starts on the first paragraph of the page in view, not in the bar.
  await r.getByRole('button', { name: 'Text ändern beenden', exact: true }).click()
  await r.locator('.source-correction').waitFor({ state: 'detached' })
  await pageReady(r)
  await r.keyboard.press('e')
  await r.locator('.source-run-hit').first().waitFor()
  await expectFocusOn(r, r.getByRole('button', { name: 'Zeile auswählen: Absatz auf Seite 3.', exact: true }), 'E puts the focus on the first paragraph of the page in view')
  await r.keyboard.press('Shift+Tab')
  assert.ok(await r.evaluate(() => !document.activeElement?.classList.contains('source-run-hit')), 'Shift+Tab leaves the paragraphs for the panel and bar before them')
  await r.close()
  assert.deepEqual(errors, [])
  console.log('PASS focus: file menu, drafts menu, „Mehr“, export dialog, letters after a comment click stay in the note, foil panel and lift, locked key hint, ways out in Text ändern, phone foil sheet with scrim, rail tab stop, „Text ändern“ on the page in view and E on its first paragraph')
} catch (error) {
  console.error('Browser errors:', errors)
  await p.screenshot({ path: (process.env.SMOKE_ARTIFACT_DIR ?? '.') + '/focus-failure.png', fullPage: true }).catch(() => undefined)
  throw error
} finally { await browser.close() }
})
