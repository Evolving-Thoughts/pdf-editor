// qa: dev-server (test hooks, /src modules or page.route)
import { closePages, collectErrors, pageReady, pdfInput, togglePages } from './browser-helper.mjs'
// T35.2: a page rebuild that fails is said with „Erneut versuchen“ and never locks undo, the one way back. The dev server's
// hook `window.__failPageBuilds` lets the next rebuild fail (src/ui/devHooks.ts).
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { test } from './smoke-fixtures.mjs'

test('page-rebuild', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://127.0.0.1:5181'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/page-rebuild-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create()
doc.addPage([200, 300]); doc.addPage([300, 200])
const file = { name: 'zwei-seiten.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }

const browser = await launchBrowser()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const errors = []; collectErrors(page, errors)
const button = name => page.getByRole('button', { name, exact: true })
const failed = page.locator('.pages-failed')
const order = () => page.locator('.page-manager-row').evaluateAll(rows => rows.map(row => /(\d+) × (\d+)/.exec(row.textContent)?.[0]))
const failNext = () => page.evaluate(() => { window.__failPageBuilds = 1 })
const settled = () => page.waitForFunction(() => document.querySelector('.page-manager-preview canvas')?.width > 0
  && !document.querySelector('.page-manager-message')?.textContent?.includes('aktualisiert'))

try {
  await page.goto(base)
  await pdfInput(page).setInputFiles(file)
  await pageReady(page)
  await togglePages(page)
  await settled()
  const before = await order()

  // The move fails to show: said, the manager stays locked, and undo (the bar's button) leads back.
  await failNext()
  await button('Seite 2 nach oben').click()
  await failed.waitFor()
  assert.match(await failed.textContent(), /^Die Seiten konnten nicht aktualisiert werden\. Erneut versuchen oder die letzte Änderung rückgängig machen\./, "the message is the fixed sentence, never the raw engine error")
  assert.match(await page.locator('.page-manager-message').textContent(), /konnten nicht aktualisiert werden/)
  await page.screenshot({ path: artifacts + '/failed-in-manager.png' })
  const undo = button('Rückgängig')
  assert.equal(await undo.isDisabled(), false, 'undo stays available')
  await undo.click()
  await failed.waitFor({ state: 'detached' })
  await settled()
  assert.deepEqual(await order(), before, 'undo shows the pages from before')

  // „Erneut versuchen“ builds the same state again.
  await failNext()
  await button('Seite 2 nach oben').click()
  await failed.waitFor()
  await failed.getByRole('button', { name: 'Erneut versuchen', exact: true }).click()
  await failed.waitFor({ state: 'detached' })
  await settled()
  assert.deepEqual(await order(), [...before].reverse(), 'the retry shows the moved pages')

  // In the document view, Strg+Z still works after a failed rebuild (the keys are not muted).
  await closePages(page)
  await pageReady(page)
  await failNext()
  await page.locator('.pages .page').first().click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+z')
  await failed.waitFor()
  // T35: the save line says honestly that nothing is saved until the pages are rebuilt; its „Erneut versuchen“ rebuilds them.
  const saveLine = page.locator('#draft-save-status')
  await saveLine.locator('[role="alert"]').filter({ hasText: 'Nicht gespeichert – die Seiten müssen erst neu aufgebaut werden.' }).waitFor()
  await page.screenshot({ path: artifacts + '/failed-in-document.png' })
  await saveLine.getByRole('button', { name: 'Erneut versuchen', exact: true }).click()
  await failed.waitFor({ state: 'detached' })
  await page.waitForFunction(() => !document.querySelector('#draft-save-status')?.hasAttribute('data-problem'))
  await pageReady(page)
  await page.locator('.pages .page').first().click({ position: { x: 5, y: 5 } })
  await page.keyboard.press('ControlOrMeta+y')
  await failed.waitFor({ state: 'detached' })
  await pageReady(page)
  assert.deepEqual(errors, [])
  console.log('page-rebuild-smoke: ok')
} finally {
  await browser.close()
}
})
