// T26.10 (2/2): the fixed controls of a phone, Variante A, at 390 × 844 and 320 × 640 (touch); 768/1280/1440 unchanged.
// - Head, row above the tabs and tab bar take at most 160 px of 844 (head 56, row 48, tabs 56).
// - The head is one row: file with the save line under it, „Details“, history, search.
// - The row above the tabs: „Auf der Folie“, zoom, „An Breite anpassen“, „Exportieren“; at 320 „Breite“ is the zoom display.
// - Every control there is a 44 px target; nothing is lost: „Details“, the skip link to the status line, Breite, Folie, Export.
// - A failed save stands as a band under the head with its 44 px „Erneut versuchen“.
// - T27.4: the save line stands short and whole, „Unverändert/Gespeichert · nur auf diesem Gerät“ (T28.6: „Unverändert“ before the
//   first change, not the command-like „Speichern an“; below 384 px an icon for the word, named and tipped with it), at 390 and 320 „nur auf diesem Gerät“ uncut; a screen reader hears the full line; the time stands behind ⓘ.
// - T28.5: at 320 no bar reaches over the edge: the text bar is one row with „Mehr“ (Kursiv, Unterstrichen, Drehung zurücksetzen),
//   Schwärzen two rows with its hint whole and the page well over half the height, pen and shape bars inside.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/phone-chrome-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, pageReady, pdfInput } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('phone-chrome', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/phone-chrome-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
for (let i = 0; i < 2; i++) doc.addPage([595, 842]).drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links.', { x: 70, y: 760, size: 11, font })
const input = Buffer.from(await doc.save())
const NAME = 'Mietvertrag Wohnung Garten 2026.pdf'

const errors = []
const browser = await launchBrowser()

/** Visible controls inside `scope` smaller than 44 px in either direction. */
const smallControls = (page, scope) => page.evaluate(selector => [...document.querySelectorAll(selector)].flatMap(root =>
  [...root.querySelectorAll('button, select, input:not([type="hidden"]), summary, [role="button"]')].filter(el => {
    const r = el.getBoundingClientRect(), style = getComputedStyle(el)
    return r.width > 2 && r.height > 2 && style.visibility !== 'hidden' && !el.closest('[hidden], [inert]') && (r.width < 43.5 || r.height < 43.5)
  }).map(el => `${el.getAttribute('aria-label') ?? el.textContent.trim().slice(0, 20)} ${Math.round(el.getBoundingClientRect().width)}×${Math.round(el.getBoundingClientRect().height)}`)), scope)
const box = (page, selector) => page.locator(selector).first().boundingBox()
const focused = (page, selector) => page.evaluate(s => document.activeElement?.matches(s) ?? false, selector)
async function expectFocus(page, selector, message) {
  for (let tries = 0; tries < 40 && !(await focused(page, selector)); tries++) await page.waitForTimeout(50)
  assert.ok(await focused(page, selector), `${message} (focus on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 80))})`)
}
/** Whether the element's middle is the element itself (nothing covers it). */
const onTop = locator => locator.evaluate(el => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)) })
const zoomText = page => page.locator('.zoom-label').first().textContent()
/** The save line in the head as it is seen (T27.4): its visible words, whether it fits whole on screen, and what is read out. */
const saveLine = page => page.evaluate(() => {
  const line = document.querySelector('header #draft-save-status [role="status"]'), where = line.querySelector('.save-brief-where')
  const seen = (element) => element && element.checkVisibility() && element.getBoundingClientRect().width > 1
  const brief = line.querySelector('.save-brief'), box = line.getBoundingClientRect(), whereBox = where?.getBoundingClientRect()
  return {
    where: seen(where) ? where.textContent : null,
    seen: [...brief.querySelectorAll(':scope > span')].filter(seen).map(part => part.textContent).join(''),
    whole: line.scrollWidth <= line.clientWidth + 0.5 && !!whereBox && whereBox.right <= box.right + 0.5 && whereBox.left >= 0 && whereBox.right <= innerWidth,
    icon: seen(document.querySelector('header #draft-save-status .status-icon')),
    iconWord: (icon => seen(icon) ? [icon.getAttribute('aria-label'), icon.getAttribute('data-tip'), icon.getAttribute('role')] : [null, null, null])(document.querySelector('header #draft-save-status .status-icon')),
    spoken: [...line.querySelectorAll('*')].filter(element => !element.closest('[aria-hidden="true"]') && !element.children.length).map(element => element.textContent).join(''),
  }
})

