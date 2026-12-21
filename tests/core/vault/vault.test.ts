import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { DraftSaver } from '../../../src/core/persistence/draftSaver'
import { deleteDraft, listDrafts, loadDraft, saveDraft } from '../../../src/core/persistence/drafts'
import { vaultSignatureStorage } from '../../../src/core/persistence/signatureStore'
import { SignatureMemory } from '../../../src/core/signatureMemory'
import { readItem, writeItem } from '../../../src/core/vault/items'
import { createVault, openVaultDb, readConfig, SetupAbandonedError, VAULT_DB, VaultChangedError, type VaultHandle } from '../../../src/core/vault/vaultDb'
import { keyFromPassword, randomBytes } from '../../../src/core/vault/sealing'
import { keepStorage, VaultClosedError, VaultSession } from '../../../src/core/vault/vault'
import type { Signature } from '../../../src/core/signature'
import type { Textbox } from '../../../src/core/model'
import { closeTestVaults, deleteDatabase, fakePasskey, newSession, plaintextFound } from './testVault'

const NAME = 'Steuerbescheid-Mustermann.pdf'
const TYPED = 'Erika Mustermann, Heidestraße 17'
const PDF = new TextEncoder().encode('%PDF-1.7 Kontonummer DE02120300000000202051 %%EOF')
const PICTURE = 'data:image/png;base64,iVBORw0KGgoUNTERSCHRIFTBILD'
const signature: Signature = { ink: { kind: 'strokes', strokes: [[{ x: 0.123456, y: 0.654321 }, { x: 1, y: 1 }]] }, color: '#1f3c8a', aspect: 3, lineWidth: 0.02 }
const box: Textbox = { id: 't', pageId: 'p', x: 1, y: 1, text: TYPED, font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }

const sessions: { lock(): void }[] = []
const session = (passkey = fakePasskey()) => { const made = newSession(passkey); sessions.push(made); return made }
afterEach(async () => { sessions.splice(0).forEach(s => s.lock()); await closeTestVaults() })

async function saveEverything(vault: ReturnType<typeof session>) {
  const handle = vault.require()
  await saveDraft(handle, {
    id: 'd1', name: NAME, createdAt: 1, pdfBytes: PDF.slice().buffer, overlays: [box,
      { id: 'img', pageId: 'p', x: 0, y: 0, width: 10, height: 10, dataUrl: PICTURE, rotation: 0 } as never],
  })
  const memory = new SignatureMemory(vaultSignatureStorage(vault))
  await memory.save(signature)
  expect(memory.state.kind).toBe('present')
}

