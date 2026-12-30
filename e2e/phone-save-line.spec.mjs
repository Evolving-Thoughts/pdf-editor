// Phones without an open vault: a PDF only opened says „Unverändert“ and offers nothing. Once edited, nothing is saved, so the
// line under the file name says „Nicht gespeichert“ whole, and „Speichern“ (or the way to a locked vault) stands inside the 56 px head with a 44 px target that covers no other button.
import { chooseTool, collectErrors, pageReady, pdfInput, vaultReady } from './browser-helper.mjs'
import { PDFDocument } from 'pdf-lib'
import { join } from 'node:path'
import { expect } from '@playwright/test'
import { test } from './smoke-fixtures.mjs'

const WORDS = {
  de: { unsaved: 'Nicht gespeichert', unchanged: 'Unverändert', none: 'Jetzt speichern', locked: 'Tresor entsperren' },
  en: { unsaved: 'Not saved', unchanged: 'Unchanged', none: 'Save now', locked: 'Unlock the vault' },
}

/** What of the words is seen: their box, and whether anything cuts or covers them. */
const seen = (page, words) => page.evaluate(text => {
  const walker = document.createTreeWalker(document.querySelector('#draft-save-status'), NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode
    if (node.data.trim() !== text || node.parentElement.closest('.save-spoken')) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const { left, right, top, bottom } = range.getBoundingClientRect()
    if (right - left > 1) return { left, right, top, bottom }
  }
  return null
}, words)

for (const locale of ['de', 'en']) test(`phone save line without an open vault (${locale})`, async ({ launchBrowser, baseURL, artifactDir }) => {
  const words = WORDS[locale]
  const doc = await PDFDocument.create()
  doc.addPage([595, 842])
  const file = { name: 'Mietvertrag Wohnung Garten 2026.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await doc.save()) }
  const browser = await launchBrowser()
  const context = await browser.newContext({ vault: false, locale: locale === 'de' ? 'de-DE' : 'en-US', viewport: { width: 375, height: 760 }, hasTouch: true, isMobile: true })
  const page = await context.newPage(), errors = []
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://localhost:5199')

  for (const vault of ['none', 'locked']) {
    if (vault === 'locked') { await page.reload(); await vaultReady(page); await page.reload() }
    await pdfInput(page).setInputFiles(file)
    await pageReady(page)
    if (vault === 'none') {
      await expect.poll(() => seen(page, words.unchanged), 'only opened: nothing to save').not.toBeNull()
      await expect(page.locator('.draft-save-status').getByRole('button')).toHaveCount(0)
      await chooseTool(page, locale === 'de' ? 'Ausfüllen' : 'Fill in', 'tap')
      await page.locator('.page').first().tap({ position: { x: 100, y: 200 } })
      await page.keyboard.type('x')
    }
    for (const width of [360, 375, 412]) {
      await page.setViewportSize({ width, height: 760 })
      const at = `${vault} at ${width}`
      const button = page.locator('header').getByRole('button', { name: words[vault], exact: true })
      await expect(button, at).toBeVisible()
      await page.screenshot({ path: join(artifactDir, `${locale}-${vault}-${width}.png`), clip: { x: 0, y: 0, width, height: 120 } })
      const line = await seen(page, words.unsaved), box = await button.boundingBox()
      expect(line, `the words are seen, ${at}`).not.toBeNull()
      const others = await page.locator('header.toolbar').evaluate(head => [...head.querySelectorAll('button:not(.vault-open), summary')]
        .filter(el => el.checkVisibility() && el.getBoundingClientRect().width > 1).map(el => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right, name: el.getAttribute('aria-label') ?? el.textContent } }))
      expect(box.y, at).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height, `inside the head, ${at}`).toBeLessThanOrEqual(56)
      expect(Math.min(box.width, box.height), `44 px, ${at}`).toBeGreaterThanOrEqual(44)
      expect(line.right, `the words end before the button, ${at}`).toBeLessThanOrEqual(box.x)
      expect(line.bottom, at).toBeLessThanOrEqual(56)
      expect(others.filter(other => other.left < box.x + box.width - 0.5 && other.right > box.x + 0.5), `covers no other button, ${at}`).toEqual([])
      expect(others.length, 'file, undo, redo, search').toBeGreaterThanOrEqual(4)
    }
    await page.setViewportSize({ width: 375, height: 760 })
    await page.locator('header').getByRole('button', { name: words[vault], exact: true }).tap()
    await expect(page.locator('dialog.vault-dialog, .vault-dialog').first()).toBeVisible()
  }
  expect(errors).toEqual([])
})
