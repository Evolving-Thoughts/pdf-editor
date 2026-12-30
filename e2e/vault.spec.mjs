// Tresor (T39.1): old unencrypted data is named and moved in on setup, a passkey (virtual authenticator with PRF) sets up and
// unlocks, nothing readable lies in IndexedDB or localStorage afterwards, a reload locks, „Sperren“ and „Tresor zurücksetzen“
// work, the password way where the browser has no key from a passkey (wrong password opens nothing), and without a vault
// nothing is saved and the app still works.
import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import {
  chooseTool, collectErrors, draftEntry, openDrafts, pageReady, pdfInput, savedStatus, setUpVault, unlockVault, vaultButton, vaultDialog, VAULT_PASSWORD,
  withPasswordVault,
} from './browser-helper.mjs'
import { test } from './smoke-fixtures.mjs'

test('vault', async ({ launchBrowser, baseURL }) => {
// An IP address is no valid passkey domain (RP ID): the same server is reached as localhost.
const baseUrl = (baseURL ?? 'http://localhost:5199').replace('//127.0.0.1:', '//localhost:')
const browser = await launchBrowser()
const errors = []
const FILE = 'Steuerbescheid-Vertraulich.pdf'
const OLD_FILE = 'Alte-Rechnung-Klartext.pdf'
const SECRET = 'Kontonummer 4711 0815'
/** A draft entry by file name (not its delete button). */
const named = name => new RegExp(`^${name.replace('.', '\\.')}`)

/** Every value in IndexedDB and localStorage of the page, searched for the needles; returns those found. */
const plaintextIn = (page, needles) => page.evaluate(async needles => {
  const texts = []
  const collect = value => {
    if (value === null || value === undefined) return
    if (typeof value === 'string') texts.push(value)
    else if (value instanceof ArrayBuffer) texts.push(new TextDecoder('latin1').decode(value))
    else if (ArrayBuffer.isView(value)) texts.push(new TextDecoder('latin1').decode(value))
    else if (Array.isArray(value)) value.forEach(collect)
    else if (typeof value === 'object') Object.values(value).forEach(collect)
  }
  for (const { name } of await indexedDB.databases()) {
    const db = await new Promise((resolve, reject) => { const r = indexedDB.open(name); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error) })
    for (const store of db.objectStoreNames) {
      const t = db.transaction(store, 'readonly'), values = t.objectStore(store).getAll(), keys = t.objectStore(store).getAllKeys()
      await new Promise(resolve => { t.oncomplete = resolve })
      collect(values.result); collect(keys.result)
    }
    db.close()
  }
  for (let i = 0; i < localStorage.length; i++) { const key = localStorage.key(i); texts.push(key, localStorage.getItem(key)) }
  return needles.filter(needle => texts.some(text => text.includes(needle)))
}, needles)

/** Writes data as versions before T39.1 did: a draft, a signature and an own stamp, all plaintext. */
const writeOldData = (page, pdfText) => page.evaluate(async ({ name, pdfText }) => {
  const open = (db, version, upgrade) => new Promise(resolve => { const r = indexedDB.open(db, version); r.onupgradeneeded = () => upgrade(r.result); r.onsuccess = () => resolve(r.result) })
  const drafts = await open('pdf-editor-drafts', 4, db => {
    db.createObjectStore('drafts', { keyPath: 'id' }); db.createObjectStore('draft-bytes')
    db.createObjectStore('image-assets', { keyPath: 'key' }).createIndex('draftId', 'draftId')
  })
  const t = drafts.transaction(['drafts', 'draft-bytes'], 'readwrite')
  t.objectStore('drafts').put({ id: 'old-1', name, createdAt: 1, updatedAt: Date.now() - 60_000, sizeBytes: pdfText.length, overlays: [] })
  t.objectStore('draft-bytes').put(new TextEncoder().encode(pdfText).buffer, 'old-1')
  await new Promise(resolve => { t.oncomplete = resolve }); drafts.close()
  const signature = await open('pdf-editor-signature', 1, db => db.createObjectStore('signature'))
  const s = signature.transaction('signature', 'readwrite')
  s.objectStore('signature').put(JSON.stringify({ v: 1, ink: { kind: 'strokes', strokes: [[{ x: 0.111222, y: 0.5 }, { x: 0.9, y: 0.4 }]] }, color: '#1f3c8a', aspect: 3, lineWidth: 0.02 }), 'saved')
  await new Promise(resolve => { s.oncomplete = resolve }); signature.close()
  localStorage.setItem('pdf-editor-stamps', JSON.stringify([{ id: 'own', text: 'GEPRÜFT MUSTERFRAU', color: '#1f6a3a', dated: false }]))
}, { name: OLD_FILE, pdfText })

/** One edit: a text box on the page. */
async function stamp(page) {
  await chooseTool(page, 'Ausfüllen')
  await page.locator('.page').first().click({ position: { x: 200, y: 300 } })
  await page.keyboard.type('Bearbeitet')
  await page.keyboard.press('Escape')
}

async function virtualAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: {
    protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true,
    isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true,
  } })
  return { cdp, authenticatorId }
}

