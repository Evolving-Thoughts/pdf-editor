import { fileURLToPath } from 'node:url'
import { chooseTool, collectErrors, openDrafts, pdfInput, SINGLE_KEYS_STORAGE, topBar } from './browser-helper.mjs'
// Focused regression checks for the labelled top grip, width buttons and
// document-wide, undoable drawing deletion. Uses a disposable browser context.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from './smoke-fixtures.mjs'

test('toolbar', async ({ launchBrowser, baseURL }) => {
const browser = await launchBrowser()
const artifacts = process.env.SMOKE_ARTIFACT_DIR
if (artifacts) mkdirSync(artifacts, { recursive: true })
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://localhost:5201')
  await pdfInput(page).setInputFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
  await page.waitForSelector('.page canvas')
  // T26.5: single keys start off, so no tooltip, no „Mehr“ row and no aria-keyshortcuts names a letter.
  const moreKeys = async () => {
    await topBar(page).getByRole('button', { name: 'Mehr', exact: true }).click()
    const menu = page.getByRole('menu', { name: 'Weitere Werkzeuge' })
    const rows = await menu.getByRole('menuitem').evaluateAll(items => items.map(item => [item.querySelector('.menu-label').textContent, item.getAttribute('aria-keyshortcuts'), item.querySelector('kbd')?.textContent ?? null]))
    await page.keyboard.press('Escape')
    return rows
  }
  for (const [command, key] of await topBar(page).locator('[data-command]').evaluateAll(buttons => buttons.map(button => [button.dataset.command, button.getAttribute('data-tip-key')])))
    assert.equal(key, null, `keys off: the tooltip names no key (${command})`)
  // T26.17: F1 for „Hilfe“ works without single keys, so it is the one key „Mehr“ still shows.
  for (const [name, shortcut, key] of await moreKeys())
    if (name === 'Hilfe') assert.ok(shortcut === 'F1' && key === 'F1', 'keys off: „Hilfe“ still shows F1')
    else assert.ok(shortcut === null && key === null, `keys off: „${name}“ in „Mehr“ shows no key`)
  await chooseTool(page, 'Stift')
  const bar = page.getByRole('group', { name: 'Zeichenoptionen', exact: true })
  const grip = page.getByRole('button', { name: 'Kontextleiste verschieben', exact: true })
  assert.match(await grip.innerText(), /Leiste ziehen/, 'Der ganze obere Griff ist verständlich beschriftet')
  const reset = page.getByRole('button', { name: 'Position zurücksetzen', exact: true })
  assert.equal((await reset.innerText()).trim(), '', 'Reset bleibt ein Symbolbutton')
  assert.equal(await reset.getAttribute('data-tip'), 'Position zurücksetzen', 'Reset erklärt sich beim Hover')
  const colors = page.getByRole('group', { name: 'Stiftfarbe', exact: true })
  const widths = page.getByRole('group', { name: 'Strichstärke', exact: true })
  assert.equal(await widths.getByRole('button').count(), 3)
  assert.equal(await page.getByRole('combobox', { name: 'Strichstärke', exact: true }).count(), 0)
  const colorsBox = await colors.boundingBox()
  const widthsBox = await widths.boundingBox()
  const resetBox = await reset.boundingBox()
  // T21.4: two short rows (colours, then strengths) so the bar fits beside the page.
  assert.ok(widthsBox.y >= colorsBox.y + colorsBox.height, 'Stärken stehen in der Zeile unter den Farben')
  // T21.9: beside the page with the foil panel open, the bar becomes a narrow column; Reset then follows the strengths.
  if (await page.locator('.drawing-toolbar[data-compact]').count()) assert.ok(resetBox.y >= widthsBox.y, 'Reset folgt in der schmalen Leiste den Stärken')
  else assert.equal(resetBox.y, widthsBox.y, 'Reset steht in derselben Optionszeile')
  const gripBox = await grip.boundingBox()
  assert.ok(gripBox.y + gripBox.height <= colorsBox.y, 'Griff und Optionen sind getrennt')
  assert.ok(gripBox.width > (await bar.boundingBox()).width - 4, 'Die ganze Kopfzeile ist der Griff')
  // The pen („Stift“) starts with dark blue ink at 2 pt (T21.2, T21.3, T22.5).
  assert.equal(await page.getByRole('button', { name: 'Tinte', exact: true }).getAttribute('aria-pressed'), 'true')
  assert.equal(await page.getByRole('button', { name: 'Tinte', exact: true }).locator('svg.color-check').count(), 1, 'Gewählte Farbe zeigt ein Häkchen')
  assert.equal(await page.getByRole('button', { name: '2 pt Strichstärke', exact: true }).getAttribute('aria-pressed'), 'true')
  const clear = page.getByRole('button', { name: 'Zeichnung löschen', exact: true })
  assert.ok(await clear.isDisabled(), 'Ohne Striche ist Löschen deaktiviert')

  const strokes = page.locator('.stroke')
  const draw = async (index, y) => {
    const sheet = await page.locator('.page').nth(index).boundingBox()
    await page.mouse.move(sheet.x + 100, sheet.y + y)
    await page.mouse.down()
    await page.mouse.move(sheet.x + 260, sheet.y + y, { steps: 10 })
    await page.mouse.up()
  }
  for (const [index, width] of [1, 2, 6].entries()) {
    const button = page.getByRole('button', { name: `${width} pt Strichstärke`, exact: true })
    await button.click()
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await widths.locator('[aria-pressed=true]').count(), 1)
    assert.equal(await button.locator('svg path').getAttribute('stroke-width'), String(width))
    await draw(0, 300 + index * 60)
    assert.equal(await strokes.nth(index).getAttribute('stroke-width'), String(width))
  }
  console.log('PASS Kopfgriff, Farbhervorhebung, drei Stärkenbuttons und Inline-Reset')
  // Existing keyboard and pointer behavior is also exercised in drawing-smoke.
  await grip.focus()
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Shift+ArrowDown')
  await reset.hover()
  if (artifacts) await page.screenshot({ path: join(artifacts, 'toolbar-desktop.png') })
  await reset.click()

  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 420, y: 500 } })
  await page.keyboard.type('Text bleibt erhalten')
  await page.keyboard.press('Escape')
  await chooseTool(page, 'Stift')
  await page.locator('.pages').evaluate(container => {
    container.scrollTop = container.querySelectorAll('.page')[1].offsetTop - 16
  })
  await draw(1, 300)
  const before = await strokes.evaluateAll(paths => paths.map(p => ({
    d: p.getAttribute('d'), color: p.getAttribute('stroke'), width: p.getAttribute('stroke-width'),
  })))
  assert.equal(before.length, 4)
  assert.ok(await clear.isEnabled())
  await clear.click()
  assert.equal(await strokes.count(), 0, 'Löschen entfernt die Zeichnung auf allen Seiten')
  assert.equal(await page.locator('.textbox textarea').inputValue(), 'Text bleibt erhalten')
  assert.equal(await page.locator('.page canvas').count(), 2, 'Das PDF bleibt geöffnet')
  assert.ok(await clear.isDisabled(), 'Ohne Zeichnung erzeugt der Button keine leeren Undo-Schritte')
  await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
  assert.deepEqual(await strokes.evaluateAll(paths => paths.map(p => ({
    d: p.getAttribute('d'), color: p.getAttribute('stroke'), width: p.getAttribute('stroke-width'),
  }))), before, 'Ein Undo stellt alle Striche exakt wieder her')
  await page.getByRole('button', { name: 'Wiederholen', exact: true }).click()
  assert.equal(await strokes.count(), 0)
  await page.waitForTimeout(900)
  await page.reload()
  await openDrafts(page)
  await page.locator('.draft-open').first().click()
  await page.waitForSelector('.textbox textarea')
  assert.equal(await strokes.count(), 0, 'Gelöschte Zeichnung bleibt nach Auto-Save und Reload gelöscht')
  assert.equal(await page.locator('.textbox textarea').inputValue(), 'Text bleibt erhalten')
  await chooseTool(page, 'Stift')
  assert.ok(await clear.isDisabled())
  console.log('PASS Zeichnung löschen: alle Seiten, Texte/PDF bleiben, ein Undo/Redo, Auto-Save')

  await chooseTool(page, 'Stift')
  await draw(0, 350)
  assert.equal(await strokes.count(), 1)
  if (artifacts) await page.screenshot({ path: join(artifacts, 'toolbar-home.png') })
  await chooseTool(page, 'Radierer')
  const eraserSizes = page.getByRole('group', { name: 'Radierergröße', exact: true })
  assert.equal(await eraserSizes.getByRole('button').count(), 3, 'Radierergröße hat drei Vorschau-Buttons')
  assert.equal(await page.getByRole('combobox', { name: 'Radierergröße', exact: true }).count(), 0)
  assert.equal(await page.getByRole('button', { name: '16 pt Radierergröße', exact: true }).getAttribute('aria-pressed'), 'true')
  const originalPath = await strokes.getAttribute('d')
  const eraserSheet = await page.locator('.page').first().boundingBox()
  // The signing width of 2 pt adds half its thickness to each eraser radius: 8, 16, 24 pt.
  // Independent worked expectations for a cut centred at x=180.
  for (const [diameter, leftEnd, rightStart] of [[16, 171, 189], [32, 163, 197], [48, 155, 205]]) {
    const button = page.getByRole('button', { name: `${diameter} pt Radierergröße`, exact: true })
    await button.focus()
    await page.keyboard.press('Enter')
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await eraserSizes.locator('[aria-pressed=true]').count(), 1)
    assert.ok((await button.getAttribute('data-tip')).includes(`${diameter} pt Durchmesser`))
    await page.mouse.move(eraserSheet.x + 180, eraserSheet.y + 350)
    await page.mouse.down()
    assert.equal(await page.locator('.stroke-preview').getAttribute('stroke-width'), String(diameter),
      'Die ausgewählte Größe wird an die Radiergeste weitergegeben')
    await page.mouse.up()
    assert.equal(await strokes.count(), 2)
    const parts = await strokes.evaluateAll(paths => paths.map(path =>
      path.getAttribute('d').match(/-?\d+(?:\.\d+)?/g).map(Number)))
    assert.ok(Math.abs(parts[0].at(-2) - leftEnd) < 0.000001)
    assert.ok(Math.abs(parts[1][0] - rightStart) < 0.000001)
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    assert.equal(await strokes.getAttribute('d'), originalPath, 'Ein Undo stellt den Strich exakt wieder her')
  }
  await page.getByRole('button', { name: '32 pt Radierergröße', exact: true }).click()
  if (artifacts) await bar.screenshot({ path: join(artifacts, 'eraser-detail.png') })
  console.log('PASS Radiererbuttons: drei Größen, Tastatur, Vorschau, tatsächliche Radierbreite und Undo')
  await chooseTool(page, 'Stift')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.waitForTimeout(100)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const smallBar = await bar.boundingBox()
  const work = await page.locator('.workspace').boundingBox()
  assert.ok(smallBar.x >= work.x && smallBar.x + smallBar.width <= work.x + work.width)
  // T25.2: docked on the phone the bar is one row; colour and width are pickers there, as in the shape bar.
  const widthPicker = page.getByRole('button', { name: /^Strichstärke \(/ })
  assert.equal(await widths.isVisible(), false, 'mobil stehen die Stärken in einer Auswahl')
  assert.equal((await reset.boundingBox()).y, (await widthPicker.boundingBox()).y,
    'Auch mobil bleibt Reset bei der Stärke statt in einer eigenen Zeile')
  assert.ok((await bar.boundingBox()).height <= 64, 'angedockt eine Zeile mit dem Griff')
  for (const control of await bar.locator('button:visible').all()) {
    const box = await control.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44, 'Alle Bedienelemente haben ausreichende Touchflächen')
    assert.ok(box.x >= smallBar.x && box.x + box.width <= smallBar.x + smallBar.width)
  }
  if (artifacts) await page.screenshot({ path: join(artifacts, 'toolbar-mobile.png') })
  await chooseTool(page, 'Radierer')
  assert.equal(await page.getByRole('button', { name: '32 pt Radierergröße', exact: true }).getAttribute('aria-pressed'), 'true',
    'Werkzeugwechsel behält die Radierergröße')
  for (const control of await bar.locator('button:visible').all()) {
    const box = await control.boundingBox()
    assert.ok(box.width >= 44 && box.height >= 44)
    assert.ok(box.x >= smallBar.x && box.x + box.width <= smallBar.x + smallBar.width)
  }
  if (artifacts) await page.screenshot({ path: join(artifacts, 'toolbar-mobile-eraser.png') })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await chooseTool(page, 'Stift')
  await reset.click()
  if (artifacts) await page.screenshot({ path: join(artifacts, 'toolbar-dark.png') })
  await chooseTool(page, 'Radierer')
  if (artifacts) await bar.screenshot({ path: join(artifacts, 'eraser-dark-detail.png') })
  console.log('PASS Mobil: kein Overflow, Touchflächen und Radierer')

  // Turned on (kept per device), tooltips and „Mehr“ name the German keys: H Häkchen, G Gummistempel, Z zeichnen, W wegradieren, D durchsuchbar.
  await page.evaluate(key => localStorage.setItem(key, 'on'), SINGLE_KEYS_STORAGE)
  await page.reload()
  await openDrafts(page)
  await page.locator('.draft-open').first().click()
  await page.waitForSelector('.page canvas')
  assert.equal(await topBar(page).locator('[data-command="text"]').getAttribute('data-tip-key'), 'T', 'keys on: the tooltip names the key')
  const listed = new Map((await moreKeys()).map(([name, shortcut, key]) => [name, [shortcut, key]]))
  for (const [name, key] of [['Symbol', 'H'], ['Stempel', 'G'], ['Stift', 'Z'], ['Radierer', 'W'], ['Text erkennen', 'D'], ['Rechteck', 'R'], ['Schwärzen', 'S']])
    assert.deepEqual(listed.get(name), [key, key], `keys on: „${name}“ has the key ${key}`)
  assert.match(await topBar(page).locator('[data-command="eraser"]').getAttribute('data-tip'), / · zuletzt aus „Mehr“$/, 'the last tool from „Mehr“ says so')
  assert.equal(await topBar(page).locator('[data-command="eraser"]').getAttribute('data-tip-key'), 'W', 'the last tool from „Mehr“ names its key too')
  assert.deepEqual(errors, [], 'Keine Laufzeitfehler')
  console.log('PASS Kürzel: ab Werk ohne Tasten in Tooltips und „Mehr“, eingeschaltet mit deutscher Belegung')
} finally {
  await browser.close()
}
})