describe('Tresor (T39.1)', () => {
  test('without a vault nothing can be saved, and the state says why', async () => {
    const vault = session()
    await vault.start()
    expect(vault.state).toEqual({ kind: 'none' })
    expect(() => vault.require()).toThrow(VaultClosedError)
    const memory = new SignatureMemory(vaultSignatureStorage(vault))
    await memory.load()
    expect(memory.state).toEqual({ kind: 'locked' })
    await memory.save(signature)
    expect(memory.state).toMatchObject({ kind: 'failed', action: 'save' })
    expect(await plaintextFound(['0.123456'])).toEqual([])
  })

  test('after saving, no plaintext lies in any browser store: name, typed text, PDF bytes, picture, signature', async () => {
    const vault = session()
    await vault.start()
    expect(await vault.setUpWithPassword('ein langes Passwort')).toBe(true)
    await saveEverything(vault)
    const needles = [NAME, 'Mustermann', 'Heidestraße', 'DE02120300000000202051', PDF.slice(0, 12), 'UNTERSCHRIFTBILD', '0.123456', '#1f3c8a']
    expect(await plaintextFound(needles)).toEqual([])
    // …and it all comes back with the key.
    const handle = vault.require()
    expect((await listDrafts(handle)).map(draft => draft.name)).toEqual([NAME])
    const draft = (await loadDraft(handle, 'd1'))!
    expect(new Uint8Array(draft.pdfBytes)).toEqual(PDF)
    expect(draft.overlays).toMatchObject([{ text: TYPED }, { dataUrl: PICTURE }])
  })

  test('passkey: set up, lock, unlock with the same passkey opens the same data', async () => {
    const passkey = fakePasskey()
    const vault = session(passkey)
    await vault.start()
    expect(await vault.setUpWithPasskey()).toBe(true)
    expect(vault.state).toMatchObject({ kind: 'open', method: 'passkey' })
    await writeItem(vault.require(), 'profile', TYPED)
    vault.lock()
    expect(vault.state).toEqual({ kind: 'locked', method: 'passkey' })
    expect(() => vault.require()).toThrow(VaultClosedError)
    const later = session(passkey)
    await later.start()
    expect(later.state).toEqual({ kind: 'locked', method: 'passkey' })
    expect(await later.unlock()).toBe(true)
    expect(await readItem(later.require(), 'profile')).toBe(TYPED)
  })

  test('a wrong password or another passkey opens nothing', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('richtig')
    await writeItem(vault.require(), 'profile', TYPED)
    vault.lock()
    expect(await vault.unlock('falsch')).toBe(false)
    expect(vault.state).toEqual({ kind: 'failed', reason: 'wrongKey', method: 'password' })
    expect(vault.handle).toBeNull()
    expect(await vault.unlock('richtig')).toBe(true)

    const owner = fakePasskey(), stranger = fakePasskey()
    const withPasskey = session(owner)
    await withPasskey.start()
    await withPasskey.reset(withPasskey.vaultId)
    await withPasskey.setUpWithPasskey()
    await stranger.create(new Uint8Array(32))
    const other = session(stranger)
    await other.start()
    expect(await other.unlock()).toBe(false)
    expect(other.state).toMatchObject({ kind: 'failed', reason: 'wrongKey' })
  })

  test('a closed passkey dialog fails with its reason, and acknowledging goes back', async () => {
    const passkey = fakePasskey()
    const vault = session(passkey)
    await vault.start()
    passkey.cancelNext = true
    expect(await vault.setUpWithPasskey()).toBe(false)
    expect(vault.state).toEqual({ kind: 'failed', reason: 'cancelled', method: null })
    passkey.prf = false
    expect(await vault.setUpWithPasskey()).toBe(false)
    expect(vault.state).toEqual({ kind: 'failed', reason: 'noPrf', method: null })
    vault.acknowledge()
    await expect.poll(() => vault.state.kind).toBe('none')
    expect(await vault.setUpWithPassword('Rückfall')).toBe(true)
  })

  test('locking while the passkey is asked opens nothing afterwards', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('pw')
    vault.lock()
    const unlocking = vault.unlock('pw')
    expect(vault.state.kind).toBe('unlocking')
    vault.lock()
    expect(await unlocking).toBe(false)
    expect(vault.state).toEqual({ kind: 'locked', method: 'password' })
  })

  test('the key is lost: „Tresor zurücksetzen“ deletes every encrypted entry, then there is no vault', async () => {
    const passkey = fakePasskey()
    const vault = session(passkey)
    await vault.start()
    await vault.setUpWithPasskey()
    await saveEverything(vault)
    vault.lock()
    passkey.lose()
    expect(await vault.unlock()).toBe(false)
    expect(await vault.reset(vault.vaultId)).toBe(true)
    expect(vault.state).toEqual({ kind: 'none' })
    const again = session()
    await again.start()
    expect(again.state).toEqual({ kind: 'none' })
    await again.setUpWithPassword('neu')
    expect(await listDrafts(again.require())).toEqual([])
    expect(await readItem(again.require(), 'signature')).toBeNull()
  })

  test('the signature lives sealed apart from the drafts: deleting drafts keeps it, another instance reads it', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('pw')
    await saveEverything(vault)
    await deleteDraft(vault.require(), 'd1')
    const other = new SignatureMemory(vaultSignatureStorage(vault))
    await other.load()
    expect(other.state).toEqual({ kind: 'present', signature })
    await other.remove()
    const third = new SignatureMemory(vaultSignatureStorage(vault))
    await third.load()
    expect(third.state).toEqual({ kind: 'none' })
  })

  test('a key from before a reset (another tab) writes nothing into the new vault', async () => {
    const first = session()
    await first.start()
    await first.setUpWithPassword('alt')
    const stale = first.require()
    const second = session()
    await second.start()
    await second.reset(second.vaultId)
    await second.setUpWithPassword('neu')
    await expect(writeItem(stale, 'profile', TYPED)).rejects.toBeInstanceOf(VaultChangedError)
    await expect(saveDraft(stale, { id: 'x', name: NAME, createdAt: 1, pdfBytes: PDF.slice().buffer, overlays: [] })).rejects.toBeInstanceOf(VaultChangedError)
    expect(await listDrafts(second.require())).toEqual([])
    await deleteDraft(second.require(), 'x')
    await saveDraft(second.require(), { id: 'y', name: NAME, createdAt: 1, pdfBytes: PDF.slice().buffer, overlays: [] })
    await expect(deleteDraft(stale, 'y')).rejects.toBeInstanceOf(VaultChangedError)
    expect((await listDrafts(second.require())).map(draft => draft.id)).toEqual(['y'])
  })
  test('two tabs that both saw no vault: the second setup does not destroy the first vault (Review Codex 1)', async () => {
    const first = session(), second = session()
    await first.start()
    await second.start()
    expect(await first.setUpWithPassword('erste')).toBe(true)
    await writeItem(first.require(), 'profile', TYPED)
    expect(await second.setUpWithPassword('zweite')).toBe(false)
    expect(second.state).toEqual({ kind: 'locked', method: 'password' })
    expect(await readItem(first.require(), 'profile')).toBe(TYPED)
    expect(await second.unlock('erste')).toBe(true)
    expect(await readItem(second.require(), 'profile')).toBe(TYPED)
  })

  test('locking while a new vault is being set up leaves no vault behind (Review Codex 6)', async () => {
    const vault = session()
    await vault.start()
    const setup = vault.setUpWithPassword('pw')
    expect(vault.state).toMatchObject({ kind: 'unlocking', setup: true })
    vault.lock()
    expect(await setup).toBe(false)
    expect(vault.state).toEqual({ kind: 'none' })
    const later = session()
    await later.start()
    expect(later.state).toEqual({ kind: 'none' })
  })

  test('a reset asked about vault A does not delete vault B set up meanwhile in another tab (Review Codex 5)', async () => {
    const first = session()
    await first.start()
    await first.setUpWithPassword('alt')
    first.lock()
    const asked = first.vaultId
    expect(asked).not.toBeNull()
    const second = session()
    await second.start()
    expect(await second.reset(second.vaultId)).toBe(true)
    await second.setUpWithPassword('neu')
    await writeItem(second.require(), 'profile', TYPED)
    expect(await first.reset(asked)).toBe(false)
    expect(await readItem(second.require(), 'profile')).toBe(TYPED)
    expect(first.state).toEqual({ kind: 'locked', method: 'password' })
    expect(await first.reset(first.vaultId)).toBe(true)
    expect(first.state).toEqual({ kind: 'none' })
  })

  test('unlocking a vault another tab reset (the message missed) shows what is stored now, not „wrong password“ (Gemini review 5)', async () => {
    const first = session()
    await first.start()
    await first.setUpWithPassword('alt')
    first.lock()
    const second = session()
    await second.start()
    expect(await second.reset(second.vaultId)).toBe(true)
    expect(await first.unlock('alt')).toBe(false)
    expect(first.state).toEqual({ kind: 'none' })
    // Replaced by a vault with another way to open it: this tab now asks for that one.
    await first.setUpWithPasskey()
    first.lock()
    const third = session()
    await third.start()
    expect(await third.reset(third.vaultId)).toBe(true)
    await third.setUpWithPassword('neu')
    expect(await first.unlock()).toBe(false)
    expect(first.state).toEqual({ kind: 'locked', method: 'password' })
    expect(await first.unlock('neu')).toBe(true)
    expect(first.state).toMatchObject({ kind: 'open', method: 'password' })
  })

  test('a setup given up while its write is being queued writes nothing (Review Codex r2 8)', async () => {
    const db = await openVaultDb()
    let asked = 0
    // Still wanted when the write starts, given up before it is enqueued.
    const wanted = () => ++asked === 1
    const salt = randomBytes(16)
    await expect(createVault(db, await keyFromPassword('pw', salt, 1000), { method: 'password', rounds: 1000, salt }, wanted)).rejects.toBeInstanceOf(SetupAbandonedError)
    expect(await readConfig(db)).toBeNull()
    db.close()
  })
})

