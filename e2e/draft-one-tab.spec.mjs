// qa: dev-server (test hooks, /src modules or page.route)
// Ein PDF, ein schreibender Tab: a draft open in one tab is taken over by another only after asking, and the first tab saves
// and closes it; different PDFs in different tabs are written side by side. Nothing ends up as a second version.
import { chooseTool, collectErrors, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

for (const { name, options } of [
  { name: 'draft-one-tab', options: { viewport: { width: 1400, height: 1000 } } },
  { name: 'draft-one-tab on the phone', options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]) test(name, async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const pdf = async () => { const doc = await PDFDocument.create(); doc.addPage([595, 842]); return Buffer.from(await doc.save()) }

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext(options)
  const a = await context.newPage(), b = await context.newPage()
  collectErrors(a, errors); collectErrors(b, errors)
  const addBox = async (page, at, text) => {
    await chooseTool(page, 'Ausfüllen')
    await page.locator('.page').first().click({ position: at })
    await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
    await page.keyboard.type(text)
  }
  const texts = page => page.locator('.textbox textarea').evaluateAll(areas => areas.map(area => area.value))
  const stored = async (page, text) => {
    const deadline = Date.now() + 15_000
    while (!(await savedDrafts(page)).some(draft => draft.overlays.some(overlay => overlay.text === text))) assert.ok(Date.now() < deadline, `${text} is saved`)
  }
  const openNamed = async (page, name) => {
    await openDrafts(page)
    await page.locator('.draft-open').filter({ hasText: name }).first().click()
  }

  await a.goto(base)
  await pdfInput(a).setInputFiles({ name: 'eins.pdf', mimeType: 'application/pdf', buffer: await pdf() })
  await pageReady(a)
  await addBox(a, { x: 120, y: 120 }, 'Erste')
  await stored(a, 'Erste')
  // Typed after the last save, not yet saved: taking over must bring it along.
  await a.keyboard.type(' Zeile')

  // Tab B asks before it opens the PDF open in A; cancelling leaves it there.
  await b.goto(base)
  await openNamed(b, 'eins.pdf')
  const ask = b.getByRole('dialog', { name: 'In einem anderen Tab geöffnet' })
  await ask.waitFor()
  await ask.getByRole('button', { name: 'Abbrechen' }).click()
  assert.equal(await b.locator('.page').count(), 0, 'B opened nothing')
  assert.equal(await a.locator('.page').count(), 1, 'A keeps it')

  await openNamed(b, 'eins.pdf')
  await ask.getByRole('button', { name: 'Hier übernehmen' }).click()
  await b.waitForFunction(() => document.querySelector('.textbox textarea')?.value === 'Erste Zeile')
  await a.getByText('„eins.pdf“ wird jetzt in einem anderen Tab bearbeitet.', { exact: false }).first().waitFor()
  assert.equal(await a.locator('.page').count(), 0, 'A closed it')

  // B goes on in the same entry, and A opens another PDF: both write, side by side.
  await addBox(b, { x: 300, y: 320 }, 'Aus B')
  await stored(b, 'Aus B')
  await pdfInput(a).setInputFiles({ name: 'zwei.pdf', mimeType: 'application/pdf', buffer: await pdf() })
  await pageReady(a)
  await addBox(a, { x: 120, y: 120 }, 'Aus A')
  await stored(a, 'Aus A')
  const drafts = await savedDrafts(a)
  assert.equal(drafts.length, 2, `two PDFs, no second version: ${drafts.map(draft => draft.name).join(', ')}`)
  const one = drafts.find(draft => draft.name === 'eins.pdf')
  assert.deepEqual(one.overlays.map(overlay => overlay.text).filter(Boolean).sort(), ['Aus B', 'Erste Zeile'])
  assert.deepEqual(await texts(b), ['Erste Zeile', 'Aus B'])

  // A cannot remove the PDF B has open (docs/unumkehrbare-aktionen.md): it stays.
  await a.keyboard.press('Escape')
  await openDrafts(a)
  await a.locator('.drafts-menu .draft-row').filter({ hasText: 'eins.pdf' }).locator('.draft-delete').click()
  await a.getByText('Dieses PDF ist in einem anderen Tab geöffnet und wurde nicht entfernt.', { exact: false }).first().waitFor()
  assert.equal((await savedDrafts(a)).length, 2, 'nothing removed')
  assert.deepEqual(errors, [])
  console.log(`PASS ${name}: ein PDF wird nur in einem Tab bearbeitet; Übernehmen fragt, speichert im anderen Tab und schließt dort; verschiedene PDFs schreiben nebeneinander.`)
} finally { await browser.close() }
})
