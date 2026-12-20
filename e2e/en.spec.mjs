// T30.2 English: a browser that speaks English gets the English interface; the switch DE | EN changes it and is kept.
// - Start page in English: <html lang="en">, title, heading, „Open PDF“, the switch shows EN.
// - With a document: the bar in English (tasks, „More“, „Export“), no German left in it; the file menu's drafts and the
//   dialog „Remove from Recent PDFs?“ in English.
// - The switch in the help changes to German at once (bar, <html lang>), and the choice outlives a reload.
// - Phone (390, touch): English start page and tabs without horizontal overflow.
// The other smokes run as a German browser (browser-helper launchBrowser).
// Usage: SMOKE_URL=http://localhost:5199 node scripts/en-smoke.mjs
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { collectErrors, pageReady, pdfInput, topBar } from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('en', async ({ launchBrowser, baseURL }) => {
const base = baseURL ?? 'http://localhost:5199'
const artifacts = process.env.SMOKE_ARTIFACT_DIR ?? 'qa-artifacts/en-smoke'
mkdirSync(artifacts, { recursive: true })

const doc = await PDFDocument.create()
const font = await doc.embedFont(StandardFonts.Helvetica)
doc.addPage([595, 842]).drawText('Lease agreement', { x: 72, y: 760, size: 18, font })
const pdf = { name: 'lease.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }

const browser = await launchBrowser()
const errors = []
try {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  collectErrors(page, errors)
  await page.goto(base)

  // Start page
  await page.getByRole('heading', { name: 'Your PDF never leaves this device.' }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'en')
  assert.equal(await page.title(), 'PDF Editor')
  await page.getByRole('button', { name: 'Open PDF', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Recent PDFs' }).waitFor()
  assert.equal(await page.getByRole('group', { name: 'Language' }).getByRole('button', { name: 'English' }).getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(await page.locator('.start').innerText(), /[äöüß]|Entw|PDF öffnen/)
  await page.screenshot({ path: `${artifacts}/start-desktop.png` })

  // The bar with a document
  await pdfInput(page).setInputFiles(pdf)
  await pageReady(page)
  const bar = topBar(page)
  for (const name of ['Fill in', 'Sign', 'Comment', 'Edit text', 'More', 'Export']) await bar.getByRole('button', { name, exact: true }).waitFor()
  await bar.getByRole('button', { name: 'Undo', exact: true }).waitFor()
  await bar.getByRole('button', { name: 'Fit to width', exact: true }).waitFor()
  assert.doesNotMatch(await page.locator('header.toolbar').innerText(), /[äöüß]|Exportieren|Mehr\b|Ausfüllen/)
  await bar.getByRole('button', { name: 'More', exact: true }).click()
  for (const name of ['Rectangle', 'Redact', 'Recognize text', 'Help']) await page.getByRole('menuitem', { name, exact: true }).waitFor()
  await page.keyboard.press('Escape')
  await page.screenshot({ path: `${artifacts}/editor-desktop.png` })

  // File menu, recent PDFs, and the dialog „Remove from Recent PDFs?“
  await bar.getByRole('button', { name: /lease\.pdf/ }).click()
  await page.getByRole('menuitem', { name: 'Recent PDFs …' }).click()
  await page.getByRole('menu', { name: 'Recent PDFs' }).waitFor()
  await page.getByRole('menuitem', { name: /^Remove “lease\.pdf( \(\d+\))?” from Recent PDFs$/ }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Remove from Recent PDFs?' })
  await dialog.waitFor()
  assert.match(await dialog.innerText(), /This cannot be undone\./)
  await dialog.getByRole('button', { name: 'Remove', exact: true }).waitFor()
  await page.screenshot({ path: `${artifacts}/dialog-desktop.png` })
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await dialog.waitFor({ state: 'detached' })

  // The switch in the help: German now, and after a reload
  await bar.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('menuitem', { name: 'Help', exact: true }).click()
  await page.locator('#help-panel').getByRole('button', { name: 'Deutsch' }).click()
  await bar.getByRole('button', { name: 'Exportieren', exact: true }).waitFor()
  assert.equal(await page.locator('html').getAttribute('lang'), 'de')
  assert.equal(await page.evaluate(() => localStorage.getItem('pdf-editor.locale')), 'de')
  await page.reload()
  await page.getByRole('heading', { name: 'Deine PDF verlässt dieses Gerät nicht.' }).waitFor()
  await page.getByRole('group', { name: 'Sprache' }).getByRole('button', { name: 'English' }).click()
  await page.getByRole('heading', { name: 'Your PDF never leaves this device.' }).waitFor()
  await context.close()

  // Phone
  const phone = await browser.newContext({ locale: 'en-GB', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const small = await phone.newPage()
  collectErrors(small, errors)
  await small.goto(base)
  await small.getByRole('heading', { name: 'Your PDF never leaves this device.' }).waitFor()
  const overflow = () => small.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  assert.equal(await overflow(), 0, 'start page wider than the phone')
  await small.screenshot({ path: `${artifacts}/start-phone.png`, fullPage: true })
  await pdfInput(small).setInputFiles(pdf)
  await pageReady(small)
  for (const name of ['Fill in', 'Sign', 'Edit text', 'More']) await topBar(small).getByRole('button', { name, exact: true }).waitFor()
  await topBar(small).getByRole('button', { name: 'Comment (Note)', exact: true }).waitFor()
  assert.equal(await overflow(), 0, 'editor wider than the phone')
  await small.screenshot({ path: `${artifacts}/editor-phone.png` })
  await phone.close()

  assert.deepEqual(errors, [])
  console.log('PASS en-smoke')
} catch (error) {
  console.error('FAIL en-smoke', error)
  throw error
} finally {
  await browser.close()
}
})