test('a reset that fails after a wrong password keeps the way to unlock: the vault is still there (Gemini review 15)', async () => {
  let storage = true
  const vault = new VaultSession({ open: () => storage ? openVaultDb() : Promise.reject(new DOMException('gone', 'UnknownError')), passkey: fakePasskey(), rounds: 1000 })
  sessions.push(vault)
  await vault.start()
  await vault.setUpWithPassword('richtig-lang-genug')
  vault.lock()
  expect(await vault.unlock('falsch-falsch')).toBe(false)
  expect(vault.state).toMatchObject({ kind: 'failed', reason: 'wrongKey', method: 'password' })
  // The storage gives out during the reset.
  ;(vault as unknown as { db: IDBDatabase }).db.close()
  storage = false
  expect(await vault.reset(vault.vaultId)).toBe(false)
  expect(vault.state).toMatchObject({ kind: 'failed', reason: 'storage', method: 'password' })
})

describe('a connection the browser closes (Claude 4, Codex 13, Gemini 6)', () => {
  const record = (id: string) => ({ id, name: NAME, createdAt: 1, pdfBytes: PDF.slice().buffer, overlays: [] })

  test('is opened again, and the same key goes on; drafts and the signature are saved again', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('ein langes Passwort')
    const before = vault.require()
    before.db.close()
    await expect(saveDraft(before, record('x'))).rejects.toMatchObject({ name: 'InvalidStateError' })
    const handle = await vault.ready()
    expect(handle).toMatchObject({ id: before.id, key: before.key })
    expect(handle.db).not.toBe(before.db)
    await saveDraft(handle, record('x'))
    vault.require().db.close()
    const memory = new SignatureMemory(vaultSignatureStorage(vault))
    await memory.save(signature)
    expect(memory.state.kind).toBe('present')
    expect((await listDrafts(await vault.ready())).map(draft => draft.id)).toEqual(['x'])
  })

  test('a save whose connection was lost in the middle tries once more with a new one', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('ein langes Passwort')
    const lost = { transaction: () => { throw new DOMException('Connection to Indexed Database server lost', 'UnknownError') } } as unknown as IDBDatabase
    const asked: boolean[] = []
    const open = async (fresh?: boolean): Promise<VaultHandle> => {
      asked.push(!!fresh)
      const handle = await vault.ready(fresh)
      return fresh ? handle : { ...handle, db: lost }
    }
    const draft = { id: 'd', name: NAME, createdAt: 1, bytes: PDF.slice().buffer }
    const saver = new DraftSaver(open, () => ({ overlays: [box] }), () => draft, () => 1)
    expect((await saver.save())!.id).toBe('d')
    expect(asked).toEqual([false, true])
    expect((await loadDraft(vault.require(), 'd'))!.overlays).toMatchObject([{ text: TYPED }])
  })

  test('the vault is gone meanwhile (the browser deleted it): this tab shows that, says it once and writes nothing', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('ein langes Passwort')
    const lost = vi.fn()
    vault.onLost(lost)
    vault.require().db.close()
    await deleteDatabase(VAULT_DB)
    await expect(vault.ready()).rejects.toBeInstanceOf(VaultChangedError)
    expect(vault.state).toEqual({ kind: 'none' })
    expect(lost).toHaveBeenCalledOnce()
    await expect(vault.ready()).rejects.toBeInstanceOf(VaultClosedError)
  })
})