async function openPage(viewport, touch) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch })
  const page = await context.newPage()
  page.setDefaultTimeout(15000)
  collectErrors(page, errors)
  await page.goto(base)
  await pdfInput(page).setInputFiles({ name: NAME, mimeType: 'application/pdf', buffer: input })
  await pageReady(page)
  return { context, page }
}

async function phone(width, height) {
  const { context, page } = await openPage({ width, height }, true)
  try {
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
    await page.waitForTimeout(300)
    const head = await box(page, 'header.toolbar'), row = await box(page, '.app-footer'), tabs = await box(page, '.bar-tasks')
    const fixed = head.height + row.height + tabs.height
    assert.ok(fixed <= 160.5, `the fixed controls take at most 160 px at ${width} (${head.height} + ${row.height} + ${tabs.height} = ${fixed})`)
    assert.ok(Math.abs(tabs.y + tabs.height - height) <= 1 && Math.abs(row.y + row.height - tabs.y) <= 1, `the row stands right over the tabs at the bottom (${row.y + row.height} / ${tabs.y})`)
    assert.ok(tabs.height <= 56.5, `the tab bar is 56 px (${tabs.height})`)
    assert.deepEqual(await smallControls(page, 'header.toolbar, .app-footer, .tab-dock .bar-tasks'), [], `every control of head, row and tabs is 44 px at ${width}`)

    // The head: one row, the save line under the file name.
    const headButtons = await page.locator('header.toolbar').evaluate(el => [...el.querySelectorAll('button, summary')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden' && !b.closest('details:not([open]) > :not(summary)'))
      .map(b => { const r = b.getBoundingClientRect(); return { name: b.getAttribute('aria-label') ?? b.textContent.trim(), top: r.top, bottom: r.bottom, right: r.right } }))
    assert.deepEqual(headButtons.map(b => b.name).slice(1), ['Details', 'Rückgängig', 'Wiederholen', 'Suchen'], `head: file, Details, history, search (${headButtons.map(b => b.name)})`)
    assert.ok(headButtons.every(b => b.bottom <= head.y + head.height + 0.5 && b.right <= width + 0.5), `the head is one row within the screen (${JSON.stringify(headButtons)})`)
    // T27.4: it runs on under ⓘ (its icon on the name's row), so the line stands whole: „Unverändert · nur auf diesem Gerät“.
    const file = await box(page, 'header .bar-start'), name = await box(page, 'header .file-name'), status = await box(page, '#draft-save-status')
    assert.ok(status.y >= name.y + name.height - 1 && status.y + status.height <= head.y + head.height && status.x >= file.x && status.x + status.width <= file.x + file.width + 0.5,
      `the save line stands under the file name, inside the file block and ⓘ (${JSON.stringify({ name, status, file })})`)
    const info = await box(page, 'header .save-details .save-details-info')
    assert.ok(info.y + info.height <= status.y + 0.5, `ⓘ sits on the name's row, above the save line (${JSON.stringify({ info, status })})`)
    const line = await saveLine(page)
    assert.equal(line.where, 'nur auf diesem Gerät', `„nur auf diesem Gerät“ is visible at ${width} (${JSON.stringify(line)})`)
    assert.ok(line.whole, `the save line stands whole at ${width}, nothing cut off (${JSON.stringify(line)})`)
    assert.equal(line.seen, width >= 384 ? 'Unverändert · nur auf diesem Gerät' : 'nur auf diesem Gerät', `the line at ${width} (${JSON.stringify(line)})`)
    if (width < 384) assert.ok(line.icon, 'below 384 px an icon stands for the word')
    assert.deepEqual(line.iconWord, width < 384 ? ['Unverändert', 'Unverändert', 'img'] : [null, null, null], `T28.6: below 384 px the icon carries the word as its name and tip (${JSON.stringify(line.iconWord)})`)
    assert.equal(line.spoken, 'Automatisches Speichern ist aktiv · nur auf diesem Gerät', 'a screen reader hears the full line')
    assert.equal(await page.locator('.app-footer .draft-save-status, .app-footer .save-details').count(), 0, 'the row above the tabs has no save line any more')
    assert.equal(await page.locator('header').getByRole('button', { name: 'Verkleinern' }).count(), 0, 'zoom left the head')

    // „Details“ moved with the save line: opens below the head, readable, not covered.
    const details = page.locator('header .save-details summary')
    await details.tap()
    const note = page.locator('header .save-details p')
    await note.waitFor()
    const noteBox = await note.boundingBox()
    assert.ok(noteBox.y >= head.y + head.height && noteBox.x >= 0 && noteBox.x + noteBox.width <= width && noteBox.y + noteBox.height <= row.y, `„Details“ opens under the head, on screen (${JSON.stringify(noteBox)})`)
    assert.equal(await onTop(note), true, 'nothing covers the details')
    assert.match(await note.textContent(), /verschlüsselt im Tresor/)
    await page.screenshot({ path: `${artifacts}/details-${width}.png` })
    await details.tap()
    await note.waitFor({ state: 'hidden' })

    // The skip link lands on the status line in the head.
    const toStatus = page.getByRole('link', { name: 'Zur Statuszeile springen', exact: true })
    await toStatus.focus()
    await page.keyboard.press('Enter')
    await expectFocus(page, '#draft-save-status', 'the skip link lands on the status line')
    assert.equal(await page.locator('#draft-save-status').evaluate(el => !!el.closest('header')), true, 'the status line is in the head')

    // The row above the tabs: Folie, zoom, Breite, Exportieren – all in one row, in thumb reach.
    const rowButtons = await page.locator('.app-footer').evaluate(el => [...el.querySelectorAll('button')].filter(b => b.getClientRects().length && getComputedStyle(b).visibility !== 'hidden')
      .map(b => { const r = b.getBoundingClientRect(); return { name: b.getAttribute('aria-label') ?? b.textContent.trim(), left: r.left, right: r.right, top: r.top, bottom: r.bottom } }))
    const names = rowButtons.map(b => b.name)
    const expected = width < 360 ? ['Verkleinern', 'An Breite anpassen', 'Vergrößern', 'Exportieren'] : ['Verkleinern', 'Vergrößern', 'An Breite anpassen', 'Exportieren']
    assert.match(names[0], /^Auf der Folie: /, `the row starts with the foil counter (${names})`)
    assert.deepEqual(names.slice(1), expected, `the row holds zoom, Breite and Exportieren in this order at ${width}`)
    assert.ok(rowButtons.every(b => Math.abs(b.top - rowButtons[0].top) < 1 && b.left >= -0.5 && b.right <= width + 0.5), `the row is one line within ${width} px (${JSON.stringify(rowButtons)})`)
    assert.ok(rowButtons.every((b, i) => i === 0 || b.left >= rowButtons[i - 1].right - 0.5), 'no two controls of the row overlap')
    for (const b of rowButtons) assert.ok(b.top >= row.y - 0.5 && b.bottom <= row.y + row.height + 0.5, `„${b.name}“ sits in the row`)

    const fit = page.locator('.app-footer').getByRole('button', { name: 'An Breite anpassen', exact: true })
    assert.equal(await fit.count(), 1, 'one „An Breite anpassen“ in the row')
    if (width < 360) assert.match(await fit.innerText(), /^\d+ %$/, 'at 320 „Breite“ is the zoom display: it shows the zoom')
    await page.locator('.app-footer').getByRole('button', { name: 'Vergrößern', exact: true }).tap()
    await page.locator('.app-footer').getByRole('button', { name: 'Vergrößern', exact: true }).tap()
    const zoomed = await zoomText(page)
    if (width < 360) assert.equal((await fit.innerText()).trim(), zoomed.trim(), 'the display follows the zoom')
    await fit.tap()
    await page.waitForFunction(before => document.querySelector('.zoom-label')?.textContent !== before, zoomed)
    await page.waitForFunction(() => { const pages = document.querySelector('.pages'); return pages.scrollWidth - pages.clientWidth <= 1 }).catch(() => {})
    const fitted = await page.evaluate(() => { const sheet = document.querySelector('.pages .page').getBoundingClientRect(), pages = document.querySelector('.pages'); return { free: pages.clientWidth - sheet.width, overflow: pages.scrollWidth - pages.clientWidth } })
    assert.ok(fitted.free >= 0 && fitted.free <= 40 && fitted.overflow <= 1, `„An Breite anpassen“ fits the page to the width (${JSON.stringify(fitted)})`)

    const counter = page.locator('.app-footer .bar-foil')
    await counter.tap()
    await page.locator('#foil-panel:not([data-collapsed])').waitFor()
    await page.screenshot({ path: `${artifacts}/foil-${width}.png` })
    await page.locator('.sheet-scrim').tap({ position: { x: width / 2, y: 100 } })
    await page.locator('#foil-panel:not([data-collapsed])').waitFor({ state: 'detached' })

    const exportButton = page.locator('.app-footer').getByRole('button', { name: 'Exportieren', exact: true })
    assert.equal(await onTop(exportButton), true, '„Exportieren“ is not covered')
    await exportButton.tap()
    const dialog = page.getByRole('dialog', { name: 'Änderungen ins PDF schreiben', exact: true })
    await dialog.waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })

    // The focus order follows what is seen: head (status, Details, history, search), page, row, tabs.
    const order = await page.evaluate(() => {
      const at = selector => document.querySelector(selector)
      const follows = (a, b) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
      return [follows(at('header .save-details'), at('header .bar-history')), follows(at('.pages'), at('.app-footer .bar-foil')),
        follows(at('.app-footer .bar-foil'), at('.app-footer .export-button')), follows(at('.app-footer .export-button'), at('.bar-tasks'))]
    })
    assert.deepEqual(order, [true, true, true, true], 'the focus order follows the layout')

    // A failed save: a band under the head with the message and a 44 px „Erneut versuchen“.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'drafts' && window.failWrites) throw new DOMException('Synthetic quota failure', 'QuotaExceededError')
        return put.apply(this, args)
      }
      window.failWrites = true
    })
    await chooseTool(page, 'Ausfüllen', 'tap')
    await page.locator('.page').first().tap({ position: { x: 60, y: 200 } })
    await page.locator('.textbox textarea').first().waitFor()
    await page.keyboard.type('Lena')
    await page.locator('.textbox textarea').first().evaluate(field => field.blur())
    await page.keyboard.press('Escape')
    const problem = page.locator('#draft-save-status[data-problem]')
    await problem.waitFor()
    const band = await problem.boundingBox(), retry = page.getByRole('button', { name: 'Erneut versuchen', exact: true })
    const retryBox = await retry.boundingBox()
    assert.ok(band.y >= head.y + head.height - 0.5 && band.x <= 0.5 && band.x + band.width >= width - 0.5 && band.y + band.height <= row.y, `the problem stands as a band under the head (${JSON.stringify(band)})`)
    assert.ok(retryBox.height >= 44 && retryBox.width >= 44 && retryBox.x + retryBox.width <= width, `„Erneut versuchen“ is a 44 px target on screen (${JSON.stringify(retryBox)})`)
    assert.equal(await onTop(retry), true, 'nothing covers „Erneut versuchen“')
    await page.screenshot({ path: `${artifacts}/problem-${width}.png` })
    await page.evaluate(() => { window.failWrites = false })
    await retry.tap()
    await problem.waitFor({ state: 'detached' })

    // Saved: still short and whole; the time waits behind ⓘ (T27.4).
    await page.waitForFunction(() => /[Gg]espeichert · \d/.test(document.querySelector('header .save-spoken')?.textContent ?? ''))
    const saved = await saveLine(page)
    assert.equal(saved.seen, width >= 384 ? 'Gespeichert · nur auf diesem Gerät' : 'nur auf diesem Gerät', `saved at ${width} (${JSON.stringify(saved)})`)
    assert.ok(saved.whole && saved.where, `the saved line stands whole at ${width} (${JSON.stringify(saved)})`)
    assert.match(saved.spoken, /[Gg]espeichert · \d{1,2}:\d{2} · nur auf diesem Gerät$/, 'a screen reader hears the time')
    if (width < 384) {
      assert.deepEqual(saved.iconWord, ['Gespeichert', 'Gespeichert', 'img'], `T28.6: at ${width} the check says „Gespeichert“ to a screen reader and as its tip (${JSON.stringify(saved.iconWord)})`)
      const check = page.locator('header #draft-save-status .status-icon')
      const at = await check.boundingBox()
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
      await page.locator('.app-tip[data-shown]').waitFor({ timeout: 3000 }).catch(() => {})
      const tip = await page.evaluate(() => [...document.querySelectorAll('.app-tip[data-shown]')].map(el => el.textContent.trim()))
      assert.ok(tip.some(text => text.startsWith('Gespeichert')), `the check shows „Gespeichert“ as its tooltip (${JSON.stringify(tip)})`)
      await page.mouse.move(width / 2, 300)
    }
    await details.tap()
    await note.waitFor()
    assert.match(await note.textContent(), /^Zuletzt gespeichert: \d{1,2}:\d{2}\. Zuletzt bearbeitete PDFs liegen/, 'the time stands behind ⓘ')
    await page.screenshot({ path: `${artifacts}/saved-details-${width}.png` })
    await details.tap()
    await note.waitFor({ state: 'hidden' })
    console.log(`PASS phone ${width}×${height}: fixed ${head.height} + ${row.height} + ${tabs.height} = ${fixed} px; head one row with save line and Details; row ${names.join(', ')}; skip link; problem band`)
  } finally {
    await context.close()
  }
}

