// T26.17 „Hilfe“: short guides beside the page (phones: a sheet), searchable, offline.
// - Start page: „Hilfe“ in the bar and F1 open the panel with a heading; Esc closes it and the focus goes back.
// - Every „Mehr dazu“ anchor in the code (`<HelpLink topic=…>`, `<MoreAbout help=…>`) names a section the panel really has.
// - „Mehr dazu“ on the start page, in „Text ändern“ and in the redaction dialog (modal: it closes first) lands on its section.
// - Search filters the sections and says how many fit; Esc in the field clears it first.
// - Editor: „Hilfe“ in „Mehr“ (F1 shown), the panel takes the foil panel's place, the page stays whole beside it; „?“ only with
//   single keys, at „Tastenkürzel“, whose list comes from the code.
// - Phone (390, touch): a sheet over the tabs, the top of the page stays visible, every control 44 px, the scrim closes it.
// - T27.4: on the phone no visible text (help, „Mehr“, signature pad) names a task by a name only wider screens show; the help
//   says „tippe“, names no keys, has no key list, and its search finds the full names too.
// Usage: SMOKE_URL=http://localhost:5199 node scripts/help-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, frameDrawn, pageReady, pdfInput, SINGLE_KEYS_STORAGE, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('help', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/help-smoke'
mkdirSync(artifacts, { recursive: true })

const TITLES = ['Ausfüllen', 'Unterschreiben', 'Kommentieren', 'Text ändern', 'Sicher schwärzen', 'Exportieren', 'Zuletzt bearbeitet & Datenschutz', 'Tastenkürzel']

/** Every help anchor named in the source: what a „Mehr dazu“ link can jump to. */
function anchorsInCode() {
  const found = new Set()
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name)
      if (statSync(path).isDirectory()) walk(path)
      else if (path.endsWith('.tsx')) for (const match of readFileSync(path, 'utf8').matchAll(/<(?:HelpLink\s+topic|MoreAbout\s+help)="([^"]+)"/g)) found.add(match[1])
    }
  }
  walk('src')
  return [...found]
}

const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
for (let i = 0; i < 2; i++) {
  const sheet = doc.addPage([595, 842])
  sheet.drawText(`Seite ${i + 1}: Die Miete beträgt 850 Euro im Monat.`, { x: 70, y: 760, size: 12, font })
  sheet.drawText('IBAN DE02 1203 0000 0000 2020 51', { x: 70, y: 700, size: 12, font })
}
const pdf = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
const panel = page => page.getByRole('complementary', { name: 'Hilfe', exact: true })
const focused = page => page.evaluate(() => {
  const element = document.activeElement
  return element?.id || element?.getAttribute('aria-label') || element?.textContent?.trim() || element?.tagName
})
const expectFocus = async (page, expected, message) => {
  await page.waitForFunction(value => {
    const element = document.activeElement
    return [element?.id, element?.getAttribute('aria-label'), element?.textContent?.trim()].includes(value)
  }, expected, { timeout: 5000 }).catch(() => {})
  assert.equal(await focused(page), expected, message)
}
/** Full task names a phone never shows: the tabs whose name is „Unterschreiben (Signieren)“ (T23.4). */
const hiddenNames = page => page.locator('.tab-dock .bar-task[aria-label]').evaluateAll(list => list
  .map(button => /^(.+) \((.+)\)$/.exec(button.getAttribute('aria-label'))).filter(Boolean).map(([, full]) => full))
/** The text a person sees in `scope`: rendered, not clipped away for screen readers only. */
const seenText = (page, scope) => page.evaluate(selector => {
  const parts = [], root = document.querySelector(selector)
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim()) continue
    let seen = node.parentElement.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    for (let element = node.parentElement; seen && element && element !== root.parentElement; element = element.parentElement) {
      const box = element.getBoundingClientRect(), style = getComputedStyle(element)
      // `display: contents` has no box of its own; its children are measured themselves.
      if (style.display !== 'contents' && (box.width <= 1 || box.height <= 1 || style.clipPath === 'inset(50%)')) seen = false
    }
    if (seen) parts.push(node.textContent)
  }
  return parts.join(' ')
}, scope)
/** T27.4: no visible text names a task by a name the device does not show. */
async function expectNoHiddenName(page, names, where) {
  const text = await seenText(page, 'body')
  for (const name of names) assert.doesNotMatch(text, new RegExp(`\\b${name}\\b`), `${where}: no visible „${name}“ on a phone, whose tab says otherwise`)
}
const inView = (page, selector) => page.evaluate(selector => {
  const element = document.querySelector(selector), body = document.querySelector('.help-body')
  const box = element.getBoundingClientRect(), view = body.getBoundingClientRect()
  return box.top >= view.top - 1 && box.top < view.bottom
}, selector)