describe('a connection closed without a word (onversionchange, a phone) is not handed out again (Gemini 6)', () => {
  test('a reset after the connection was closed works', async () => {
    const vault = session()
    await vault.start()
    await vault.setUpWithPassword('ein langes Passwort')
    vault.lock()
    ;(vault as unknown as { db: IDBDatabase }).db.close()
    expect(await vault.reset(vault.vaultId)).toBe(true)
    expect(vault.state).toEqual({ kind: 'none' })
  })

  test('a passkey setup whose dialog took so long that the connection closed meanwhile still sets up the vault', async () => {
    const passkey = fakePasskey()
    const vault = session({ ...passkey, create: async (salt: Uint8Array<ArrayBuffer>) => {
      ;(vault as unknown as { db: IDBDatabase | null }).db?.close()
      return passkey.create(salt)
    } })
    await vault.start()
    expect(await vault.setUpWithPasskey()).toBe(true)
    expect(vault.state.kind).toBe('open')
  })
})

test('the vault as it is open now: a lock, a reset in another tab or a new unlock ends it; a connection opened again does not (Codex 3)', async () => {
  const vault = session()
  await vault.start()
  expect(vault.openedAs()()).toBe(false)
  await vault.setUpWithPassword('ein langes Passwort')
  const still = vault.openedAs()
  vault.require().db.close()
  await vault.ready()
  expect(still()).toBe(true)
  vault.lock()
  expect(still()).toBe(false)
  await vault.unlock('ein langes Passwort')
  expect(still()).toBe(false)
  const again = vault.openedAs()
  await vault.start()
  expect(again()).toBe(false)
})

