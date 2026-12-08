import { fileURLToPath } from 'node:url'
import { chooseTool, chromiumPath, collectErrors, confirmDeleteDraft, deleteDraftDialog, draftDeleteButton, draftRows, lateCommits, openDrafts, openPicker, pdfInput, topBar, fontSizeButton } from './browser-helper.mjs'
// Dev-server smoke test: exercises the full textbox interaction flow in a
// real browser. Usage:
//   npm run dev -- --port 5199 --strictPort
//   node scripts/smoke.mjs
// Env: SMOKE_URL (default http://localhost:5199), CHROMIUM_PATH (system
// Chromium instead of the Playwright-downloaded browser).
import { chromium } from 'playwright'

const results = []
const check = (name, ok) => results.push(`${ok ? 'PASS' : 'FAIL'} ${name}`)

const browser = await chromium.launch(
  { executablePath: chromiumPath(), args: ['--no-sandbox'] },
)
const page = await browser.newPage()
const errors = []
collectErrors(page, errors)
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
// T27.8: after deleting a draft the list re-renders late, as under load; the focus must not wait on the row that goes.
await lateCommits(page, '.confirm-danger')

const baseUrl = process.env.SMOKE_URL ?? 'http://localhost:5199'
await page.goto(baseUrl)
await pdfInput(page).setInputFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
await page.waitForSelector('canvas')

// 0. Empty-box cleanup: create with text tool, Escape without typing -> removed
await chooseTool(page, 'Ausfüllen')
await page.locator('.page').first().click({ position: { x: 500, y: 500 } })
check('Leere Box nach Erstellen vorhanden', (await page.locator('.textbox').count()) === 1)
await page.keyboard.press('Escape')
check('Esc ohne Tippen räumt leere Box weg', (await page.locator('.textbox').count()) === 0)

// 0b. Blurring into the minibar keeps the empty box (e.g. set size first)
await page.locator('.page').first().click({ position: { x: 500, y: 500 } })
await fontSizeButton(page.locator('.minibar')).click()
check('Leere Box bleibt bei Minibar-Klick', (await page.locator('.textbox').count()) === 1)
check('Größen-Popover offen ohne Tippen', await page.locator('.font-size-popover').isVisible())
await page.keyboard.press('Escape') // close picker
await page.keyboard.press('Escape') // global: deselect, back to select tool
// Selecting the empty box autofocuses its textarea (Delete stays an editing
// key there); Escape blurs with focus leaving the box -> cleanup removes it.
await page.locator('.textbox .drag-surface').click({ force: true })
await page.keyboard.press('Escape')
check('Leere Box nach Auswahl + Esc entfernt', (await page.locator('.textbox').count()) === 0)

// 1. Create a textbox with the text tool
await chooseTool(page, 'Ausfüllen')
await page.locator('.page').first().click({ position: { x: 200, y: 300 } })
await page.keyboard.type('Hallo Welt')
await page.keyboard.press('Escape')
check('Textbox erstellt', await page.locator('.textbox').count() === 1)

