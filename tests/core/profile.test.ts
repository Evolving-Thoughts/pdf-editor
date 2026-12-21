import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test } from 'vitest'
import { detailsFor, DetailsSession, kindFor, parseDetails, type Detail } from '../../src/core/profile'
import { readItem, writeItem } from '../../src/core/vault/items'
import { keyFromPassword, randomBytes } from '../../src/core/vault/sealing'
import { VaultClosedError } from '../../src/core/vault/vault'
import { closeTestVaults, fakePasskey, newSession, plaintextFound } from './vault/testVault'

const details: Detail[] = [
  { id: '1', kind: 'firstName', label: '', value: 'Erika' },
  { id: '2', kind: 'lastName', label: '', value: 'Mustermann' },
  { id: '3', kind: 'email', label: '', value: 'erika@example.org' },
  { id: '4', kind: 'iban', label: '', value: 'DE02120300000000202051' },
  { id: '5', kind: 'other', label: 'Steuer-ID', value: '12345678901' },
  { id: '6', kind: 'phone', label: '', value: '  ' },
]

const sessions: { lock(): void }[] = []
const vault = () => { const made = newSession(fakePasskey()); sessions.push(made); return made }
afterEach(async () => { sessions.splice(0).forEach(s => s.lock()); await closeTestVaults() })

describe('Eigene Angaben (T39.3)', () => {
  test('a field name or caption says which detail it asks for, in German and English', () => {
    expect(kindFor('Vorname')).toBe('firstName')
    expect(kindFor('Name, Vorname')).toBe('firstName')
    expect(kindFor('Family name')).toBe('lastName')
    expect(kindFor('E-Mail-Adresse')).toBe('email')
    expect(kindFor('Geburtsdatum (TT.MM.JJJJ)')).toBe('birthDate')
    expect(kindFor('PLZ, Ort')).toBe('postalCode')
    expect(kindFor('IBAN')).toBe('iban')
    expect(kindFor('Unterschrift')).toBeNull()
  })

  test('only fitting, filled details are offered; a field without caption gets every filled one', () => {
    expect(detailsFor('Vorname', details).map(d => d.value)).toEqual(['Erika'])
    expect(detailsFor('Name', details).map(d => d.value)).toEqual(['Erika', 'Mustermann'])
    expect(detailsFor('Ihre Steuer-ID', details).map(d => d.value)).toEqual(['12345678901'])
    expect(detailsFor('Telefon', details)).toEqual([])
    expect(detailsFor('Bemerkung', details)).toEqual([])
    expect(detailsFor(null, details)).toHaveLength(5)
  })

  test('a damaged entry reads as no details', () => {
    expect(parseDetails('kaputt')).toEqual([])
    expect(parseDetails(JSON.stringify([{ id: 1 }, details[0]]))).toEqual([details[0]])
  })

  test('without an open vault nothing is stored, and nothing lies in the browser', async () => {
    const session = vault()
    await session.start()
    const own = new DetailsSession(session)
    await own.refresh()
    expect(own.state).toEqual({ kind: 'locked' })
    await expect(own.save(details)).rejects.toBeInstanceOf(VaultClosedError)
    expect(own.state).toEqual({ kind: 'locked' })
    expect(await plaintextFound(['Mustermann', 'DE02120300000000202051'])).toEqual([])
  })

  test('saved details lie sealed in the vault, come back after unlocking and are gone after locking', async () => {
    const session = vault()
    await session.start()
    await session.setUpWithPassword('pw-lang-genug')
    const own = new DetailsSession(session)
    await own.refresh()
    await own.save(details)
    expect(await plaintextFound(['Mustermann', 'DE02120300000000202051', '12345678901'])).toEqual([])
    session.lock()
    await own.refresh()
    expect(own.state).toEqual({ kind: 'locked' })
    expect(await session.unlock('pw-lang-genug')).toBe(true)
    await own.refresh()
    expect(own.state).toEqual({ kind: 'ready', details: details.slice(0, 5) })
    await own.save([])
    await own.refresh()
    expect(own.state).toEqual({ kind: 'ready', details: [] })
  })

  test('a connection the browser closed is opened again for reading and saving (Gemini 6)', async () => {
    const session = vault()
    await session.start()
    await session.setUpWithPassword('pw-lang-genug')
    const own = new DetailsSession(session)
    await own.refresh()
    await own.save(details)
    session.require().db.close()
    await own.refresh()
    expect(own.state).toEqual({ kind: 'ready', details: details.slice(0, 5) })
    session.require().db.close()
    await own.save(details.slice(0, 1))
    expect(own.state).toEqual({ kind: 'ready', details: details.slice(0, 1) })
  })

  test('overlapping reads: whoever waits for one gets the details, not „checking“ (Review B)', async () => {
    const session = vault()
    await session.start()
    await session.setUpWithPassword('pw-lang-genug')
    const own = new DetailsSession(session)
    await own.refresh()
    await own.save(details)
    const first = own.refresh(), second = own.refresh()
    await first
    expect(own.state).toEqual({ kind: 'ready', details: details.slice(0, 5) })
    await second
    expect(own.state).toEqual({ kind: 'ready', details: details.slice(0, 5) })
  })

  test('saving only after the stored details were read: while reading or after a failed read nothing is overwritten (Review B)', async () => {
    const session = vault()
    await session.start()
    await session.setUpWithPassword('pw-lang-genug')
    const own = new DetailsSession(session)
    await expect(own.save([details[0]])).rejects.toThrow()
    const reading = own.refresh()
    await expect(own.save([details[0]])).rejects.toThrow()
    await reading
    await own.save(details)
    const other = { ...session.handle!, key: await keyFromPassword('anders', randomBytes(16), 1000) }
    await writeItem(other, 'profile', 'nicht lesbar mit diesem Schlüssel')
    await own.refresh()
    expect(own.state).toEqual({ kind: 'failed' })
    await expect(own.save([])).rejects.toThrow()
    expect(await readItem(other, 'profile')).toBe('nicht lesbar mit diesem Schlüssel')
  })

  test('locking while saving: the details are not shown again afterwards (Gemini review 10)', async () => {
    const session = vault()
    await session.start()
    await session.setUpWithPassword('pw-lang-genug')
    const own = new DetailsSession(session)
    await own.refresh()
    const saving = own.save(details)
    session.lock()
    await own.refresh()
    await saving.catch(() => undefined)
    expect(own.state).toEqual({ kind: 'locked' })
  })
})