test('after a setup and an unlock the browser is asked to keep the data; a failed unlock asks nothing (Claude 6)', async () => {
  const kept = vi.fn(async () => undefined)
  const vault = new VaultSession({ open: () => openVaultDb(), passkey: fakePasskey(), rounds: 1000, keepStorage: kept })
  sessions.push(vault)
  await vault.start()
  await vault.setUpWithPassword('ein langes Passwort')
  expect(kept).toHaveBeenCalledTimes(1)
  vault.lock()
  await vault.unlock('falsch')
  expect(kept).toHaveBeenCalledTimes(1)
  await vault.unlock('ein langes Passwort')
  expect(kept).toHaveBeenCalledTimes(2)
})

test('keeping the data asks only when it is not kept yet, and a refusal or a missing API is no failure', async () => {
  const persist = vi.fn(async () => false)
  await keepStorage({ persisted: async () => false, persist } as unknown as StorageManager)
  expect(persist).toHaveBeenCalledOnce()
  await keepStorage({ persisted: async () => true, persist } as unknown as StorageManager)
  expect(persist).toHaveBeenCalledOnce()
  await keepStorage({ persisted: async () => { throw new Error('nein') }, persist } as unknown as StorageManager)
  await keepStorage(undefined)
  await keepStorage({} as StorageManager)
})

test('locking while the passkey dialog asks stops that dialog (Gemini 15)', async () => {
  const passkey = { ...fakePasskey(), cancel: vi.fn() }
  const vault = new VaultSession({ open: () => openVaultDb(), passkey, rounds: 1000 })
  sessions.push(vault)
  await vault.start()
  const setting = vault.setUpWithPasskey()
  expect(vault.state.kind).toBe('unlocking')
  vault.lock()
  expect(passkey.cancel).toHaveBeenCalledOnce()
  await setting
  vault.lock()
  expect(passkey.cancel).toHaveBeenCalledOnce()
})

describe('the passkey dialog after a lock, a reset or another tab (Gemini 10)', () => {
  async function passkeyVault() {
    const fake = fakePasskey()
    const passkey = { ...fake, cancel: vi.fn(), secret: vi.fn(fake.secret), asking: null as null | (() => void) }
    const vault = new VaultSession({ open: () => openVaultDb(), passkey, rounds: 1000 })
    sessions.push(vault)
    await vault.start()
    await vault.setUpWithPasskey()
    vault.lock()
    passkey.secret.mockClear()
    return { vault, passkey }
  }

  test('locked while the vault is read before asking: no dialog comes up', async () => {
    const { vault, passkey } = await passkeyVault()
    const unlocking = vault.unlock()
    vault.lock()
    expect(await unlocking).toBe(false)
    expect(passkey.secret).not.toHaveBeenCalled()
  })

  test('a reset or a change in another tab stops the dialog that asks', async () => {
    const { vault, passkey } = await passkeyVault()
    passkey.secret.mockImplementation(() => new Promise(() => undefined))
    void vault.unlock()
    await vi.waitFor(() => expect(passkey.secret).toHaveBeenCalled())
    await vault.reset(vault.vaultId)
    expect(passkey.cancel).toHaveBeenCalledOnce()
  })
})
