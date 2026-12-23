// qa: dev-server (test hooks, /src modules or page.route)
// A display error does not empty the app: a page says it, what was worked on stays and is saved, the browser still asks where it is
// not, „Erneut anzeigen“ brings the document back without the tool that failed, and a last step that fails can be taken back.
import { chooseTool, collectErrors, pageReady, pdfInput, savedDrafts } from './browser-helper.mjs'
import { openInline } from './source-inline-helper.mjs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { test } from './smoke-fixtures.mjs'

const NAME = 'Antrag.pdf'
async function open(browser, baseURL, options = {}) {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  for (let i = 0; i < 3; i++) doc.addPage([595, 842]).drawText('Vermietet wird die Wohnung im zweiten Obergeschoss links.', { x: 70, y: 700, size: 11, font })
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options })).newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://127.0.0.1:5199')
  await pdfInput(page).setInputFiles({ name: NAME, mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) })
  await pageReady(page)
  return { page, crash: page.getByRole('main', { name: /Anzeige ist (wieder )?stehen geblieben/ }), errors }
}
/** Text in a textbox, the field still open. */
async function type(page, text, y = 300) {
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 120, y } })
  await page.locator('.textbox textarea').first().waitFor()
  await page.keyboard.type(text)
}
/** From now on drawing throws while `when` holds; a new width makes the app draw. */
const breakWhile = async (page, when) => {
  await page.evaluate(source => { window.__throwIn = new Function('shown', `return ${source}`) }, when)
  await page.setViewportSize({ width: page.viewportSize().width === 600 ? 610 : 600, height: 900 })
}
const repair = page => page.evaluate(() => { delete window.__throwIn })
async function asksOnClose(page) {
  let asked = false
  const onDialog = dialog => { asked = dialog.type() === 'beforeunload'; void dialog.dismiss() }
  page.once('dialog', onDialog)
  await page.close({ runBeforeUnload: true })
  await new Promise(resolve => setTimeout(resolve, 500))
  page.off('dialog', onDialog)
  return asked && !page.isClosed()
}
const again = page => page.getByRole('button', { name: 'Erneut anzeigen', exact: true })

test('with the vault: what is being typed is saved although the app went down, and shown again', async ({ launchBrowser, baseURL, artifactDir }) => {
  const { page, crash } = await open(await launchBrowser(), baseURL)
  await type(page, 'Lena Muster')
  await breakWhile(page, 'true')
  await expect(crash).toContainText('Deine Änderungen sind gespeichert', { timeout: 15_000 })
  expect((await savedDrafts(page))[0].overlays.map(overlay => overlay.text)).toEqual(['Lena Muster'])
  await expect(crash.getByRole('heading')).toBeFocused()
  await page.screenshot({ path: join(artifactDir, 'saved-phone.png') })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.screenshot({ path: join(artifactDir, 'saved.png') })
  await repair(page)
  await again(page).click()
  await pageReady(page)
  await expect(page.locator('.textbox')).toContainText('Lena Muster')
  // Still connected: the next change is saved too.
  await type(page, 'Zweites Feld', 500)
  await expect.poll(async () => (await savedDrafts(page))[0].overlays.length, { timeout: 15_000 }).toBe(2)
})

test('without a vault: said honestly, the browser asks, and nothing is lost', async ({ launchBrowser, baseURL, artifactDir }) => {
  const { page, crash } = await open(await launchBrowser(), baseURL, { vault: false })
  await type(page, 'Lena Muster')
  await breakWhile(page, 'true')
  await expect(crash).toContainText('noch da, aber nicht gespeichert')
  await page.screenshot({ path: join(artifactDir, 'kept.png') })
  expect(await asksOnClose(page), 'closing asks').toBe(true)
  await repair(page)
  await again(page).click()
  await pageReady(page)
  await expect(page.locator('.textbox')).toContainText('Lena Muster')
  expect(await asksOnClose(page), 'closing still asks').toBe(true)
})

test('a tool that fails: the document comes back without it', async ({ launchBrowser, baseURL }) => {
  const { page, crash } = await open(await launchBrowser(), baseURL)
  await chooseTool(page, 'Text ändern')
  await page.locator('.source-selection-layer[data-analysis-state="ready"]').first().waitFor()
  await openInline(page)
  await page.keyboard.type('Neu ')
  await breakWhile(page, "shown.main === 'sourceText'")
  // The paragraph still open is no edit yet: it stays with the document and is saved.
  await expect(crash).toContainText('Deine Änderungen sind gespeichert', { timeout: 15_000 })
  const kept = Object.values((await savedDrafts(page))[0].sourceDrafts ?? {})
  expect(kept).toHaveLength(1)
  expect(kept[0]).toContain('Neu ')
  await again(page).click()
  await pageReady(page)
  await expect(crash).toHaveCount(0)
  await expect(page.locator('.source-selection-layer')).toHaveCount(0)
})

test('the last step fails again and again: it can be taken back, „Neu laden“ stays', async ({ launchBrowser, baseURL, artifactDir }) => {
  const { page, crash } = await open(await launchBrowser(), baseURL)
  await type(page, 'Lena Muster')
  const undo = page.getByRole('button', { name: 'Ohne den letzten Schritt anzeigen', exact: true })
  await breakWhile(page, 'shown.overlays > 0')
  await expect(crash).toBeVisible()
  await expect(undo).toHaveCount(0)
  await again(page).click()
  await expect(crash).toContainText('wieder stehen geblieben')
  await page.screenshot({ path: join(artifactDir, 'again.png') })
  // Two steps made the field: its text, then the field itself.
  await undo.click()
  await expect(crash).toBeVisible()
  await undo.click()
  await pageReady(page)
  await expect(page.locator('.textbox')).toHaveCount(0)

  await breakWhile(page, 'true')
  await expect(crash).toContainText('Deine Änderungen sind gespeichert', { timeout: 15_000 })
  await crash.getByRole('button', { name: 'Neu laden', exact: true }).click()
  await expect(page.locator('.start')).toBeVisible({ timeout: 15_000 })
})
