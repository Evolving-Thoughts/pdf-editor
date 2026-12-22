// qa: dev-server (test hooks, /src modules or page.route)
// „Zuletzt bearbeitet“ with entries that do not open: one whose PDF is gone says so and stays in the list, one whose record is
// damaged is missing in the list, and the list says that instead of keeping quiet.
import { collectErrors, openDrafts, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { test } from './smoke-fixtures.mjs'

test('draft-unreadable', async ({ launchBrowser, baseURL, artifactDir }) => {
  const base = baseURL ?? 'http://127.0.0.1:5199'
  const doc = await PDFDocument.create()
  doc.addPage([595, 842])
  const input = Buffer.from(await doc.save())
  const browser = await launchBrowser()
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(base)
  for (const name of ['kaputt.pdf', 'ohne-datei.pdf']) {
    await pdfInput(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: input })
    await pageReady(page)
    await expect.poll(async () => (await savedDrafts(page)).some(draft => draft.name === name)).toBe(true)
  }
  const id = Object.fromEntries((await savedDrafts(page)).map(draft => [draft.name, draft.id]))
  await page.evaluate(async ([damaged, withoutPdf]) => {
    const db = await new Promise(resolve => { const r = indexedDB.open('pdf-editor-vault'); r.onsuccess = () => resolve(r.result) })
    const write = db.transaction(['drafts', 'draft-bytes'], 'readwrite'), drafts = write.objectStore('drafts')
    const read = drafts.get(damaged)
    read.onsuccess = () => { const data = new Uint8Array(read.result.data.slice(0)); data[0] ^= 0xff; drafts.put({ ...read.result, data: data.buffer }, damaged) }
    write.objectStore('draft-bytes').delete(withoutPdf)
    await new Promise(resolve => { write.oncomplete = resolve })
    db.close()
  }, [id['kaputt.pdf'], id['ohne-datei.pdf']])

  await page.reload()
  await openDrafts(page)
  const recent = page.locator('.start .recent')
  await expect(recent.getByText('Ein Eintrag lässt sich nicht öffnen. Er bleibt gespeichert.')).toBeVisible()
  await expect(recent.locator('.draft-open')).toHaveCount(1)
  await recent.locator('.draft-open').click()
  await expect(page.getByText('„ohne-datei.pdf“ konnte nicht geöffnet werden. Im gespeicherten Bearbeitungsstand fehlt die PDF-Datei. Der Eintrag bleibt in „Zuletzt bearbeitet“.')).toBeVisible()
  await expect(recent.locator('.draft-open')).toHaveCount(1)
  await page.screenshot({ path: join(artifactDir, 'start.png') })
  // Nothing was deleted: both records still lie in the vault.
  expect(await page.evaluate(async () => {
    const db = await new Promise(resolve => { const r = indexedDB.open('pdf-editor-vault'); r.onsuccess = () => resolve(r.result) })
    const count = db.transaction('drafts').objectStore('drafts').count()
    return new Promise(resolve => { count.onsuccess = () => { db.close(); resolve(count.result) } })
  })).toBe(2)
  expect(errors).toEqual([])
})