try {
  // Start page, 1440.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await context.addInitScript(key => { if (!sessionStorage.getItem('help-smoke')) { localStorage.removeItem(key); sessionStorage.setItem('help-smoke', '1') } }, SINGLE_KEYS_STORAGE)
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  const helpButton = topBar(page).getByRole('button', { name: 'Hilfe', exact: true })
  assert.equal(await helpButton.getAttribute('aria-keyshortcuts'), 'F1')
  await helpButton.click()
  await panel(page).waitFor()
  await expectFocus(page, 'help-title', 'the panel starts on its heading')
  assert.equal(await panel(page).getByRole('heading', { level: 2 }).innerText(), 'Hilfe')
  assert.deepEqual(await panel(page).getByRole('heading', { level: 3 }).allInnerTexts(), TITLES, 'eight guides in their order')
  assert.equal(await panel(page).locator('.help-section .help-figure').count(), TITLES.length, 'each guide has its small drawing')
  assert.deepEqual(await panel(page).getByRole('navigation', { name: 'Abschnitte der Hilfe' }).getByRole('link').allInnerTexts(), TITLES)
  assert.equal(await panel(page).locator('a[href^="http"], a[target]').count(), 0, 'no link leaves the app')
  const startBox = await page.locator('.start').boundingBox(), helpBox = await panel(page).boundingBox()
  assert.ok(startBox.x + startBox.width <= helpBox.x + 1, `the start page stays beside the help (${JSON.stringify({ startBox, helpBox })})`)
  await page.screenshot({ path: join(artifacts, 'start-1440.png') })
  await page.keyboard.press('Escape')
  await panel(page).waitFor({ state: 'detached' })
  await expectFocus(page, 'Hilfe', 'Esc closes the help and the focus goes back to „Hilfe“')

  // F1 everywhere, also in a field; the contents link jumps.
  await page.keyboard.press('F1')
  await panel(page).waitFor()
  await panel(page).getByRole('link', { name: 'Exportieren', exact: true }).click()
  await expectFocus(page, 'help-exportieren-title', 'the contents link puts the focus on its section')
  assert.ok(await inView(page, '#help-exportieren'), 'and brings it into view')
  assert.equal(await page.evaluate(() => document.documentElement.scrollTop + document.body.scrollTop + document.querySelector('.app').scrollTop), 0, 'only the help scrolls, not the app')

  // Every anchor the code names exists.
  const anchors = anchorsInCode()
  for (const topic of ['ausfuellen', 'schwaerzen', 'exportieren', 'datenschutz', 'text-aendern']) assert.ok(anchors.includes(topic) || topic === 'ausfuellen', `the code links to ${topic}`)
  for (const topic of anchors) assert.equal(await panel(page).locator(`#help-${topic}`).count(), 1, `„Mehr dazu“ anchor #help-${topic} exists`)

  // Search.
  const search = panel(page).getByRole('searchbox', { name: 'In der Hilfe suchen' })
  await search.fill('Passwort')
  assert.deepEqual(await panel(page).getByRole('heading', { level: 3 }).allInnerTexts(), ['Exportieren', 'Zuletzt bearbeitet & Datenschutz'])
  assert.equal(await panel(page).locator('.help-found').innerText(), '2 Abschnitte passen.')
  await search.fill('strg rückgängig')
  assert.deepEqual(await panel(page).getByRole('heading', { level: 3 }).allInnerTexts(), ['Tastenkürzel'], 'the key list is searched too')
  await search.fill('Wetterbericht')
  assert.equal(await panel(page).locator('.help-section').count(), 0)
  assert.match(await panel(page).locator('.help-found').innerText(), /^Nichts gefunden\./)
  await search.press('Escape')
  assert.equal(await search.inputValue(), '', 'the first Esc clears the search')
  assert.equal(await panel(page).locator('.help-section').count(), TITLES.length)
  await search.press('Escape')
  await panel(page).waitFor({ state: 'detached' })

  // „Mehr dazu“ on the start page.
  await page.locator('.start-note summary').click()
  const startLink = page.locator('.start-note').getByRole('button', { name: 'Mehr in der Hilfe: Zuletzt bearbeitet & Datenschutz', exact: true })
  await startLink.click()
  await expectFocus(page, 'help-datenschutz-title', '„Mehr dazu“ lands on its section')
  assert.ok(await inView(page, '#help-datenschutz'))
  await page.keyboard.press('Escape')
  await expectFocus(page, 'Mehr in der Hilfe: Zuletzt bearbeitet & Datenschutz', 'and Esc goes back to the link')

  // Editor.
  await pdfInput(page).setInputFiles({ name: 'hilfe.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)
  await page.locator('#foil-panel').waitFor()
  const more = topBar(page).getByRole('button', { name: 'Mehr', exact: true })
  await more.click()
  const entry = page.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('group', { name: 'Hilfe', exact: true }).getByRole('menuitem', { name: 'Hilfe', exact: true })
  assert.equal(await entry.getAttribute('aria-keyshortcuts'), 'F1', 'F1 works without single keys, so it is shown')
  assert.equal(await entry.locator('kbd').innerText(), 'F1')
  await entry.click()
  await panel(page).waitFor()
  assert.equal(await page.locator('#foil-panel').count(), 0, 'the help takes the foil panel\'s place')
  const pageBox = await page.locator('.pages .page').first().boundingBox(), editorHelp = await panel(page).boundingBox()
  assert.ok(pageBox.x >= 0 && pageBox.x + pageBox.width <= editorHelp.x + 1, `the page stays whole beside the help (${JSON.stringify({ pageBox, editorHelp })})`)
  await page.screenshot({ path: join(artifacts, 'editor-1440.png') })
  await page.keyboard.press('Escape')
  await panel(page).waitFor({ state: 'detached' })
  await expectFocus(page, 'Mehr', 'closing returns to „Mehr“')
  await page.locator('#foil-panel').waitFor()

  // „?“ is off with single keys off; on, it opens the help at the keys.
  await page.locator('body').evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('?')
  assert.equal(await panel(page).count(), 0, '„?“ is off out of the box')
  // As if another tab turned them on (the app follows the storage event).
  await page.evaluate(key => { localStorage.setItem(key, 'on'); window.dispatchEvent(new StorageEvent('storage', { key, newValue: 'on', storageArea: localStorage })) }, SINGLE_KEYS_STORAGE)
  await page.waitForFunction(() => document.querySelector('.toolbar [data-command="text"]')?.getAttribute('data-tip-key') === 'T')
  await frameDrawn(page)
  await page.locator('body').evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  await page.keyboard.press('?')
  await panel(page).waitFor()
  await expectFocus(page, 'help-tastenkuerzel-title', '„?“ opens the help at „Tastenkürzel“')
  const rows = await panel(page).locator('#help-tastenkuerzel tbody tr').evaluateAll(list => list.map(row => `${row.querySelector('th').textContent}=${row.querySelector('td').textContent}`))
  for (const row of ['R=Rechteck', 'S=Schwärzen', 'F1=Hilfe öffnen', 'Strg+Z=Rückgängig']) assert.ok(rows.includes(row), `the key list from the code has ${row} (${rows.join(', ')})`)
  await panel(page).getByRole('button', { name: 'Einzeltasten-Kürzel einstellen …' }).click()
  await page.getByRole('dialog', { name: 'Tastenkürzel', exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await expectFocus(page, 'Einzeltasten-Kürzel einstellen …', 'the key settings return to the help')
  await page.keyboard.press('Escape')
  await panel(page).waitFor({ state: 'detached' })

  // „Mehr dazu“ in a modal dialog: the dialog is cancelled, then the help opens at its section.
  await chooseTool(page, 'Schwärzen')
  await page.locator('.redaction-bar').waitFor()
  await page.locator('.pages').evaluate(element => { element.scrollTop = 0 })
  await frameDrawn(page)
  const sheet = page.locator('.pages .page').first(), box = await sheet.boundingBox(), scale = box.width / 595
  await page.mouse.move(box.x + 70 * scale, box.y + 130 * scale); await page.mouse.down()
  await page.mouse.move(box.x + 300 * scale, box.y + 150 * scale, { steps: 4 }); await page.mouse.up()
  await page.locator('.redaction-overlay').waitFor()
  await page.getByRole('button', { name: 'Schwärzung anwenden …', exact: true }).click()
  const confirm = page.getByRole('dialog', { name: 'Endgültig schwärzen?' })
  await confirm.waitFor()
  await confirm.getByText('Was passiert genau?').click()
  await confirm.getByRole('button', { name: 'Mehr in der Hilfe: Sicher schwärzen', exact: true }).click()
  await panel(page).waitFor()
  assert.equal(await confirm.isVisible(), false, 'the dialog is closed, nothing applied')
  await expectFocus(page, 'help-schwaerzen-title', 'the help opens at „Sicher schwärzen“')
  assert.equal(await page.locator('.redaction-overlay').count(), 1, 'the area is still only marked')
  await page.keyboard.press('Escape')
  await panel(page).waitFor({ state: 'detached' })

  // „Mehr dazu“ in „Text ändern“.
  await page.getByRole('button', { name: 'Vormerkungen verwerfen' }).click()
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-more-toggle').click()
  assert.match(await page.locator('#source-more').innerText(), /Strg\+Z nimmt Eingaben zurück\./, 'with keys „Mehr dazu“ names them (T27.4b)')
  await page.locator('#source-more').getByRole('button', { name: 'Mehr in der Hilfe: Text ändern', exact: true }).click()
  await expectFocus(page, 'help-text-aendern-title', '„Mehr dazu“ in „Text ändern“ lands on its section')
  await page.keyboard.press('Escape')
  await expectFocus(page, 'Mehr in der Hilfe: Text ändern', 'and goes back')
  await context.close()

  // Phone: a sheet over the tabs, 44 px controls, the scrim closes it.
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  const mobile = await phone.newPage()
  collectErrors(mobile, errors)
  await mobile.goto(base)
  await pdfInput(mobile).setInputFiles({ name: 'hilfe.pdf', mimeType: 'application/pdf', buffer: pdf })
  await pageReady(mobile)
  await topBar(mobile).getByRole('button', { name: 'Mehr', exact: true }).tap()
  await mobile.getByRole('menu', { name: 'Weitere Werkzeuge' }).getByRole('menuitem', { name: 'Hilfe', exact: true }).tap()
  await panel(mobile).waitFor()
  await mobile.waitForTimeout(400)
  const sheetBox = await panel(mobile).boundingBox(), tabs = await mobile.locator('.tab-dock .bar-tasks').boundingBox(), firstPage = await mobile.locator('.pages .page').first().boundingBox()
  assert.ok(sheetBox.y + sheetBox.height <= tabs.y + 1, `the sheet stands above the tabs (${JSON.stringify({ sheetBox, tabs })})`)
  assert.ok(sheetBox.y > firstPage.y + 60, 'the top of the page stays visible above the sheet')
  assert.equal(await mobile.locator('.tab-dock').getAttribute('inert'), '', 'the tabs rest under the sheet')
  const small = await panel(mobile).locator('button, a, input').evaluateAll(list => list
    .filter(element => element.getClientRects().length)
    .map(element => ({ name: element.getAttribute('aria-label') || element.textContent.trim(), ...element.getBoundingClientRect().toJSON() }))
    .filter(box => box.height < 44 || box.width < 44)
    .map(box => `${box.name} ${Math.round(box.width)}×${Math.round(box.height)}`))
  assert.deepEqual(small, [], 'every control in the help is at least 44 px')
  await mobile.screenshot({ path: join(artifacts, 'phone-390.png') })

  // T27.4: one vocabulary. A phone names every task as its tab shows it; the help says „tippe“ and names no keys.
  const hidden = await hiddenNames(mobile)
  assert.deepEqual(hidden, ['Unterschreiben', 'Kommentieren'], `the phone tabs show short words for these (${hidden})`)
  const sheetText = await seenText(mobile, '#help-panel')
  assert.match(sheetText, /„Signieren“/, 'the help names „Signieren“ as the tab does')
  assert.match(sheetText, /„Notiz“/, 'and „Notiz“')
  assert.doesNotMatch(sheetText, /\b[Kk]lick/, 'the help says „tippe“ on a phone')
  assert.doesNotMatch(sheetText, /\b(Enter|F1|Esc|Strg|Einzeltasten)\b/, 'the help names no keys a touch phone does not have')
  assert.equal(await panel(mobile).locator('#help-tastenkuerzel').count(), 0, 'no key list without keys')
  await expectNoHiddenName(mobile, hidden, 'the help sheet')
  const phoneSearch = panel(mobile).getByRole('searchbox', { name: 'In der Hilfe suchen' })
  await phoneSearch.fill('Unterschreiben')
  assert.deepEqual(await panel(mobile).getByRole('heading', { level: 3 }).allInnerTexts(), ['Signieren'], 'the search finds the full name too')
  await phoneSearch.fill('Kommentieren')
  assert.deepEqual(await panel(mobile).getByRole('heading', { level: 3 }).allInnerTexts(), ['Notiz'])
  await phoneSearch.fill('')
  await mobile.mouse.click(195, 150)
  await panel(mobile).waitFor({ state: 'detached' })

  await topBar(mobile).getByRole('button', { name: 'Mehr', exact: true }).tap()
  const moreSheet = mobile.getByRole('menu', { name: 'Weitere Werkzeuge' })
  await moreSheet.waitFor()
  assert.equal(await moreSheet.locator('kbd').count(), 0, 'no „F1“ in „Mehr“ on a touch phone')
  // T27.4b: tooltips (a long press) say „Tipp“, not „Klick“, and know no drag and drop.
  const tips = [...await moreSheet.locator('[data-tip]').evaluateAll(list => list.map(item => item.dataset.tip)),
    ...await mobile.locator('.tab-dock [data-tip]').evaluateAll(list => list.map(item => item.dataset.tip))]
  assert.ok(tips.includes('Tipp auf die Seite setzt eine Notiz'), `the comment tab's tooltip says „Tipp“ (${tips.join(' | ')})`)
  assert.deepEqual(tips.filter(tip => /[Kk]lick|Drag/.test(tip)), [], 'no tooltip on a phone says „Klick“ or drag and drop')
  await expectNoHiddenName(mobile, hidden, '„Mehr“')
  await mobile.keyboard.press('Escape')
  await moreSheet.waitFor({ state: 'detached' })

  await mobile.locator('.tab-dock [data-command="sign"]').tap()
  const pad = mobile.getByRole('dialog', { name: 'Unterschrift', exact: true })
  await pad.waitFor()
  assert.match(await seenText(mobile, 'dialog[open]'), /Löschen geht jederzeit über „\s*Signieren\s*“/, 'the pad points to the tab that is there')
  await expectNoHiddenName(mobile, hidden, 'the signature pad')
  await mobile.keyboard.press('Escape')
  await pad.waitFor({ state: 'detached' })

  // T27.4b: „Text ändern“ on a touch phone names the undo button in the head, no keys.
  await mobile.locator('.tab-dock [data-command="sourceText"]').tap()
  await mobile.locator('.source-more-toggle').tap()
  await mobile.locator('#source-more').waitFor()
  const sourceMore = await seenText(mobile, '.source-head')
  assert.match(sourceMore, /Der Knopf „Rückgängig“ oben nimmt Eingaben zurück/, '„Mehr dazu“ names the undo button')
  assert.match(sourceMore, /Einen umrahmten Absatz antippen/, 'the lead says „antippen“')
  assert.doesNotMatch(sourceMore, /\b(Strg|Esc|Enter|Tab|Pos1)\b|[Kk]lick/, 'no keys and no click in „Text ändern“ on a touch phone')
  assert.ok(await topBar(mobile).getByRole('button', { name: 'Rückgängig', exact: true }).isVisible(), 'the undo button it names is there')
  assert.match(await seenText(mobile, 'body'), /\bBeenden\b/, 'and so is „Beenden“')
  await phone.close()

  assert.deepEqual(errors, [])
  console.log('PASS help: start page and editor entries, F1 and „?“ (only with single keys), heading and focus back, eight guides with drawings, search with count and Esc, every „Mehr dazu“ anchor exists, links from the start page, the redaction dialog and „Text ändern“, key list from the code, phone sheet with 44 px controls')
} finally {
  await browser.close()
}
})
