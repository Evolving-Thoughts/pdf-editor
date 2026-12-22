// T21.2: shell bar with tasks, „Mehr“, single keys, page rail, zoom names and responsive controls.
// T21.4: on phones the same buttons as a tab bar at the bottom, zoom and history in a slim row, sheets, fit to width, pin targets.
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { PDFDocument } from 'pdf-lib'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chooseTool, closePages, collectErrors, exportProtect, exportSizeOption, fileMenu, foilGrip, openDrafts, openPicker, PHONE_TABS, returnToSelection, SAVE_DRAFT, tabBar, task, togglePages, topBar, withSingleKeys } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('editor-layout', async ({ launchBrowser, baseURL }) => {
const out = process.env.SMOKE_ARTIFACT_DIR
if (out) mkdirSync(out, { recursive: true })
const browser = await launchBrowser()
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 } })
  await withSingleKeys(page)
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://127.0.0.1:5240')
  const bar = topBar(page)
  // T21.5: without a PDF the start page promises, explains and offers opening; the title names the app.
  const start = page.locator('main.start')
  assert.equal(await start.getByRole('heading', { level: 1 }).innerText(), 'Deine PDF verlässt dieses Gerät nicht.')
  assert.equal(await start.getByRole('button', { name: 'PDF öffnen', exact: true }).count(), 1, 'Without a PDF the start page offers opening')
  assert.equal(await start.getByRole('heading', { name: 'Vorhandenen Text wirklich ändern – nicht nur überdecken.' }).count(), 1)
  assert.equal(await start.getByRole('heading', { name: 'Zuletzt bearbeitet', exact: true }).count(), 1)
  assert.equal(await start.locator('.steps-caps li').count(), 3, 'Three steps: original, foil, finished PDF')
  assert.equal(await page.title(), 'PDF-Editor')
  assert.equal(await bar.getByRole('button', { name: 'Exportieren', exact: true }).count(), 0, 'Without a PDF there is nothing to export')
  const chooser = page.waitForEvent('filechooser')
  await start.getByRole('button', { name: 'PDF öffnen', exact: true }).click()
  await (await chooser).setFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
  await page.waitForSelector('.page canvas')
  assert.equal(await page.title(), 'PDF-Editor', 'The tab title names no file: it would land in the browser history unsealed (Claude 5)')
  assert.ok((await page.evaluate(() => document.querySelector('.bar-file')?.dataset.tip ?? '')).startsWith('zweiseitig.pdf'), 'The file menu names the open file')

  const tasks = bar.getByRole('group', { name: 'Aufgabe', exact: true })
  for (const [name, key] of [['Ausfüllen', 'T'], ['Unterschreiben', 'U'], ['Kommentieren', 'K']]) {
    const button = tasks.getByRole('button', { name, exact: true })
    assert.equal(await button.count(), 1, `Task in front: ${name}`)
    assert.equal(await button.getAttribute('aria-keyshortcuts'), key)
  }
  assert.equal(await bar.getByRole('button', { name: 'Text ändern', exact: true }).getAttribute('aria-keyshortcuts'), 'E')
  assert.equal(await bar.locator('.toolbar-tools, .toolbar-group-label').count(), 0, 'The old second tool row is gone')

  // „Mehr“ follows the menu pattern and shows every key.
  const more = bar.getByRole('button', { name: 'Mehr', exact: true })
  await more.click()
  const menu = page.getByRole('menu', { name: 'Weitere Werkzeuge' })
  const items = menu.getByRole('menuitem')
  const expectedItems = ['Rechteck', 'Ellipse', 'Linie', 'Pfeil', 'Bild einfügen', 'Symbol', 'Stempel', 'Formularfeld', 'Markieren', 'Stift', 'Radierer', 'Schwärzen', 'Tabelle exportieren', 'Text erkennen', 'Hilfe']
  assert.deepEqual(await items.evaluateAll(list => list.map(item => item.querySelector('.menu-label').textContent)), expectedItems)
  const keys = await items.evaluateAll(list => list.map(item => [item.getAttribute('aria-keyshortcuts'), item.querySelector('kbd')?.textContent]))
  for (const [aria, shown] of keys) assert.ok(aria && aria === shown, 'Every entry shows its key')
  assert.equal(new Set(keys.map(([aria]) => aria)).size, keys.length, 'Keys do not collide')
  for (const [name, key] of [['Schwärzen', 'S'], ['Rechteck', 'R'], ['Markieren', 'M']])
    assert.equal(await menu.getByRole('menuitem', { name, exact: true }).getAttribute('aria-keyshortcuts'), key)
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'RechteckR', 'Opening focuses the first entry')
  await page.keyboard.press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'EllipseO')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'HilfeF1', 'Arrows wrap around to „Hilfe“, the last entry (T26.17)')
  await page.keyboard.press('Escape')
  assert.equal(await menu.count(), 0)
  assert.equal(await more.evaluate(el => el === document.activeElement), true, 'Escape returns focus to „Mehr“')

  // The last tool from „Mehr“ becomes the fifth button and is remembered per device. Its place is fixed (T22.2).
  const tasksLeft = async () => (await bar.getByRole('button', { name: 'Text ändern', exact: true }).boundingBox()).x
  const emptySlot = await tasksLeft()
  await chooseTool(page, 'Rechteck')
  assert.ok(Math.abs(await tasksLeft() - emptySlot) < 1, 'The fifth button appears in its own place without shifting the tasks')
  const recent = bar.getByRole('button', { name: 'Zuletzt: Rechteck', exact: true })
  assert.equal(await recent.getAttribute('aria-pressed'), 'true')
  await recent.click()
  assert.equal(await recent.getAttribute('aria-pressed'), 'false', 'Clicking the active tool returns to selection')

  // Single keys, but not while typing.
  await page.keyboard.press('k')
  assert.equal(await tasks.getByRole('button', { name: 'Kommentieren', exact: true }).getAttribute('aria-pressed'), 'true')
  await page.keyboard.press('k')
  assert.equal(await tasks.getByRole('button', { name: 'Kommentieren', exact: true }).getAttribute('aria-pressed'), 'false', 'The same key returns to selection')
  await page.keyboard.press('s')
  // T22.2: Schwärzen brings its own bar, so it does not take the fifth button; the slot keeps Rechteck.
  await page.locator('.redaction-bar').waitFor()
  assert.equal(await bar.getByRole('button', { name: 'Zuletzt: Schwärzen', exact: true }).count(), 0, 'Redaction takes no fifth button')
  assert.equal(await bar.getByRole('button', { name: 'Zuletzt: Rechteck', exact: true }).count(), 1, 'The fifth button keeps the previous tool')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+f')
  await page.getByRole('textbox', { name: 'Suchtext', exact: true }).fill('tuk')
  assert.equal(await bar.locator('.bar-tasks [aria-pressed="true"]').count(), 0, 'Letters typed into a field are text, not tools')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Suchen', null, { timeout: 2000 })
    .catch(() => assert.fail('Closing search returns to the magnifier'))

  // Zoom names, the announced value and fit to width.
  const zoom = bar.getByRole('group', { name: 'Zoom', exact: true })
  assert.equal(await zoom.locator('output[aria-live="polite"]').textContent(), '100 %')
  await zoom.getByRole('button', { name: 'Vergrößern', exact: true }).click()
  assert.equal(await zoom.locator('output').textContent(), '125 %')
  await zoom.getByRole('button', { name: 'Verkleinern', exact: true }).click()
  // T25.6: down to a quarter for the overview, and no further.
  for (let step = 0; step < 4; step++) await zoom.getByRole('button', { name: 'Verkleinern', exact: true }).click()
  assert.equal(await zoom.locator('output').textContent(), '25 %', 'Zooming out stops at 25 %')
  await zoom.getByRole('button', { name: 'An Breite anpassen', exact: true }).click()
  const fitted = await page.evaluate(() => {
    const pages = document.querySelector('.pages'), sheet = pages.querySelector('.page')
    return { free: pages.clientWidth - sheet.getBoundingClientRect().width, zoom: document.querySelector('.zoom-label').textContent }
  })
  assert.ok(fitted.free >= 24 && fitted.free <= 60, `Fit to width fills the document area (${JSON.stringify(fitted)})`)
  // T26.13: from the fitted zoom the steps land on the quarter steps again, so 100 % is reachable.
  const passed = []
  for (let step = 0; step < 8 && !passed.includes('100 %'); step++) {
    await zoom.getByRole('button', { name: 'Verkleinern', exact: true }).click()
    passed.push(await zoom.locator('output').textContent())
  }
  assert.ok(passed.includes('100 %'), `Zooming out after „Breite“ reaches 100 % (${passed.join(', ')}; fitted ${fitted.zoom})`)
  await zoom.getByRole('button', { name: 'An Breite anpassen', exact: true }).click()

  // Page rail: every page, the current one marked, a click jumps.
  const rail = page.getByRole('navigation', { name: 'Seiten', exact: true })
  assert.equal(await rail.getByRole('button').count(), 2)
  assert.equal(await rail.getByRole('button', { name: 'Seite 1', exact: true }).getAttribute('aria-current'), 'page')
  await rail.getByRole('button', { name: 'Seite 2', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.rail-page[aria-current="page"]')?.getAttribute('aria-label') === 'Seite 2')
  const second = await page.evaluate(() => {
    const pages = document.querySelector('.pages')
    return pages.querySelector('.page[data-page-index="1"]').getBoundingClientRect().top - pages.getBoundingClientRect().top
  })
  assert.ok(Math.abs(second - 12) < 4, 'Rail click brings the page to the top')
  await page.waitForFunction(() => [...document.querySelectorAll('.rail-sheet canvas')].filter(canvas => canvas.width > 0).length === 2)
  await zoom.getByRole('button', { name: 'Vergrößern', exact: true }).click()
  await page.reload()
  await page
    .locator('input[type=file][accept="application/pdf"]')
    .setInputFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
  await page.waitForSelector('.page canvas')
  assert.equal(await bar.getByRole('button', { name: 'Zuletzt: Rechteck', exact: true }).count(), 1, 'The fifth button survives a reload')

  // One row from 1440 px; up to 1439 two rows, so the file name has room.
  for (const width of [1440, 1280]) {
    await page.setViewportSize({ width, height: 960 })
    const rows = await bar.evaluate(header => {
      const boxes = [...header.querySelectorAll('button, output')].filter(el => el.offsetParent && !el.closest('[role="menu"], .drafts-menu, .symbol-popover')).map(el => el.getBoundingClientRect())
      return { spread: Math.max(...boxes.map(b => b.top + b.height / 2)) - Math.min(...boxes.map(b => b.top + b.height / 2)), height: header.getBoundingClientRect().height }
    })
    if (width >= 1440) assert.ok(rows.spread < 2 && rows.height <= 60, `The bar is one row at ${width}px (${JSON.stringify(rows)})`)
    else assert.ok(rows.height > 80, `The bar is two rows at ${width}px (${JSON.stringify(rows)})`)
    assert.ok(await bar.locator('.bar-file .file-info').evaluate(el => el.scrollWidth <= el.clientWidth), `The file name stays readable beside the fifth button at ${width}px`)
  }

  for (const width of [1440, 1280, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: width <= 390 ? 844 : 960 })
    // The tasks move between the top bar and the phone tab bar: wait until the app has laid out for this width.
    await page.waitForFunction(() => (innerWidth <= 640) === !document.querySelector('header .bar-tasks'))
    await page.waitForTimeout(50)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `No page overflow at ${width}px`)
    for (const button of await page.locator('header button').all()) {
      if (!(await button.isVisible())) continue
      const box = await button.boundingBox()
      assert.ok(box.x >= 0 && box.x + box.width <= width + 1, `Control stays within viewport at ${width}px`)
      assert.ok(box.height >= 44, 'Main toolbar controls retain 44px touch targets')
    }
    assert.ok((await page.locator('.workspace').boundingBox()).height >= 200, `Document remains usable at ${width}px`)
    // T23.6: below 1024 px the open foil panel takes the rail's room.
    const panelOpen = await page.locator('.editor-body > .foil-panel:not([data-collapsed])').count() > 0
    const railShown = width > 640 && !(width < 1024 && panelOpen)
    assert.equal(await rail.isVisible(), railShown, `Page rail ${railShown ? 'shown' : 'hidden'} at ${width}px${panelOpen ? ' with the panel open' : ''}`)
    if (width <= 640) {
      // One tool logic, phone arrangement: file, search and export on top, tasks at the bottom.
      const tabs = tabBar(page)
      const tabsBox = await tabs.boundingBox()
      assert.ok(Math.abs(tabsBox.y + tabsBox.height - 844) <= 1, `Tab bar sits at the bottom at ${width}px (${JSON.stringify(tabsBox)})`)
      const visibleTabs = []
      for (const button of await tabs.getByRole('button').all()) {
        if (!(await button.isVisible())) continue
        const box = await button.boundingBox()
        assert.ok(box.width >= 44 && box.height >= 44, `Tab ${await button.getAttribute('aria-label') ?? await button.innerText()} is a 44px target at ${width}px`)
        visibleTabs.push((await button.innerText()).trim())
      }
      assert.deepEqual(visibleTabs, PHONE_TABS, `Five tabs with icon and label at ${width}px`)
      // T23.4: short words at the 12 px floor, on one line and whole; the name keeps the full wording and contains the word seen (WCAG 2.5.3).
      const labels = await tabs.locator('.bar-task').evaluateAll(list => list.filter(b => b.offsetParent).map(b => {
        const label = b.querySelector('.bar-label'), style = getComputedStyle(b)
        return { text: label.textContent, size: parseFloat(getComputedStyle(label).fontSize), height: label.getBoundingClientRect().height,
          room: b.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight), need: label.scrollWidth }
      }))
      for (const label of labels) assert.ok(label.size >= 12 && label.height < 20 && label.need <= label.room, `Tab „${label.text}“ readable and whole at ${width}px (${JSON.stringify(label)})`)
      for (const [name, word] of [['Unterschreiben', 'Signieren'], ['Kommentieren', 'Notiz']])
        assert.equal(await tabs.getByRole('button', task(name)).getAttribute('aria-label'), `${name} (${word})`, `The tab „${word}“ keeps its full name at ${width}px`)
      // T23.4: the tab bar comes after the page and the footer in the focus order, as it is seen; the top bar holds no tasks.
      assert.equal(await page.locator('header .bar-tasks').count(), 0, `No tasks in the top bar at ${width}px`)
      assert.equal(await page.locator('.bar-tasks').count(), 1, `One tab bar at ${width}px`)
      assert.equal(await tabs.evaluate(el => !!(document.querySelector('.app-footer').compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)), true,
        `The tab bar follows the footer at ${width}px`)
      assert.ok((await bar.getByRole('button', { name: 'Suchen', exact: true }).boundingBox()).y < 56, `Suchen in the top row at ${width}px`)
      // T22.6: „Exportieren“ sits within thumb reach, at the right of the save line just above the tabs.
      // T22.7: it also sits there in the DOM (in the footer, after the save line), so the focus order follows what is seen.
      assert.equal(await bar.getByRole('button', { name: 'Exportieren', exact: true }).count(), 0, `Exportieren is not in the top bar at ${width}px`)
      const footerExport = page.locator('.app-footer').getByRole('button', { name: 'Exportieren', exact: true })
      // T26.10: the row above the tabs is foil, zoom, then „Exportieren“; the save line moved under the file name.
      assert.equal(await footerExport.evaluate(button => !!(button.closest('.app-footer').querySelector('.view-dock').compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING)), true,
        `Exportieren follows the zoom row in the focus order at ${width}px`)
      assert.equal(await page.locator('header #draft-save-status').count(), 1, `The save line stands in the head at ${width}px`)
      const exportBox = await footerExport.boundingBox()
      assert.ok(exportBox.y + exportBox.height <= tabsBox.y && exportBox.y >= tabsBox.y - 56 && exportBox.x + exportBox.width <= width,
        `Exportieren just above the tab bar at ${width}px (${JSON.stringify(exportBox)})`)
      assert.ok((await bar.locator('.bar-file').boundingBox()).y < 56, `File menu in the top row at ${width}px`)
      for (const name of ['Rückgängig', 'Wiederholen', 'Verkleinern', 'Vergrößern', 'An Breite anpassen'])
        assert.equal(await bar.getByRole('button', { name, exact: true }).isVisible(), true, `${name} stays reachable at ${width}px`)
      const workspace = await page.locator('.workspace').boundingBox()
      assert.ok(workspace.height >= 844 * 0.6, `The document gets most of the height at ${width}px (${workspace.height})`)
      assert.ok(workspace.y + workspace.height <= tabsBox.y + 1, 'The tab bar never covers the document')
      // „Mehr“ as a sheet above the tab bar, focus back on Escape.
      await tabs.getByRole('button', { name: 'Mehr', exact: true }).click()
      const sheet = await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).boundingBox()
      assert.ok(sheet.x <= 1 && sheet.width >= width - 1 && sheet.y >= 0 && sheet.y + sheet.height <= tabsBox.y + 1, `„Mehr“ opens as a full sheet at ${width}px (${JSON.stringify(sheet)})`)
      await page.keyboard.press('Escape')
      assert.equal(await tabs.getByRole('button', { name: 'Mehr', exact: true }).evaluate(el => el === document.activeElement), true, 'Escape returns focus to „Mehr“ on phones')
      await bar.locator('.bar-file').click()
      const fileSheet = await page.getByRole('menu', { name: 'Datei' }).boundingBox()
      assert.ok(fileSheet.x >= 0 && fileSheet.x + fileSheet.width <= width + 1 && fileSheet.width >= width - 20 && fileSheet.y + fileSheet.height <= 844, `File menu spans the width at ${width}px`)
      await page.keyboard.press('Escape')
      assert.equal(await bar.locator('.bar-file').evaluate(el => el === document.activeElement), true, 'Escape returns focus to the file menu on phones')
    } else assert.equal(await tabBar(page).evaluate(el => getComputedStyle(el).position), 'static', `Tasks stay in the bar at ${width}px`)
    // T25.6: „Mehr“ is a word, not only „···“, wherever the tasks show their names.
    if (width > 760) assert.equal(await bar.locator('.more-menu .bar-label').evaluate(el => el.getBoundingClientRect().width > 20 && getComputedStyle(el).clipPath === 'none'), true, `„Mehr“ shows its word at ${width}px`)
    await openDrafts(page)
    const menuBox = await page.locator('.drafts-menu').boundingBox()
    assert.ok(menuBox.x >= 0 && menuBox.x + menuBox.width <= width + 1, `Draft menu stays on screen at ${width}px`)
    await page.keyboard.press('Escape')
    await bar.getByRole('button', { name: 'Mehr', exact: true }).click()
    const moreBox = await page.getByRole('menu', { name: 'Weitere Werkzeuge' }).boundingBox()
    assert.ok(moreBox.x >= 0 && moreBox.x + moreBox.width <= width + 1, `„Mehr“ stays on screen at ${width}px`)
    await page.keyboard.press('Escape')
    await openPicker(page, 'Symbol')
    const symbols = page.locator('.symbol-popover')
    await symbols.waitFor({ state: 'visible' })
    const symbolBox = await symbols.boundingBox()
    assert.ok(symbolBox.x >= 0 && symbolBox.x + symbolBox.width <= width + 1, `Symbol menu stays on screen at ${width}px`)
    if (width <= 640) assert.ok(symbolBox.y + symbolBox.height <= (await tabBar(page).boundingBox()).y + 1, 'Symbols open above the tab bar')
    await symbols.getByRole('button', { name: 'Symbol ✓', exact: true }).click()
    if (width <= 640) assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'Mehr', 'Without its own button the picker hands focus back to „Mehr“')
    // On phones the fifth button is not shown (tab bar keeps five entries), so read its state directly.
    const symbolButton = bar.locator('[aria-label="Zuletzt: Symbol auswählen"]')
    assert.equal(await symbolButton.getAttribute('aria-pressed'), 'true')
    await returnToSelection(page)
    assert.equal(await symbolButton.getAttribute('aria-pressed'), 'false')
  }
  await page.setViewportSize({ width: 1440, height: 960 })
  await page.keyboard.press('Control+f')
  await page.locator('.search-window').waitFor({ state: 'visible' })
  await page.keyboard.press('Escape')
  await togglePages(page)
  assert.equal(await tasks.count(), 0, 'Editing tools are hidden in page manager as before')
  assert.equal(await bar.getByRole('button', { name: 'Vergrößern', exact: true }).count(), 0, 'Editor zoom stays hidden in page manager')
  assert.equal(await rail.count(), 0, 'The page manager brings its own page list')
  await closePages(page)
  assert.equal(await tasks.count(), 1, 'Returning restores all editing tools')
  await fileMenu(page, 'Dokumentinfo …')
  await page.getByRole('dialog', { name: 'Dokumentinfo', exact: true }).waitFor()
  await page.keyboard.press('t')
  assert.equal(await tasks.getByRole('button', { name: 'Ausfüllen', exact: true }).getAttribute('aria-pressed'), 'false', 'Keys stay with an open dialog')
  await page.getByRole('dialog', { name: 'Dokumentinfo', exact: true }).getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await bar.locator('.bar-file').click()
  assert.equal(await page.getByRole('menu', { name: 'Datei' }).getByRole('menuitem', { name: SAVE_DRAFT, exact: true }).count(), 1)
  await page.keyboard.press('Escape')
  assert.equal(await bar.getByRole('button', { name: 'Mit Passwort exportieren', exact: false }).count(), 0)
  await bar.getByRole('button', { name: 'Exportieren', exact: true }).click()
  await page.locator('.export-dialog').waitFor({ state: 'visible' })
  // T26.13: at most three decisions at once – the name, „Weitere Einstellungen“ and the download (T39.7: „Teilen …“ and „Drucken …“ are the same step by another way); size and password wait inside.
  const choices = await page.locator('.export-dialog form').evaluate(form => [...form.querySelectorAll('input, select, button')].filter(el => el.checkVisibility()).map(el => el.getAttribute('aria-label') || el.textContent.trim() || el.id))
  assert.equal(await page.locator('.export-size:visible').count(), 0, `Output, file size and cleanup wait under „Weitere Einstellungen“: ${choices}`)
  assert.ok(choices.filter(name => !['Abbrechen', 'Teilen …', 'Drucken …'].includes(name)).length <= 3, `At most three decisions: ${JSON.stringify(choices)}`)
  assert.match(await page.getByRole('button', { name: /^Weitere Einstellungen/ }).innerText(), /Nicht optimiert · ohne Passwort/)
  assert.equal(await exportSizeOption(page, 'images').isChecked(), false)
  assert.equal(await exportProtect(page).isChecked(), false)
  assert.equal(await page.locator('header').getAttribute('inert'), '', 'Toolbar stays inert during export')
  await page.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  if (out) {
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.screenshot({ path: join(out, 'editor-desktop-dark.png') })
    await page.emulateMedia({ colorScheme: 'light' })
    await page.screenshot({ path: join(out, 'editor-desktop-light.png') })
    await page.setViewportSize({ width: 390, height: 844 })
    await page.screenshot({ path: join(out, 'editor-mobile.png') })
  }
  // The native-field switch lives in the footer, but still controls the same layer.
  await page.setViewportSize({ width: 1440, height: 960 })
  const formDoc = await PDFDocument.create()
  const sheet = formDoc.addPage([600, 800])
  const field = formDoc.getForm().createTextField('Name')
  field.setText('Ada')
  field.addToPage(sheet, { x: 40, y: 690, width: 250, height: 28 })
  await page
    .locator('input[type=file][accept="application/pdf"]')
    .setInputFiles({ name: 'layout-form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await formDoc.save()) })
  const toggle = page.locator('.drawing-footer').getByRole('checkbox', { name: 'Felder hervorheben', exact: true })
  await toggle.waitFor({ state: 'visible' })
  await toggle.uncheck()
  assert.equal(await page.locator('.native-form-layer.highlighted').count(), 0)
  await toggle.check()
  assert.equal(await page.locator('.native-form-layer.highlighted').count(), 1)
  assert.equal(await page.locator('.pages').getByRole('textbox', { name: 'Name', exact: true }).inputValue(), 'Ada')
  // T28.6: on phones the switch is no row of its own – at most two bars stand at the bottom (the row over the tabs and the tabs);
  // it waits in the file menu as a checked entry.
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    // The phone layout follows the resize one render later: wait for its tab bar, not any bar (the desktop's is 527 px wide).
    await page.locator('.tab-dock .bar-tasks').waitFor()
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Native footer stays within ${width}px`)
    assert.ok((await page.locator('.workspace').boundingBox()).height >= 200)
    assert.equal(await page.locator('.drawing-footer').count(), 0, `no row for „Felder hervorheben“ at ${width}`)
    const bottom = await page.evaluate(() => [...document.querySelectorAll('.app-footer, .bar-tasks')].map(el => el.getBoundingClientRect()).map(r => ({ top: r.top, height: r.height })))
    assert.ok(bottom[0].height <= 48.5, `the row over the tabs stays one bar with form fields at ${width} (${JSON.stringify(bottom)})`)
    await topBar(page).locator('.bar-file').click()
    const entry = page.getByRole('menu', { name: 'Datei' }).getByRole('menuitemcheckbox', { name: 'Felder hervorheben', exact: true })
    assert.equal(await entry.getAttribute('aria-checked'), 'true', `„Felder hervorheben“ is a checked entry in the file menu at ${width}`)
    await entry.click()
    assert.equal(await page.locator('.native-form-layer.highlighted').count(), 0, `the file menu entry switches the highlight off at ${width}`)
    await topBar(page).locator('.bar-file').click()
    await page.getByRole('menu', { name: 'Datei' }).getByRole('menuitemcheckbox', { name: 'Felder hervorheben', exact: true }).click()
    assert.equal(await page.locator('.native-form-layer.highlighted').count(), 1, `and on again at ${width}`)
  }
  // T28.8: with the foil lifted the entry is locked with its reason, as the footer row was inert.
  await chooseTool(page, 'Ausfüllen')
  const formSheet = await page.locator('.pages .page').first().boundingBox()
  await page.mouse.click(formSheet.x + formSheet.width / 2, formSheet.y + formSheet.height / 2)
  await page.locator('.textbox textarea').waitFor()
  await page.keyboard.type('Ada Lovelace')
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await foilGrip(page, 0).click()
  await foilGrip(page, 0, true).waitFor()
  await topBar(page).locator('.bar-file').click()
  const lockedEntry = page.getByRole('menu', { name: 'Datei' }).getByRole('menuitemcheckbox', { name: 'Felder hervorheben', exact: true })
  assert.equal(await lockedEntry.getAttribute('aria-disabled'), 'true', '„Felder hervorheben“ is locked while the foil is lifted')
  assert.match(await lockedEntry.evaluate(el => document.getElementById(el.getAttribute('aria-describedby'))?.textContent ?? ''), /Folie ist abgehoben/, 'and says why')
  await lockedEntry.click({ force: true })
  assert.equal(await lockedEntry.getAttribute('aria-checked'), 'true', 'a locked entry changes nothing')
  await page.locator('.lock-hint[data-visible]').filter({ hasText: 'Die Folie ist abgehoben.' }).waitFor()
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape')
  await page.getByRole('menu', { name: 'Datei' }).waitFor({ state: 'detached' })
  await foilGrip(page, 0, true).click()
  await foilGrip(page, 0).waitFor()
  await topBar(page).locator('.bar-file').click()
  assert.equal(await lockedEntry.getAttribute('aria-disabled'), null, 'laid back, the entry works again')
  assert.equal(await page.locator('.native-form-layer.highlighted').count(), 1, 'and the fields are still highlighted')
  await page.keyboard.press('Escape')
  await page.getByRole('menu', { name: 'Datei' }).waitFor({ state: 'detached' })

  // A phone opens the document fitted to its width; comment pins get a 44px target.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  collectErrors(phone, errors)
  await phone.goto(baseURL ?? 'http://127.0.0.1:5240')
  // T21.5 phone start: one column, opening before the explanation, the drawing scaled down.
  const startLayout = await phone.evaluate(() => {
    const box = selector => document.querySelector(selector).getBoundingClientRect()
    return { open: box('.start .drop-button'), steps: box('.steps-drawing'), overflow: document.documentElement.scrollWidth - innerWidth }
  })
  assert.ok(startLayout.open.bottom <= 844 && startLayout.open.top < startLayout.steps.top, `„PDF öffnen“ comes first on phones (${JSON.stringify(startLayout)})`)
  assert.ok(startLayout.steps.width <= 390 && startLayout.overflow <= 0, 'The drawing fits the phone width')
  await phone.locator('input[type=file][accept="application/pdf"]').setInputFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
  await phone.waitForSelector('.page canvas')
  const opened = await phone.evaluate(() => {
    const pages = document.querySelector('.pages'), sheet = pages.querySelector('.page').getBoundingClientRect()
    return { zoom: parseInt(document.querySelector('.zoom-label').textContent), fits: sheet.left >= pages.getBoundingClientRect().left && sheet.right <= pages.getBoundingClientRect().right, overflow: pages.scrollWidth - pages.clientWidth }
  })
  assert.ok(opened.zoom < 100 && opened.fits && opened.overflow <= 0, `The page opens fitted to the phone width (${JSON.stringify(opened)})`)
  await tabBar(phone).getByRole('button', task('Kommentieren')).tap()
  const sheet0 = await phone.locator('.page').first().boundingBox()
  await phone.touchscreen.tap(sheet0.x + 120, sheet0.y + 150)
  await phone.getByRole('textbox', { name: 'Kommentartext' }).fill('Hier')
  await phone.getByRole('button', { name: 'Fertig' }).tap()
  await tabBar(phone).getByRole('button', task('Kommentieren')).tap()
  const pin = await phone.locator('.comment-pin').first().boundingBox()
  assert.ok(pin.width < 44, 'The pin itself stays small on the page')
  const target = await phone.evaluate(([x, y]) => [[x - 21, y], [x + 21, y], [x, y - 21], [x, y + 21]].every(([px, py]) => document.elementFromPoint(px, py)?.closest('.comment-pin')),
    [pin.x + pin.width / 2, pin.y + pin.height / 2])
  assert.ok(target, 'Comment pins answer within a 44px target')
  await phone.locator('.app-footer').getByRole('button', { name: 'Exportieren', exact: true }).tap()
  await phone.locator('.export-dialog').waitFor({ state: 'visible' })
  assert.equal(await phone.locator('.tab-dock').getAttribute('inert'), '', 'The phone tab bar stays inert during export, like the top bar')
  await phone.getByRole('button', { name: 'Abbrechen', exact: true }).tap()
  await phone.close()

  assert.deepEqual(errors, [], 'No runtime errors')
  console.log('PASS T21.5 start page and title; T21.2/T21.4 shell bar: tasks, „Mehr“ menu with keys, fifth button, single keys, zoom, page rail, one row at 1440, six widths, touch targets; phone tab bar, sheets, fit to width, pin targets')
} finally {
  await browser.close()
}
})
