// T24.6 Systemstatus und Alltagssprache: the panel names what is being typed, the footer claims a save only after
// a change, a failed opening names its one cause, an empty search says so, lifted shows one filled button,
// and on a touch phone the file sheet has no key overview and the save line is one line.
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { chooseTool, collectErrors, foilGrip, openFoil, pageReady, pdfInput, SHORTCUTS_ENTRY } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('status-language', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5173'
const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([600, 800]).drawText('Mietvertrag zwischen Erika Mustermann und der Verwaltung.', { x: 40, y: 700, size: 13, font })
doc.addPage([600, 800])
const bytes = Buffer.from(await doc.save())
const pdf = { name: 'Mietvertrag.pdf', mimeType: 'application/pdf', buffer: bytes }
const notPdf = { name: 'brief.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Hallo, ich bin ein Brief.') }
const status = page => page.locator('.draft-save-status [role="status"]')
const filled = page => page.evaluate(() => {
  const fill = getComputedStyle(document.querySelector('.lift-banner button')).backgroundColor
  // The page's own marks (comment pins) are content, not actions.
  return [...document.querySelectorAll('button')].filter(b => !b.closest('.pages .page') && b.checkVisibility() && getComputedStyle(b).backgroundColor === fill).map(b => b.textContent.trim())
})

const browser = await launchBrowser()
const errors = []
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  collectErrors(page, errors)
  await page.goto(base)

  // Start page: the cause, and nothing about a document that stays open.
  await pdfInput(page).setInputFiles(notPdf)
  const alert = page.getByRole('alert').filter({ hasText: 'konnte nicht geöffnet werden' })
  assert.equal(await alert.textContent(), '„brief.pdf“ konnte nicht geöffnet werden. Die Datei ist kein PDF.')

  // Opening writes the draft, but nothing was changed: the line says saving is on, not that it happened.
  await pdfInput(page).setInputFiles(pdf)
  await pageReady(page)
  await page.waitForTimeout(1200)
  assert.equal(await status(page).textContent(), 'Automatisches Speichern ist aktiv · nur auf diesem Gerät')

  // With a document open, a failed opening says that it stays.
  await pdfInput(page).setInputFiles(notPdf)
  await page.getByRole('alert').filter({ hasText: 'Der bisherige Stand bleibt geöffnet.' }).waitFor()

  // The panel names a textbox and a comment with what is being typed, before typing ends.
  const panel = await openFoil(page)
  await chooseTool(page, 'Ausfüllen')
  const sheet = page.locator('.pages .page').first(), box = await sheet.boundingBox()
  await page.mouse.click(box.x + 80, box.y + 300)
  await page.locator('.textbox textarea').pressSequentially('Erika', { delay: 15 })
  await panel.locator('.foil-title', { hasText: 'Textfeld „Erika“' }).waitFor()
  await page.locator('.textbox textarea').press('Escape')
  await chooseTool(page, 'Kommentieren')
  await page.mouse.click(box.x + 300, box.y + 420)
  const note = page.getByRole('textbox', { name: 'Kommentartext', exact: true })
  await note.pressSequentially('Bitte prüfen', { delay: 15 })
  await panel.locator('.foil-title', { hasText: 'Kommentar „Bitte prüfen“' }).waitFor()
  assert.equal(await panel.locator('.foil-title', { hasText: 'ohne Text' }).count(), 0, 'no entry reads „ohne Text“ while text stands on the page')
  await note.press('Control+Enter')
  await page.keyboard.press('Escape')

  // After a change the automatic save speaks.
  await page.locator('.draft-save-status').filter({ hasText: /^Automatisch gespeichert · / }).waitFor()

  // Empty search: a sentence, and the hint about pages without text, without the word OCR.
  await page.keyboard.press('Control+f')
  await page.getByRole('textbox', { name: 'Suchtext', exact: true }).fill('Kaution')
  await page.locator('.search-controls [role="status"]', { hasText: 'Nichts gefunden.' }).waitFor()
  const hint = await page.locator('.search-blank').textContent()
  assert.match(hint, /^1 Seite hat keinen lesbaren Text, vermutlich eine gescannte Seite\./)
  assert.doesNotMatch(await page.locator('.search-window').innerText(), /OCR/)
  await page.getByRole('button', { name: 'Suche schließen', exact: true }).click()

  // Lifted: „Folie wieder auflegen“ is the one filled button, Export stays usable but quiet.
  await foilGrip(page).click()
  await page.locator('.lift-banner').waitFor()
  // Export fades its fill (--dur): read the colours once it is quiet and no button is still changing, not after a fixed wait.
  await page.waitForFunction(() => document.querySelector('header .export-button[data-quiet]') && [...document.querySelectorAll('button')].every(b => !b.getAnimations().length))
  assert.deepEqual(await filled(page), ['Folie wieder auflegen'])
  const exportButton = page.locator('header .export-button')
  assert.equal(await exportButton.getAttribute('aria-disabled'), null, 'Export stays available while lifted')
  await page.keyboard.press('Escape')
  await page.locator('.lift-banner').waitFor({ state: 'detached' })
  assert.notEqual(await exportButton.getAttribute('data-quiet'), '', 'Export is filled again once the foil lies on')
  await page.close()

  // Touch phone: no key overview in the file sheet, one save line above the tabs.
  const phone = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  collectErrors(phone, errors)
  await phone.goto(base)
  await pdfInput(phone).setInputFiles(pdf)
  await pageReady(phone)
  await phone.waitForTimeout(800)
  const line = await phone.evaluate(() => {
    const text = document.querySelector('.draft-save-status [role="status"]'), footer = document.querySelector('.app-footer')
    // T27.4: phones show a short line (aria-hidden) and read out the full one.
    const spoken = [...text.querySelectorAll('*')].filter(element => !element.closest('[aria-hidden="true"]') && !element.children.length).map(element => element.textContent).join('')
    return { lines: Math.round(text.getBoundingClientRect().height / parseFloat(getComputedStyle(text).lineHeight)), footer: Math.round(footer.getBoundingClientRect().height), spoken }
  })
  assert.equal(line.lines, 1, 'the save line is one line on a phone')
  assert.ok(line.footer <= 50, `the footer is one row (${line.footer} px)`)
  assert.equal(line.spoken, 'Automatisches Speichern ist aktiv · nur auf diesem Gerät', 'the device note is still read out')
  await phone.locator('header .bar-file').first().click()
  const items = await phone.getByRole('menu', { name: 'Datei' }).getByRole('menuitem').allTextContents()
  assert.ok(items.some(item => item.startsWith('PDF öffnen')), 'the sheet is open')
  assert.ok(!items.includes(SHORTCUTS_ENTRY), 'no key overview on a touch phone')
  assert.equal(await phone.getByRole('menu', { name: 'Datei' }).locator('kbd').count(), 0, 'T24.7: no „Strg+S“ on a touch phone')
  await phone.close()

  // A narrow window with a mouse keeps the overview.
  const narrow = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await narrow.goto(base)
  await pdfInput(narrow).setInputFiles(pdf)
  await pageReady(narrow)
  await narrow.locator('header .bar-file').first().click()
  assert.ok((await narrow.getByRole('menu', { name: 'Datei' }).getByRole('menuitem').allTextContents()).includes(SHORTCUTS_ENTRY))
  assert.equal(await narrow.getByRole('menu', { name: 'Datei' }).locator('kbd').first().textContent(), 'Strg+S')
  await narrow.close()

  assert.deepEqual(errors, [])
  console.log('status-language smoke passed')
} finally {
  await browser.close()
}
})