/** Every bar on screen and every control in it lies inside the width; nothing scrolls sideways (T28.5). */
const BARS = 'header.toolbar, .app-footer, .bar-tasks, .floating-bar, .redaction-bar, .drawing-toolbar, .tool-switch-note[data-visible], .search-window'
const barsOutside = page => page.evaluate(selector => [...document.querySelectorAll(selector)].filter(bar => bar.checkVisibility() && bar.getBoundingClientRect().width > 0)
  .flatMap(bar => [bar, ...bar.querySelectorAll('button, select, input, summary, p, small, strong')].filter(el => el.checkVisibility({ visibilityProperty: true }) && el.getBoundingClientRect().width > 1)
    .filter(el => { const r = el.getBoundingClientRect(); return r.left < -0.5 || r.right > innerWidth + 0.5 || (el === bar && el.scrollWidth > el.clientWidth + 1) })
    .map(el => `${el === bar ? 'bar ' : ''}${el.className || el.tagName} „${(el.getAttribute('aria-label') ?? el.textContent).trim().slice(0, 30)}“ ${Math.round(el.getBoundingClientRect().left)}–${Math.round(el.getBoundingClientRect().right)}`)), BARS)
/** Whether a text is cut by its line clamp. */
const clamped = locator => locator.evaluate(el => el.scrollHeight > el.clientHeight + 1)
const sameRow = boxes => boxes.every(b => Math.abs(b.y - boxes[0].y) < 1)

