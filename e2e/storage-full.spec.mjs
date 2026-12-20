// qa: dev-server (test hooks, /src modules or page.route)
// A full storage (QuotaExceededError) used to hide „Zuletzt bearbeitet“ entirely, so nothing could be deleted to make room
// (Gemini 5). The list stays, the problem stands above it and says to delete older entries; deleting one works.
import { chooseTool, collectErrors, confirmDeleteDraft, draftDeleteButton, draftRows, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { test } from './smoke-fixtures.mjs'

test('storage-full', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5199'
const doc = await PDFDocument.create()
doc.addPage([595, 842])
const input = Buffer.from(await doc.save())

const browser = await launchBrowser()
const errors = []
async function until(check, what, ms = 10_000) {
  const deadline = Date.now() + ms
  while (!await check()) {
    assert.ok(Date.now() < deadline, what)
    await new Promise(resolve => setTimeout(resolve, 100))
  }
}
try {
  const context = await browser.newContext({ viewport: { width: 1400, height: 1000 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)
  for (const name of ['alt.pdf', 'neu.pdf']) {
    await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: input })
    await pageReady(page)
    await until(async () => (await savedDrafts(page)).some(draft => draft.name === name), `${name} is saved`)
  }
  // From now on the browser refuses every new draft record: its storage is full.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    window.__storageFull = true
    IDBObjectStore.prototype.put = function (...args) {
      if (window.__storageFull && this.name === 'drafts') throw new DOMException('The quota has been exceeded.', 'QuotaExceededError')
      return put.apply(this, args)
    }
  })
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 120, y: 120 } })
  await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
  await page.keyboard.type('passt nicht mehr')
  await page.keyboard.press('Escape')

  await openDrafts(page)
  const menu = page.locator('.drafts-menu')
  await menu.getByText(/Speicher dieses Browsers ist voll/).waitFor()
  assert.equal(await draftRows(page).count(), 2, 'the list stays under the problem')
  await draftDeleteButton(page, 'alt.pdf').click()
  await confirmDeleteDraft(page)
  await until(async () => !(await savedDrafts(page)).some(draft => draft.name === 'alt.pdf'), 'the older entry is deleted')
  assert.deepEqual(errors.filter(error => !/QuotaExceededError|quota/i.test(String(error))), [])
  console.log('PASS storage-full: bei vollem Speicher bleibt „Zuletzt bearbeitet“ sichtbar, sagt den Grund, und ein älterer Eintrag lässt sich löschen.')
} finally { await browser.close() }
})