// 1b. Auto-save: after the debounce the draft must be in IndexedDB
await page.waitForTimeout(900)
const saved = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open('pdf-editor-drafts')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  const all = await new Promise((resolve, reject) => {
    const r = db.transaction('drafts', 'readonly').objectStore('drafts').getAll()
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  const bytes = await new Promise((resolve, reject) => {
    const r = db.transaction('draft-bytes', 'readonly').objectStore('draft-bytes').getAll()
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  db.close()
  return all.map((d, index) => ({ name: d.name, texts: d.overlays.map((o) => o.text), bytes: bytes[index].byteLength }))
})
check('Entwurf automatisch in IndexedDB gespeichert', saved.length === 1 && saved[0].texts.includes('Hallo Welt'))
check('Original-PDF-Bytes im Entwurf enthalten', saved.length === 1 && saved[0].bytes > 1000)

// 2. Select it -> minibar appears
await page.locator('.textbox textarea').click({ force: true })
await page.keyboard.press('Escape')
const box = page.locator('.textbox')
check('Minibar sichtbar nach Auswahl', await page.locator('.minibar').isVisible())

// 3. Font select offers ten text families; symbols are not formatting
check('10 Einträge im Schriftart-Select', (await page.locator('.minibar').locator('select[aria-label="Schriftart"] option').count()) === 10)
check('Kein Symbol-Picker in der Textbox-Leiste', (await page.locator('.minibar').locator('button[aria-label="Zuletzt: Symbol auswählen"]').count()) === 0)

// 4. B/I/U toggle buttons switch styles on AND off again
const boldBtn = page.locator('.minibar').locator('button[aria-label="Fett"]')
await boldBtn.click()
check('B aktiviert Fett', (await box.evaluate((el) => getComputedStyle(el).fontWeight)) === '700')
await boldBtn.click()
check('B erneut deaktiviert Fett', (await box.evaluate((el) => getComputedStyle(el).fontWeight)) === '400')
const italicBtn = page.locator('.minibar').locator('button[aria-label="Kursiv"]')
await italicBtn.click()
check('I aktiviert Kursiv', (await box.evaluate((el) => getComputedStyle(el).fontStyle)) === 'italic')
await italicBtn.click()
check('I erneut deaktiviert Kursiv', (await box.evaluate((el) => getComputedStyle(el).fontStyle)) === 'normal')
await italicBtn.click()
const fontSelect = page.locator('.minibar').getByRole('combobox', { name: 'Schriftart', exact: true })
await fontSelect.selectOption('caveat')
check('Caveat deaktiviert nicht vorhandenes Kursiv', await italicBtn.isDisabled() && await italicBtn.getAttribute('aria-pressed') === 'false')
check('Caveat verwendet keinen synthetischen Kursivstil', (await box.evaluate(el => getComputedStyle(el).fontStyle)) === 'normal')
await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
check('Undo stellt Schrift und Kursiv gemeinsam wieder her', await fontSelect.inputValue() === 'helvetica' && await italicBtn.getAttribute('aria-pressed') === 'true')
await page.getByRole('button', { name: 'Wiederholen', exact: true }).click()
check('Redo stellt Caveat ohne Kursiv wieder her', await fontSelect.inputValue() === 'caveat' && await italicBtn.isDisabled())
await fontSelect.selectOption('helvetica')

const underlineBtn = page.locator('.minibar').locator('button[aria-label="Unterstrichen"]')
const ta = box.locator('textarea')
await underlineBtn.click()
check('U aktiviert Unterstrichen (im Text)', ((await ta.evaluate((el) => getComputedStyle(el).textDecorationLine))).includes('underline'))
await underlineBtn.click()
check('U erneut deaktiviert Unterstrichen', !((await ta.evaluate((el) => getComputedStyle(el).textDecorationLine))).includes('underline'))

// 5. Font-size picker: opens with input + all 7 presets visible
const sizeButton = fontSizeButton(page.locator('.minibar'))
await sizeButton.click()
const popover = page.locator('.minibar').locator('.font-size-popover')
check('Größen-Popover geht auf', await popover.isVisible())
check('Alle 7 Vorschläge sichtbar', (await popover.locator('button').count()) === 7)

// 6. Preset click commits and closes
await popover.locator('button', { hasText: '24' }).first().click()
check('Preset 24 übernommen', (await box.evaluate((el) => getComputedStyle(el).fontSize)) === '24px')
check('Popover nach Preset-Klick zu', (await popover.count()) === 0)

// 7. Free input: 13.5
await sizeButton.click()
const sizeInput = page.locator('.minibar').locator('input[aria-label="Schriftgröße eingeben"]')
await sizeInput.fill('13.5')
await sizeInput.press('Enter')
check('Freie Schriftgröße 13.5 übernommen', (await box.evaluate((el) => getComputedStyle(el).fontSize)) === '13.5px')

// 8. Invalid input reverts
await sizeButton.click()
await sizeInput.fill('abc')
await sizeInput.press('Enter')
check('Ungültige Eingabe verworfen', (await sizeButton.textContent()).includes('13.5'))

// 9. Out-of-range input is clamped to 200
await sizeButton.click()
await sizeInput.fill('999')
await sizeInput.press('Enter')
check('Zu große Eingabe auf 200 geclamped', (await sizeButton.textContent()).includes('200'))

// 10. Large size: textarea grows, no clipping
const dims = await box.locator('textarea').evaluate((el) => ({ clientH: el.clientHeight, scrollH: el.scrollHeight }))
check(`Box wächst mit (client ${dims.clientH} >= scroll ${dims.scrollH})`, dims.clientH >= dims.scrollH)

// 11. Escape in the picker reverts without committing
await sizeButton.click()
await sizeInput.fill('10')
await sizeInput.press('Escape')
check('Esc im Picker verwirft', (await sizeButton.textContent()).includes('200'))
await fontSizeButton(page.locator('.minibar')).click() // reopen
await sizeInput.fill('13.5')
await sizeInput.press('Enter')
// T26.10: opened while typing, the picker gives the caret back to the box; Escape leaves the text, the arrows then move the box.
await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
check('Cursor nach dem Größen-Picker zurück im Textfeld', true)
await page.keyboard.press('Escape')

// 12. Arrow-key nudge: 1pt left, Shift+Up 10pt up
const before = await box.boundingBox()
await page.keyboard.press('ArrowLeft')
await page.keyboard.press('Shift+ArrowUp')
const after = await box.boundingBox()
check(`Pfeil-Nudge links 1px (dx=${after.x - before.x})`, Math.round(after.x - before.x) === -1)
check(`Shift-Nudge oben 10px (dy=${after.y - before.y})`, Math.round(after.y - before.y) === -10)

// 13. Merged undo: one Ctrl+Z reverts both nudges
await page.keyboard.press('Control+z')
const undone = await box.boundingBox()
check('Ein Undo macht beide Nudges rückgängig',
  Math.round(undone.x) === Math.round(before.x) && Math.round(undone.y) === Math.round(before.y))
await page.keyboard.press('Control+y')
const redone = await box.boundingBox()
check('Redo stellt Nudges wieder her', Math.round(redone.x - before.x) === -1)

// 14. Escape switches to the select tool
await page.keyboard.press('Escape')
check('Esc → Auswahl-Tool aktiv', (await topBar(page).locator('.bar-tasks [aria-pressed="true"]').count()) === 0)

// 14b. Symbols are a separate placement tool, not textbox formatting
await openPicker(page, 'Symbol')
const symbolPalette = page.locator('.toolbar .symbol-popover')
check('Symbol-Palette in der Haupt-Toolbar (16 Symbole)', (await symbolPalette.locator('button').count()) === 16)
await symbolPalette.getByRole('button', { name: 'Symbol ✓' }).click()
check('Symbol-Werkzeug aktiv', await page.getByRole('button', { name: 'Symbol auswählen' }).getAttribute('aria-pressed') === 'true')
await page.locator('.page').first().click({ position: { x: 500, y: 500 } })
const symbolBox = page.locator('.textbox').nth(1)
check('Symbol als eigene Box platziert', (await page.locator('.textbox').count()) === 2)
check('Symbolbox enthält ✓', (await symbolBox.locator('textarea').inputValue()) === '✓')
check('Symbolbox ist schreibgeschützt', (await symbolBox.locator('textarea').getAttribute('readonly')) !== null)
await symbolBox.locator('textarea').click({ force: true })
await page.keyboard.type('123')
check('Symbol lässt sich nicht mit Text mischen', (await symbolBox.locator('textarea').inputValue()) === '✓')
check('Symbolbox zeigt keine B/I/U-Buttons', (await symbolBox.locator('button[aria-label="Fett"]').count()) === 0)
await page.locator('.minibar button[aria-label="Textfeld löschen"]').click()
check('Symbolbox wieder gelöscht', (await page.locator('.textbox').count()) === 1)
await page.waitForTimeout(900)

// 15. Draft menu: active draft is listed with useful metadata
await openDrafts(page)
const menu = page.locator('.drafts-menu')
check('Entwürfe-Menü öffnet', await menu.isVisible())
check(
  'Entwurfsliste folgt dem Menü-Muster',
  (await page.locator('.drafts-menu[role="menu"]').count()) === 1 &&
    (await page.locator('.drafts-menu [role="menuitem"]').count()) === 3 &&
    await page.locator('.drafts-menu .draft-open').evaluate(el => el === document.activeElement),
)
await page.keyboard.press('ArrowDown')
check('Pfeil nach unten erreicht das Löschen', await page.locator('.drafts-menu .draft-delete').evaluate(el => el === document.activeElement))
await page.keyboard.press('End')
check('Ende erreicht „Neue PDF öffnen…“', await page.locator('.drafts-menu .draft-menu-footer').evaluate(el => el === document.activeElement))
check('Aktiver Entwurf ist markiert', (await page.locator('.draft-row.active .draft-badge').textContent()) === 'Aktiv')
check(
  'Entwurf zeigt Änderungszahl',
  ((await page.locator('.draft-row.active .draft-meta').textContent()) ?? '').includes('1 Änderung'),
)
await page.keyboard.press('Escape')
check('Esc schließt Entwürfe-Menü', (await menu.count()) === 0)
check('Esc gibt den Fokus an den Dateiknopf zurück', await page.locator('.bar-file').evaluate(el => el === document.activeElement))

// 16. Multiple drafts: open a second PDF, edit it, then switch back
await pdfInput(page).setInputFiles(fileURLToPath(new URL('../tests/fixtures/zweiseitig.pdf', import.meta.url)))
await page.waitForFunction(() => document.querySelector('canvas') && !document.querySelector('.textbox'))
check('Neue PDF startet ohne alte Boxen', (await page.locator('.textbox').count()) === 0)
await chooseTool(page, 'Ausfüllen')
await page.locator('.page').first().click({ position: { x: 220, y: 320 } })
await page.keyboard.type('Zweiter Entwurf')
await page.keyboard.press('Escape')
await page.waitForTimeout(900)
const draftCount = await page.evaluate(async () => {
  const db = await new Promise((resolve, reject) => {
    const r = indexedDB.open('pdf-editor-drafts')
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  const all = await new Promise((resolve, reject) => {
    const r = db.transaction('drafts', 'readonly').objectStore('drafts').getAll()
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
  db.close()
  return all.length
})
check('Zwei Entwürfe liegen parallel in IndexedDB', draftCount === 2)
await openDrafts(page)
const menuRows = page.locator('.drafts-menu .draft-open')
check('Menü listet beide Entwürfe', (await menuRows.count()) === 2)
await menuRows.nth(1).click()
await page.waitForFunction(() => document.querySelector('.textbox textarea')?.value === 'Hallo Welt')
check('Wechsel lädt ersten Entwurf zurück', (await page.locator('.textbox textarea').inputValue()) === 'Hallo Welt')

// 17. Full reload: the chosen draft survives closing/reopening the tab
await page.waitForTimeout(900) // let the restore-triggered save update the order
await page.reload()
await openDrafts(page)
check('Entwürfe überleben Reload', (await draftRows(page).count()) === 2)
await draftRows(page).first().click()
await page.waitForSelector('.textbox textarea')
check('Reload + Öffnen stellt Overlay wieder her', (await page.locator('.textbox textarea').inputValue()) === 'Hallo Welt')

// 18. Delete current and remaining draft: own dialog, focus on „Abbrechen“, Esc keeps the draft, the start page afterwards
await openDrafts(page)
check('Gleichnamige Entwürfe unterscheidbar', new Set(await draftRows(page).allInnerTexts()).size === 2 &&
  (await page.locator('.drafts-menu .draft-name').allInnerTexts()).some(name => /\(2\)/.test(name)))
const activeDeleteButton = draftDeleteButton(page, 'zweiseitig.pdf').first()
await activeDeleteButton.focus()
await page.keyboard.press(' ')
await deleteDraftDialog(page).waitFor()
check('Löschen fragt im eigenen Dialog mit Datum und Hinweis', /nicht rückgängig/.test(await deleteDraftDialog(page).innerText()) &&
  /zweiseitig\.pdf.*·/.test(await deleteDraftDialog(page).locator('.confirm-subject').innerText()))
check('Fokus startet auf „Abbrechen“', await page.evaluate(() => document.activeElement?.textContent === 'Abbrechen'))
await page.keyboard.press('Escape')
await deleteDraftDialog(page).waitFor({ state: 'detached' })
check('Esc behält den Entwurf und gibt den Fokus zurück', (await draftRows(page).count()) === 2 &&
  await activeDeleteButton.evaluate(el => el === document.activeElement))
await page.keyboard.press(' ')
await confirmDeleteDraft(page)
await page.waitForFunction(() => !document.querySelector('canvas'))
check('Aktiven Entwurf löschen schließt Dokument', (await page.locator('canvas').count()) === 0)
await page.locator('.start').waitFor()
check('Danach Startseite mit „Zuletzt bearbeitet“ und Fokus dort', await page.waitForFunction(() => document.activeElement?.id === 'recent-title', null, { timeout: 3000 }).then(() => true, () => false))
check('Statusmeldung „Entwurf gelöscht“', /Entwurf „zweiseitig\.pdf“ gelöscht\./.test(await page.locator('[role="status"].visually-hidden').innerText()))
check('Seitentitel ohne PDF', (await page.title()) === 'PDF-Editor')
await openDrafts(page)
check('Ein Entwurf bleibt nach dem Löschen übrig', (await draftRows(page).count()) === 1)
const remainingDeleteButton = draftDeleteButton(page, 'zweiseitig.pdf').first()
await remainingDeleteButton.focus()
await page.keyboard.press('Enter')
await confirmDeleteDraft(page)
await page.waitForFunction(() => document.querySelectorAll('.start .draft-open').length === 0)
check('Letzten Entwurf per Enter löschen leert die Liste', (await draftRows(page).count()) === 0)
check('Leerzustand auf der Startseite', await page.getByText('Noch keine Entwürfe.', { exact: false }).isVisible())
check('Fokus nach dem letzten Entwurf auf der Überschrift', await page.waitForFunction(() => document.activeElement?.id === 'recent-title', null, { timeout: 3000 }).then(() => true, () => false))

check('Keine Konsolen-/Seitenfehler', errors.length === 0)
if (errors.length) console.log(errors.join('\n'))

console.log(results.join('\n'))
await browser.close()
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