/** T28.5: at 320 × 640 no bar reaches over the edge – text bar (with „Mehr“), Schwärzen, pen and shape bars. */
async function narrowBars() {
  const { context, page } = await openPage({ width: 320, height: 640 }, true)
  const k = (await page.locator('.page').first().boundingBox()).width / 595
  try {
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.bar-tasks')).position === 'fixed')
    assert.deepEqual(await barsOutside(page), [], 'nothing of head, row and tabs lies outside 320 px')

    // The text bar: font, bold, size, „Mehr“, bin in one row; Kursiv and Unterstrichen wait in „Mehr“.
    await chooseTool(page, 'Ausfüllen', 'tap')
    await page.locator('.page').first().tap({ position: { x: 120 * k, y: 300 * k } })
    await page.locator('.textbox textarea').first().waitFor()
    await page.keyboard.type('Lena')
    const bar = page.getByRole('toolbar', { name: 'Texteinstellungen' })
    await bar.waitFor()
    await page.waitForTimeout(300)
    const row = await bar.evaluate(el => [...el.children].filter(c => c.getBoundingClientRect().width > 0).map(c => {
      const r = c.getBoundingClientRect()
      return { name: c.getAttribute('aria-label') ?? c.querySelector('[aria-label]')?.getAttribute('aria-label'), x: r.left, y: r.top, right: r.right }
    }))
    assert.deepEqual(row.map(c => c.name.replace(/ \d+ pt$/, '')), ['Schriftart', 'Fett', 'Schriftgröße', 'Mehr für das Textfeld', 'Textfeld löschen'], `the text bar at 320 (${row.map(c => c.name)})`)
    assert.ok(sameRow(row) && row.every(c => c.x >= 0 && c.right <= 320.5), `the text bar is one row within 320 px, „Textfeld löschen“ whole (${JSON.stringify(row)})`)
    assert.deepEqual(await barsOutside(page), [], 'no bar reaches over the edge with the text bar')
    const more = bar.getByRole('button', { name: 'Mehr für das Textfeld', exact: true })
    await more.tap()
    const list = bar.getByRole('group', { name: 'Mehr für das Textfeld' })
    await list.waitFor()
    const listBox = await list.boundingBox(), barBox = await bar.boundingBox()
    assert.ok(listBox.x >= 0 && listBox.x + listBox.width <= 320 && listBox.y + listBox.height <= barBox.y + 0.5 && listBox.y >= 56, `„Mehr“ opens above the bar on screen (${JSON.stringify(listBox)})`)
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.textbox textarea')), true, 'a tap on „Mehr“ leaves the caret in the field')
    await list.getByRole('button', { name: 'Kursiv', exact: true }).tap()
    assert.equal(await list.getByRole('button', { name: 'Kursiv', exact: true }).getAttribute('aria-pressed'), 'true', '„Kursiv“ is on')
    assert.equal(await page.evaluate(() => document.activeElement?.matches('.textbox textarea')), true, 'after „Kursiv“ the caret stays in the field')
    assert.match(await list.getByRole('button', { name: 'Unterstrichen', exact: true }).innerText(), /Unterstrichen/, 'the choices in „Mehr“ carry their word')
    await page.screenshot({ path: `${artifacts}/narrow-text-more-320.png` })
    await page.keyboard.press('Escape')
    await list.waitFor({ state: 'detached' })
    // Turned: „Drehung zurücksetzen“ joins „Mehr“, the row still fits.
    await page.getByRole('button', { name: 'Textfeld drehen', exact: true }).focus()
    await page.keyboard.press('Shift+ArrowLeft')
    await page.waitForTimeout(200)
    assert.equal(await bar.locator(':scope > button[aria-label="Drehung zurücksetzen"]').count(), 0, 'turned: „Drehung zurücksetzen“ is not in the row')
    assert.deepEqual(await barsOutside(page), [], 'turned: no bar reaches over the edge')
    await page.keyboard.press('Tab')
    const focusedName = () => page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
    for (let tries = 0; tries < 12 && (await focusedName()) !== 'Mehr für das Textfeld'; tries++) await page.keyboard.press('Tab')
    assert.equal(await focusedName(), 'Mehr für das Textfeld', 'Tab reaches „Mehr“ in the text bar')
    await page.keyboard.press('Enter')
    await list.waitFor()
    assert.equal(await focusedName(), 'Kursiv', 'opened from the keyboard, the list takes the focus')
    // T31.2: „Auf Seite verschieben“ is the list's last entry.
    await page.keyboard.press('ArrowUp')
    assert.equal(await focusedName(), 'Auf Seite verschieben', 'arrows walk the list round to its end, „Auf Seite verschieben“')
    await page.keyboard.press('ArrowUp')
    assert.equal(await focusedName(), 'Drehung zurücksetzen', 'and on up to „Drehung zurücksetzen“')
    await page.keyboard.press('Enter')
    await bar.getByRole('button', { name: 'Drehung zurücksetzen' }).waitFor({ state: 'detached' })
    await page.keyboard.press('Escape')
    await list.waitFor({ state: 'detached' })
    assert.equal(await focusedName(), 'Mehr für das Textfeld', 'Esc goes back to „Mehr“')
    await page.keyboard.press('Escape')

    // Schwärzen: two rows, the hint whole, the page gets well over half the height.
    await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
    await chooseTool(page, 'Schwärzen', 'tap')
    const redaction = page.locator('.redaction-bar')
    await redaction.waitFor()
    await page.waitForTimeout(400)
    const share = async () => page.locator('.pages').evaluate(el => { const r = el.getBoundingClientRect(); return (r.bottom - Math.max(r.top, 0)) / innerHeight })
    const rows = () => redaction.evaluate(el => [...el.querySelectorAll(':scope > button, :scope > label')].map(c => { const r = c.getBoundingClientRect(); return { y: r.top, x: r.left, right: r.right, name: c.getAttribute('aria-label') ?? c.textContent.trim() } }))
    const empty = await rows()
    assert.equal(new Set(empty.map(c => Math.round(c.y))).size, 2, `Schwärzen: the bin beside the sentence, the rest in one row (${JSON.stringify(empty)})`)
    assert.equal(await clamped(page.locator('.redaction-state p')), false, `the empty hint stands whole (${await page.locator('.redaction-state p').textContent()})`)
    const emptyShare = await share()
    assert.ok(emptyShare >= 0.56, `the page gets well over half the height with Schwärzen (${emptyShare.toFixed(3)}, before 0.51)`)
    assert.deepEqual(await barsOutside(page), [], 'Schwärzen: no bar reaches over the edge')
    const sheet = await page.locator('.page').first().boundingBox(), scroller = await page.locator('.pages').boundingBox()
    const top = Math.max(sheet.y, scroller.y) + 40
    await page.mouse.move(sheet.x + 40, top)
    await page.mouse.down()
    await page.mouse.move(sheet.x + 140, top + 40, { steps: 5 })
    await page.mouse.up()
    await page.locator('.redaction-state p', { hasText: '1 Bereich vorgemerkt' }).waitFor()
    assert.equal(await clamped(page.locator('.redaction-state p')), false, `with an area the sentence stands whole (${await page.locator('.redaction-state p').textContent()})`)
    // V3 (T32.2): the chosen area's „Auf Seite verschieben“ stands beside the sentence; at 320 px that takes the sentence a third
    // line, so the rows keep their order and only move down by it.
    const rowsOf = list => list.map(c => [...new Set(list.map(d => Math.round(d.y)))].indexOf(Math.round(c.y)))
    const withArea = await rows()
    assert.deepEqual(rowsOf(withArea), rowsOf(empty), 'the first area leaves the rows as they were')
    assert.ok(withArea.every((c, i) => c.y - empty[i].y <= 12), `the third line moves them down by one line at most (${JSON.stringify(withArea)})`)
    await redaction.locator('.redaction-carry').waitFor()
    assert.deepEqual(await barsOutside(page), [], 'Schwärzen with an area: no bar reaches over the edge')
    await page.screenshot({ path: `${artifacts}/narrow-redaction-320.png` })
    await redaction.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).tap()

    // T28.8: two-digit counts, the warning and the hint after it stand whole too; a third line is taken, never cut.
    await chooseTool(page, 'Schwärzen', 'tap')
    await page.locator('.pages').evaluate(el => { el.scrollTop = 0 })
    await page.waitForTimeout(300)
    const first = await page.locator('.page').first().boundingBox()
    // Twelve areas over the upper half of the line (Alt: not snapped), drawn apart so no grip of the last one lies under the next.
    for (const i of [0, 6, 1, 7, 2, 8, 3, 9, 4, 10, 5, 11]) {
      const x = first.x + (72 + 24 * i) * k, y = first.y + 64 * k
      await page.keyboard.down('Alt')
      await page.mouse.move(x, y); await page.mouse.down(); await page.mouse.move(x + 16 * k, y + 14 * k, { steps: 4 }); await page.mouse.up()
      await page.keyboard.up('Alt')
    }
    const sentence = page.locator('.redaction-state p')
    await sentence.filter({ hasText: '12 Bereiche schneiden ein Wort an.' }).waitFor()
    assert.match(await sentence.textContent(), /^12 Bereiche vorgemerkt/)
    assert.equal(await clamped(sentence), false, `the warning with 12 areas stands whole (${await sentence.textContent()})`)
    assert.deepEqual(await barsOutside(page), [], 'Schwärzen with 12 areas and a warning: no bar reaches over the edge')
    await page.screenshot({ path: `${artifacts}/narrow-redaction-12-cut-320.png` })
    await redaction.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).tap()
    const confirm = page.getByRole('dialog', { name: 'Endgültig schwärzen?' })
    await confirm.getByRole('button', { name: 'Zeilen ganz abdecken', exact: true }).tap()
    await confirm.getByRole('button', { name: 'Abbrechen', exact: true }).tap()
    await sentence.filter({ hasText: 'Noch nicht entfernt. Vor dem Export anwenden oder verwerfen.' }).waitFor()
    assert.match(await sentence.textContent(), /^12 Bereiche vorgemerkt/)
    assert.equal(await clamped(sentence), false, `„12 Bereiche vorgemerkt“ with the hint stands whole (${await sentence.textContent()})`)
    assert.deepEqual(await barsOutside(page), [], 'Schwärzen with 12 areas: no bar reaches over the edge')
    const manyShare = await share()
    assert.ok(manyShare >= 0.5, `with a third line the page keeps half the height (${manyShare.toFixed(3)})`)
    await page.screenshot({ path: `${artifacts}/narrow-redaction-12-320.png` })
    await redaction.getByRole('button', { name: 'Vormerkungen verwerfen', exact: true }).tap()

    // Pen and shape bars.
    for (const tool of ['Stift', 'Rechteck']) {
      await chooseTool(page, tool, 'tap')
      await page.waitForTimeout(300)
      assert.deepEqual(await barsOutside(page), [], `${tool}: no bar reaches over the edge`)
    }
    console.log(`PASS 320: text bar one row with „Mehr“ (Kursiv, Unterstrichen, Drehung), Schwärzen in two rows with the hint whole (page ${Math.round(emptyShare * 100)} %), with 12 areas warning and hint whole, pen and shape bars inside`)
  } finally {
    await context.close()
  }
}

