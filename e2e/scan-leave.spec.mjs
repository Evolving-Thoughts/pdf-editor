// Closing or reloading the tab with a scanned page in the open scan dialog asks, like unsaved changes do: the pages exist only
// there. Without a page, or after the scan was given up, nothing asks.
import { collectErrors } from './browser-helper.mjs'
import { expect } from '@playwright/test'
import { test } from './smoke-fixtures.mjs'

/** Whether closing the tab now makes the browser ask; the question is dismissed, the tab stays. */
async function asksOnClose(page) {
  let asked = false
  const onDialog = dialog => { asked = dialog.type() === 'beforeunload'; void dialog.dismiss() }
  page.once('dialog', onDialog)
  await page.close({ runBeforeUnload: true })
  await new Promise(resolve => setTimeout(resolve, 500))
  page.off('dialog', onDialog)
  return asked && !page.isClosed()
}

test('scan-leave', async ({ launchBrowser, baseURL }) => {
  const browser = await launchBrowser()
  const context = await browser.newContext({ vault: false, viewport: { width: 1280, height: 1000 } })
  const page = await context.newPage()
  const errors = []
  collectErrors(page, errors)
  await page.goto(baseURL ?? 'http://localhost:5199')
  const photo = Buffer.from((await page.evaluate(() => {
    const canvas = document.createElement('canvas'); canvas.width = 800; canvas.height = 700
    const g = canvas.getContext('2d')
    g.fillStyle = '#4a3b30'; g.fillRect(0, 0, 800, 700)
    g.fillStyle = '#f2f2ee'; g.fillRect(180, 60, 440, 580)
    return canvas.toDataURL('image/png')
  })).split(',')[1], 'base64')
  const scan = page.getByRole('dialog', { name: 'Scannen', exact: true })
  const addPage = async () => {
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), scan.getByRole('button', { name: 'Foto oder Bild wählen …', exact: true }).click()])
    await chooser.setFiles({ name: 'foto.png', mimeType: 'image/png', buffer: photo })
    await scan.getByRole('button', { name: 'Seite übernehmen', exact: true }).click({ timeout: 20_000 })
    await scan.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true }).waitFor({ timeout: 20_000 })
  }
  await page.getByRole('button', { name: 'Mit der Kamera scannen' }).click()
  await addPage()
  expect(await asksOnClose(page), 'a scanned page: closing asks').toBe(true)
  await expect(scan.getByRole('heading', { name: 'Gescannt: 1 Seite', exact: true })).toBeVisible()

  // The page removed: nothing would be lost. Taken again, then the scan given up: nothing either.
  await scan.locator('.scan-page-remove').click()
  await expect(scan.getByRole('heading', { name: /^Gescannt/ })).toHaveCount(0)
  await addPage()
  expect(await asksOnClose(page), 'a page again: closing asks again').toBe(true)
  await scan.getByRole('button', { name: 'Abbrechen', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Verwerfen', exact: true }).click()
  await scan.waitFor({ state: 'detached' })
  expect(errors).toEqual([])
  expect(await asksOnClose(page), 'given up: closing does not ask').toBe(false)
  expect(page.isClosed()).toBe(true)
})
