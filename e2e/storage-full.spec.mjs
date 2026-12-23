// qa: dev-server (test hooks, /src modules or page.route)
// A full storage (QuotaExceededError) used to hide „Zuletzt bearbeitet“ entirely, so nothing could be deleted to make room
// (Gemini 5). The list stays, the problem stands above it and says to delete older entries; deleting one works.
import { chooseTool, collectErrors, confirmDeleteDraft, draftDeleteButton, draftRows, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { expect } from '@playwright/test'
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

// As browsers really refuse: no `put` throws, the transaction fails later (its `error` event comes before the reason is set).
// The save line names the full storage and opens „Zuletzt bearbeitet“, on wide screens and phones.
for (const [device, viewport] of [['desktop', { width: 1400, height: 1000 }], ['phone', { width: 375, height: 812 }]]) {
  test(`storage-full: a write refused late leads to the list (${device})`, async ({ launchBrowser, baseURL, artifactDir }) => {
    const base = baseURL ?? 'http://127.0.0.1:5199'
    const doc = await PDFDocument.create()
    doc.addPage([595, 842])
    const input = Buffer.from(await doc.save())
    const browser = await launchBrowser()
    const context = await browser.newContext({ viewport, ...(device === 'phone' ? { hasTouch: true } : {}) })
    const page = await context.newPage()
    const errors = []
    collectErrors(page, errors)
    await page.goto(base)
    for (const name of ['alt.pdf', 'neu.pdf']) {
      await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: input })
      await pageReady(page)
      await expect.poll(async () => (await savedDrafts(page)).some(draft => draft.name === name)).toBe(true)
    }
    // `put` is taken, the transaction fails later: `error` comes while `transaction.error` is still null, then `abort` with it.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put
      window.__storageFull = true
      IDBObjectStore.prototype.put = function (...args) {
        const request = put.apply(this, args), { transaction } = this
        if (window.__storageFull && this.name === 'drafts') request.addEventListener('success', () => {
          transaction.dispatchEvent(new Event('error'))
          Object.defineProperty(transaction, 'error', { value: new DOMException('The quota has been exceeded.', 'QuotaExceededError') })
          transaction.abort()
        })
        return request
      }
    })
    await chooseTool(page, 'Ausfüllen')
    await page.locator('.page').first().click({ position: { x: 120, y: 120 } })
    await page.waitForFunction(() => document.activeElement?.matches('.textbox textarea'))
    await page.keyboard.type('passt nicht mehr')
    await page.keyboard.press('Escape')

    const line = page.locator('#draft-save-status')
    await line.getByText(/Nicht gespeichert – Speicher voll/).waitFor()
    await page.screenshot({ path: join(artifactDir, `line-${device}.png`) })
    await line.getByRole('button', { name: 'Zuletzt bearbeitet', exact: true }).click()
    await page.locator('.drafts-menu').waitFor()
    expect(await draftRows(page).count()).toBe(2)
    // Readable on the paper of the menu, not in the colour of the bar around it.
    const [said, bar] = await page.evaluate(() => ['.draft-menu-message', 'header.toolbar'].map(selector => getComputedStyle(document.querySelector(selector)).color))
    expect(said).not.toBe(bar)
    await page.screenshot({ path: join(artifactDir, `list-${device}.png`) })
    await page.evaluate(() => { window.__storageFull = false })
    await draftDeleteButton(page, 'alt.pdf').click()
    await confirmDeleteDraft(page)
    // Tried again by itself in the room the entry left.
    await expect(line).toContainText(/Wieder gespeichert/, { timeout: 15_000 })
    expect((await savedDrafts(page)).flatMap(draft => draft.overlays.map(overlay => overlay.text))).toEqual(['passt nicht mehr'])
    expect(errors).toEqual([])
  })
}
