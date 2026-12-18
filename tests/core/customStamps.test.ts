import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test } from 'vitest'
import { CustomStamps } from '../../src/core/customStamps'
import { parseCustomStamps, type StampDesign } from '../../src/core/stamps'
import { readItem, writeItem } from '../../src/core/vault/items'
import { keyFromPassword, randomBytes } from '../../src/core/vault/sealing'
import { closeTestVaults, newSession, openTestVault } from './vault/testVault'

const kept: StampDesign = { id: 'a', text: 'Geprüft J. Mustermann', color: '#b3261e', dated: false }
const added: StampDesign = { id: 'b', text: 'Erledigt', color: '#1f6a3a', dated: true }

afterEach(closeTestVaults)

describe('Eigene Stempel im Tresor (T39.1, Review C/D)', () => {
  test('a list that cannot be read is not overwritten by storing a new one', async () => {
    const vault = await openTestVault()
    await writeItem(vault, 'stamps', JSON.stringify([kept]))
    const wrongKey = { ...vault, key: await keyFromPassword('anders', randomBytes(16), 1000) }
    const stamps = new CustomStamps()
    await stamps.refresh(wrongKey)
    expect(await stamps.store([added])).toBe('failed')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([kept])
  })

  test('a connection the browser closed is opened again for reading and storing (Gemini 6)', async () => {
    const vault = newSession()
    await vault.start()
    await vault.setUpWithPassword('ein langes Passwort')
    await writeItem(vault.require(), 'stamps', JSON.stringify([kept]))
    const stamps = new CustomStamps(fresh => vault.ready(fresh))
    vault.require().db.close()
    await stamps.refresh(vault.require())
    expect(stamps.phase).toBe('ready')
    expect(stamps.stamps).toEqual([kept])
    vault.require().db.close()
    expect(await stamps.store([added, kept])).toBe('kept')
    expect(JSON.parse((await readItem(await vault.ready(), 'stamps'))!)).toEqual([added, kept])
    vault.lock()
  })

  test('a stamp made before the list was read does not replace the stored list', async () => {
    const vault = await openTestVault()
    await writeItem(vault, 'stamps', JSON.stringify([kept]))
    const stamps = new CustomStamps()
    const reading = stamps.refresh(vault)
    const early = await stamps.store([added])
    await reading
    expect(early).toBe('failed')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([kept])
    expect(stamps.stamps).toEqual([kept])
    expect(await stamps.store([added, ...stamps.stamps])).toBe('kept')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([added, kept])
  })

  test('locking the vault hides its stamps', async () => {
    const vault = await openTestVault()
    await writeItem(vault, 'stamps', JSON.stringify([kept]))
    const stamps = new CustomStamps()
    await stamps.refresh(vault)
    expect(stamps.stamps).toEqual([kept])
    await stamps.refresh(null)
    expect(stamps.stamps).toEqual([])
  })

  test('without a vault, stamps last for the visit', async () => {
    const stamps = new CustomStamps()
    await stamps.refresh(null)
    expect(await stamps.store([added])).toBe('visit')
    await stamps.refresh(null)
    expect(stamps.stamps).toEqual([added])
  })

  test('a list another tab changed since it was read is merged, never written over (Review Codex r2 3)', async () => {
    const vault = await openTestVault()
    await writeItem(vault, 'stamps', JSON.stringify([kept]))
    const stamps = new CustomStamps()
    await stamps.refresh(vault)
    // Another tab (or the move of old stamps) adds one meanwhile.
    const moved: StampDesign = { id: 'c', text: 'Aus dem alten Speicher', color: '#b3261e', dated: false }
    await writeItem(vault, 'stamps', JSON.stringify([kept, moved]))
    expect(await stamps.store([added, kept])).toBe('kept')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([added, kept, moved])
    expect(stamps.stamps).toEqual([added, kept, moved])
    // Deleting is merged the same way: only the one removed here goes.
    await writeItem(vault, 'stamps', JSON.stringify([added, kept, moved, { ...moved, id: 'd' }]))
    expect(await stamps.store([added, moved])).toBe('kept')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([added, moved, { ...moved, id: 'd' }])
  })

  test('a merge that would hold more than fits writes nothing and says so; the list shown is the stored one (Review Codex r3 1)', async () => {
    const vault = await openTestVault()
    const many = Array.from({ length: 19 }, (_, index): StampDesign => ({ id: `s${index}`, text: `Stempel ${index}`, color: '#333333', dated: false }))
    await writeItem(vault, 'stamps', JSON.stringify(many))
    const stamps = new CustomStamps()
    await stamps.refresh(vault)
    const theirs: StampDesign = { id: 'x', text: 'Aus dem anderen Tab', color: '#333333', dated: false }
    await writeItem(vault, 'stamps', JSON.stringify([theirs, ...many]))
    expect(await stamps.store([added, ...many])).toBe('full')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toEqual([theirs, ...many])
    expect(stamps.stamps).toEqual([theirs, ...many])
    // A 21st by itself is refused the same way, never cut off.
    expect(await stamps.store([added, theirs, ...many])).toBe('full')
    expect(JSON.parse((await readItem(vault, 'stamps'))!)).toHaveLength(20)
  })

  test('reading never cuts a list short (Review Codex r3 1)', () => {
    const many = Array.from({ length: 22 }, (_, index): StampDesign => ({ id: `s${index}`, text: `Stempel ${index}`, color: '#333333', dated: false }))
    expect(parseCustomStamps(JSON.stringify(many))).toHaveLength(22)
  })
})