/** 768/1280/1440 keep their bars (T26.10 touches phones only). */
async function wide(width, height, headHeight) {
  const { context, page } = await openPage({ width, height }, false)
  try {
    await page.waitForTimeout(300)
    const head = await box(page, 'header.toolbar'), foot = await box(page, '.app-footer')
    assert.equal(Math.round(head.height), headHeight, `the head keeps its height at ${width} (${head.height})`)
    assert.equal(Math.round(foot.height), 33, `the footer keeps its height at ${width} (${foot.height})`)
    assert.equal(await page.locator('.view-dock').count(), 0, `no phone row at ${width}`)
    assert.equal(await page.locator('.app-footer #draft-save-status').count(), 1, `the save line stays in the footer at ${width}`)
    assert.equal(await page.locator('.app-footer .save-details').count(), 1, `„Details“ stays in the footer at ${width}`)
    for (const name of ['Verkleinern', 'Vergrößern', 'An Breite anpassen', 'Rückgängig', 'Wiederholen', 'Suchen', 'Exportieren']) {
      const button = page.locator('header').getByRole('button', { name, exact: true })
      assert.equal(await button.count(), 1, `„${name}“ is in the head at ${width}`)
      const b = await button.boundingBox()
      assert.ok(b.y >= 0 && b.y + b.height <= head.height + 0.5, `„${name}“ sits in the head at ${width}`)
    }
    assert.equal(await page.locator('header .bar-tasks').count(), 1, `the tasks stay in the head at ${width}`)
    assert.equal(await page.locator('header .bar-fit-zoom').count(), 0, `no zoom-display button at ${width}`)
    console.log(`PASS ${width}: head ${head.height}, footer ${foot.height}, controls where they were`)
  } finally {
    await context.close()
  }
}

try {
  await phone(390, 844)
  await phone(320, 640)
  await narrowBars()
  await wide(768, 1024, 113)
  await wide(1280, 900, 56)
  await wide(1440, 900, 56)
  assert.deepEqual(errors, [], `no page errors (${errors.join(' | ')})`)
} finally {
  await browser.close()
}
})
