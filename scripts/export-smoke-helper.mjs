import { DOWNLOAD, EXPORT_DONE, exportDialog, exportDone } from './browser-helper.mjs'
// The approved T12 dialog adds one explicit confirmation to normal exports.
export async function confirmDefaultExport(page) {
  const dialog = exportDialog(page)
  await confirmExportRisks(page)
  await dialog.getByRole('button', { name: DOWNLOAD }).click()
  await finishExport(page)
}
/** After the download the dialog says where the file went (T22.6); „Schließen“ returns to the document. */
export async function finishExport(page) {
  const done = exportDone(page)
  await done.waitFor()
  await done.getByRole('button', { name: 'Schließen', exact: true }).click()
  await done.waitFor({ state: 'detached' })
}
export { EXPORT_DONE }
// The check (T17) asks for a decision on real risks, such as lost tags after a page rebuild.
export async function confirmExportRisks(page) {
  await page.locator('.export-check .export-detail').first().waitFor()
  for (const box of await page.locator('.export-check .export-confirm input').all()) await box.check()
}
export async function openProtectedExport(page) {
  await page.getByRole('button', { name: 'Exportieren', exact: true }).click()
  await page.getByRole('checkbox', { name: /Mit Passwort schützen/ }).check()
}