try {
  const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText(SECRET, { x: 50, y: 760, size: 12, font })
  const pdf = Buffer.from(await doc.save({ useObjectStreams: false }))
  const oldPdf = new TextDecoder('latin1').decode(pdf)

  // 1. Passkey: old data is named, setting up moves it in, and afterwards nothing readable lies in the browser.
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, passkeys: true })
  const page = await context.newPage()
  collectErrors(page, errors)
  const { cdp, authenticatorId } = await virtualAuthenticator(page)
  await page.goto(baseUrl)
  await writeOldData(page, oldPdf)
  await page.reload()
  const leftovers = page.locator('.vault-leftovers')
  await leftovers.getByText('Aus einer früheren Version liegen noch unverschlüsselt in diesem Browser: 1 PDF, eine Unterschrift, 1 eigener Stempel.').waitFor()
  await page.locator('.start[data-vault="none"]').waitFor()
  assert.deepEqual(await plaintextIn(page, [OLD_FILE, '0.111222', 'MUSTERFRAU']), [OLD_FILE, '0.111222', 'MUSTERFRAU'], 'nothing is deleted before the person decides')
  await leftovers.getByRole('button', { name: 'In den Tresor legen' }).click()
  const dialog = vaultDialog(page)
  await dialog.getByText('Geht der Passkey verloren, öffnet sich der Tresor nicht mehr', { exact: false }).waitFor()
  await dialog.getByRole('button', { name: 'Mit Passkey einrichten', exact: true }).click()
  await dialog.waitFor({ state: 'detached', timeout: 8000 }).catch(async () => { throw new Error(`setup did not finish: ${await dialog.innerText()}`) })
  await leftovers.waitFor({ state: 'detached' })
  await openDrafts(page)
  await draftEntry(page, named(OLD_FILE)).waitFor()
  const { credentials } = await cdp.send('WebAuthn.getCredentials', { authenticatorId })
  assert.equal(credentials.length, 1, 'one passkey was made')

  await pdfInput(page).setInputFiles({ name: FILE, mimeType: 'application/pdf', buffer: pdf })
  await pageReady(page)
  await page.locator('.draft-save-status').getByText(/Automatisch(es Speichern ist aktiv| gespeichert)/).waitFor()
  await page.waitForFunction(() => document.querySelector('.draft-save-status')?.textContent?.includes('Automatisch'))
  await page.waitForTimeout(800)
  const found = await plaintextIn(page, [FILE, OLD_FILE, SECRET, '%PDF-1', '0.111222', 'MUSTERFRAU'])
  assert.deepEqual(found, [], `no plaintext in the browser stores after saving: ${found}`)

  // 2. A reload locks; the passkey unlocks; „Sperren“ locks again.
  await page.reload()
  await page.getByText('Zuletzt bearbeitete PDFs liegen verschlüsselt im Tresor.').waitFor()
  await page.locator('.start .vault-state .vault-go', { hasText: 'Entsperren' }).click()
  await vaultDialog(page).getByRole('button', { name: 'Mit Passkey entsperren', exact: true }).click()
  await vaultDialog(page).waitFor({ state: 'detached' })
  await openDrafts(page)
  await draftEntry(page, named(FILE)).waitFor()
  await page.getByRole('button', { name: 'Tresor sperren', exact: true }).click()
  await page.getByText('Zuletzt bearbeitete PDFs liegen verschlüsselt im Tresor.').waitFor()
  assert.equal(await draftEntry(page, named(FILE)).count(), 0, 'locked: the list is not shown')

  // 3. The passkey is lost: unlocking fails, „Tresor zurücksetzen“ asks and deletes everything.
  await cdp.send('WebAuthn.clearCredentials', { authenticatorId })
  await page.locator('.start .vault-state .vault-go').click()
  await vaultDialog(page).getByRole('button', { name: 'Mit Passkey entsperren', exact: true }).click()
  await vaultDialog(page).locator('.vault-problem').waitFor()
  await vaultDialog(page).getByRole('button', { name: 'Tresor zurücksetzen …', exact: true }).click()
  const reset = page.getByRole('dialog', { name: 'Tresor zurücksetzen?', exact: true })
  await reset.getByText('Das kann nicht rückgängig gemacht werden.', { exact: false }).waitFor()
  await reset.getByRole('button', { name: 'Alles löschen', exact: true }).click()
  await page.locator('.start[data-vault="none"]').waitFor()
  if (await vaultDialog(page).count()) await vaultDialog(page).getByRole('button', { name: 'Ohne Tresor weiter' }).click()
  const counts = await page.evaluate(async () => {
    const db = await new Promise(resolve => { const r = indexedDB.open('pdf-editor-vault'); r.onsuccess = () => resolve(r.result) })
    const result = {}
    for (const store of db.objectStoreNames) {
      const t = db.transaction(store), c = t.objectStore(store).count()
      await new Promise(resolve => { t.oncomplete = resolve }); result[store] = c.result
    }
    db.close()
    return result
  })
  assert.deepEqual(Object.values(counts).filter(n => n > 0), [], `after the reset the vault database is empty: ${JSON.stringify(counts)}`)
  await context.close()

  // 4. No key from a passkey here: the password protects the vault; a wrong one opens nothing.
  const passwordContext = await browser.newContext({ viewport: { width: 1440, height: 900 }, vault: false })
  await withPasswordVault(passwordContext)
  const second = await passwordContext.newPage()
  collectErrors(second, errors)
  await second.goto(baseUrl)
  // Asked only when something is to be kept: the start page and a document just opened do not speak of a vault.
  await second.locator('.start[data-vault="none"]').waitFor()
  assert.doesNotMatch(await second.locator('.start').innerText(), /Tresor/, 'the start page')
  await pdfInput(second).setInputFiles({ name: FILE, mimeType: 'application/pdf', buffer: pdf })
  await pageReady(second)
  const line = second.locator('.draft-save-status')
  await line.getByText('Unverändert').waitFor()
  assert.equal(await line.getByRole('button').count(), 0, 'nothing to save yet')
  await stamp(second)
  await line.getByText('Nicht gespeichert – beim Schließen gehen die Änderungen verloren').waitFor()
  assert.equal(await vaultDialog(second).count(), 0, 'an edit asks nothing')
  await line.getByRole('button', { name: 'Jetzt speichern', exact: true }).click()
  await vaultDialog(second).getByText('Vergisst du das Passwort', { exact: false }).waitFor()
  await vaultDialog(second).getByLabel('Passwort für den Tresor').fill('kurz')
  await vaultDialog(second).getByLabel('Passwort wiederholen').fill('kurz')
  await vaultDialog(second).getByRole('button', { name: 'Mit Passwort einrichten', exact: true }).click()
  await vaultDialog(second).getByText('Das Passwort braucht mindestens 8 Zeichen.').waitFor()
  await vaultDialog(second).getByRole('button', { name: 'Ohne Tresor weiter', exact: true }).click()
  await setUpVault(second)
  await savedStatus(second).waitFor()
  await second.reload()
  await second.locator('.start .vault-state .vault-go').click()
  await vaultDialog(second).getByLabel('Passwort für den Tresor').fill('falsches-passwort')
  await vaultDialog(second).getByRole('button', { name: 'Entsperren', exact: true }).click()
  await vaultDialog(second).getByText('Das passt nicht: Mit diesem Passwort oder Passkey öffnet sich der Tresor nicht.').waitFor()
  await vaultDialog(second).getByRole('button', { name: 'Abbrechen', exact: true }).click()
  assert.equal(await second.locator('.start .recent').count(), 0, 'a wrong password shows nothing')
  await unlockVault(second, VAULT_PASSWORD)
  await openDrafts(second)
  await draftEntry(second, named(FILE)).waitFor()
  assert.deepEqual(await plaintextIn(second, [FILE, SECRET, VAULT_PASSWORD]), [], 'the password vault keeps nothing readable, not even the password')
  await passwordContext.close()

  // 5. Without a vault: the app works, the footer says nothing is saved, and nothing is written.
  const plain = await browser.newContext({ viewport: { width: 1440, height: 900 }, vault: false })
  const third = await plain.newPage()
  collectErrors(third, errors)
  await third.goto(baseUrl)
  await pdfInput(third).setInputFiles({ name: FILE, mimeType: 'application/pdf', buffer: pdf })
  await pageReady(third)
  await stamp(third)
  await third.locator('.draft-save-status').getByText('Nicht gespeichert – beim Schließen gehen die Änderungen verloren').waitFor()
  await third.waitForTimeout(800)
  assert.deepEqual(await plaintextIn(third, [FILE, SECRET, '%PDF-1']), [], 'declined: nothing is stored')
  await third.reload()
  await third.locator('.start[data-vault="none"]').waitFor()
  await plain.close()

  // 6. The passkey does not come through (Brave on a phone): the dialog hangs or is refused, and the password is always a way.
  for (const passkey of ['hangs', 'refused']) {
    const stuck = await browser.newContext({ viewport: { width: 1440, height: 900 }, passkeys: true })
    await stuck.addInitScript(passkey => {
      PublicKeyCredential.getClientCapabilities = async () => ({ 'extension:prf': true })
      navigator.credentials.create = ({ signal }) => new Promise((_, reject) => {
        if (passkey === 'refused') reject(new DOMException('no', 'NotAllowedError'))
        signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))
      })
    }, passkey)
    const fourth = await stuck.newPage()
    collectErrors(fourth, errors)
    await fourth.goto(baseUrl)
    await pdfInput(fourth).setInputFiles({ name: FILE, mimeType: 'application/pdf', buffer: pdf })
    await pageReady(fourth)
    await stamp(fourth)
    await vaultButton(fourth).click()
    const ask = vaultDialog(fourth)
    assert.equal(await ask.getByText('Safari', { exact: false }).count(), 0, 'Safari is named only in Safari')
    await ask.getByRole('button', { name: 'Mit Passkey einrichten', exact: true }).click()
    if (passkey === 'hangs') await ask.getByText('Dein Gerät fragt nicht nach dem Passkey?', { exact: false }).waitFor()
    await ask.getByRole('button', { name: 'Stattdessen ein Passwort nehmen', exact: true }).click()
    assert.equal(await ask.getByRole('alert').count(), 0, 'the failure is settled by the choice')
    await ask.getByLabel('Passwort für den Tresor').fill(VAULT_PASSWORD)
    await ask.getByLabel('Passwort wiederholen').fill(VAULT_PASSWORD)
    await ask.getByRole('button', { name: 'Mit Passwort einrichten', exact: true }).click()
    await savedStatus(fourth).waitFor()
    await stuck.close()
  }

  assert.deepEqual(errors, [])
  console.log('vault smoke: ok')
} finally {
  await browser.close()
}
})
