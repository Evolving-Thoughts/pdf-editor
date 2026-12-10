import 'fake-indexeddb/auto'
import { expect, test } from 'vitest'
import { SignatureMemory, type SignatureStorage } from '../../src/core/signatureMemory'
import { indexedDbSignatureStorage } from '../../src/core/persistence/signatureStore'
import { serializeSignature, type Signature } from '../../src/core/signature'
import { say } from '../../src/i18n'

const signature: Signature = { ink: { kind: 'strokes', strokes: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] }, color: '#1f3c8a', aspect: 3, lineWidth: 0.02 }
const other: Signature = { ...signature, color: '#111111' }

function memoryStorage(initial: string | null = null) {
  let value = initial
  const storage = {
    fail: null as null | 'read' | 'write' | 'remove',
    read: async () => { if (storage.fail === 'read') throw new Error('denied'); return value },
    write: async (text: string) => { if (storage.fail === 'write') throw new Error('QuotaExceededError'); value = text },
    remove: async () => { if (storage.fail === 'remove') throw new Error('denied'); value = null },
    get value() { return value },
  }
  return storage satisfies SignatureStorage
}

test('it starts loading, then knows whether a signature is saved', async () => {
  const empty = new SignatureMemory(memoryStorage())
  expect(empty.state).toEqual({ kind: 'loading' })
  await empty.load()
  expect(empty.state).toEqual({ kind: 'none' })
  const saved = new SignatureMemory(memoryStorage(serializeSignature(signature)))
  await saved.load()
  expect(saved.state).toEqual({ kind: 'present', signature })
})

test('damaged stored data counts as no signature', async () => {
  const memory = new SignatureMemory(memoryStorage('{"v":1,"color":"#ff0000"}'))
  await memory.load()
  expect(memory.state).toEqual({ kind: 'none' })
})

test('a refused read is a load error, said once, and nothing to set', async () => {
  const storage = memoryStorage(serializeSignature(signature))
  storage.fail = 'read'
  const memory = new SignatureMemory(storage)
  await memory.load()
  expect(memory.state).toMatchObject({ kind: 'failed', action: 'load', signature: null })
  expect(memory.saved).toBeNull()
  memory.acknowledge()
  expect(memory.state).toEqual({ kind: 'none' })
})

test('saving and deleting change what is saved, and listeners hear it', async () => {
  const storage = memoryStorage()
  const memory = new SignatureMemory(storage)
  let heard = 0
  memory.subscribe(() => { heard += 1 })
  await memory.load()
  await memory.save(signature)
  expect(memory.state).toEqual({ kind: 'present', signature })
  expect(storage.value).toBe(serializeSignature(signature))
  await memory.remove()
  expect(memory.state).toEqual({ kind: 'none' })
  expect(storage.value).toBeNull()
  expect(heard).toBe(3)
})

test('a refused save keeps the signature saved before and says so until acknowledged', async () => {
  const storage = memoryStorage(serializeSignature(other))
  const memory = new SignatureMemory(storage)
  await memory.load()
  storage.fail = 'write'
  await memory.save(signature)
  expect(memory.state).toMatchObject({ kind: 'failed', action: 'save', signature: other })
  expect(memory.saved).toEqual(other)
  expect(memory.state.kind === 'failed' && say(memory.state.message)).toMatch(/nicht gespeichert/)
  memory.acknowledge()
  expect(memory.state).toEqual({ kind: 'present', signature: other })
})

test('a refused delete keeps the signature and says so', async () => {
  const storage = memoryStorage(serializeSignature(signature))
  const memory = new SignatureMemory(storage)
  await memory.load()
  storage.fail = 'remove'
  await memory.remove()
  expect(memory.state).toMatchObject({ kind: 'failed', action: 'delete', signature })
})

test('a signature too large to store is refused without touching the stored one', async () => {
  const storage = memoryStorage(serializeSignature(other))
  const memory = new SignatureMemory(storage)
  await memory.load()
  const huge = { ...signature, ink: { kind: 'outline' as const, commands: Array.from({ length: 20_000 }, () => ({ op: 'L' as const, points: [{ x: 0.12345, y: 0.54321 }] })) } }
  await memory.save(huge)
  expect(memory.state).toMatchObject({ kind: 'failed', action: 'save', signature: other })
  expect(storage.value).toBe(serializeSignature(other))
})

test('writes run one after another: the last request wins, even if a delete follows a save at once', async () => {
  const storage = memoryStorage()
  const memory = new SignatureMemory(storage)
  await memory.load()
  const first = memory.save(signature)
  const second = memory.remove()
  const third = memory.save(other)
  await Promise.all([first, second, third])
  expect(memory.state).toEqual({ kind: 'present', signature: other })
  expect(storage.value).toBe(serializeSignature(other))
})

test('a load answer that arrives after a write started does not overwrite it', async () => {
  let release: () => void = () => {}
  const storage = memoryStorage(serializeSignature(other))
  const slowRead = storage.read
  storage.read = () => new Promise<string | null>(resolve => { release = () => void slowRead().then(resolve) })
  const memory = new SignatureMemory(storage)
  const loading = memory.load()
  const saving = memory.save(signature)
  await new Promise(resolve => setTimeout(resolve))
  release()
  await Promise.all([loading, saving])
  expect(memory.state).toEqual({ kind: 'present', signature })
})

test('the browser store keeps the signature apart from drafts, across instances', async () => {
  const first = indexedDbSignatureStorage()
  expect(await first.read()).toBeNull()
  await first.write(serializeSignature(signature))
  const second = indexedDbSignatureStorage()
  expect(await second.read()).toBe(serializeSignature(signature))
  await second.remove()
  expect(await first.read()).toBeNull()
  const databases = await indexedDB.databases()
  expect(databases.map(db => db.name)).toContain('pdf-editor-signature')
  expect(databases.map(db => db.name)).not.toContain('pdf-editor-drafts')
})

function signal() {
  const listeners = new Set<() => void>()
  return {
    sent: 0,
    announce() { this.sent += 1 },
    listen(onChange: () => void) { listeners.add(onChange); return () => listeners.delete(onChange) },
    /** Another tab announced a change. */
    elsewhere() { listeners.forEach(listener => listener()) },
  }
}

test('saving or deleting tells other tabs; a failed write tells nobody (T23.7)', async () => {
  const storage = memoryStorage(), tabs = signal()
  const memory = new SignatureMemory(storage, tabs)
  await memory.load()
  await memory.save(signature)
  await memory.remove()
  expect(tabs.sent).toBe(2)
  storage.fail = 'write'
  await memory.save(signature)
  expect(tabs.sent).toBe(2)
})

test('a change in another tab is read again without reloading (T23.7)', async () => {
  const storage = memoryStorage(), tabs = signal()
  const memory = new SignatureMemory(storage, tabs)
  await memory.load()
  const stop = memory.connect()
  await new SignatureMemory(storage).save(signature)
  tabs.elsewhere()
  await memory.settled()
  expect(memory.state).toEqual({ kind: 'present', signature })
  await new SignatureMemory(storage).remove()
  tabs.elsewhere()
  await memory.settled()
  expect(memory.state).toEqual({ kind: 'none' })
  stop()
  await new SignatureMemory(storage).save(other)
  tabs.elsewhere()
  await memory.settled()
  expect(memory.state).toEqual({ kind: 'none' })
})

test('a message still to be seen stays when another tab changes the signature; it then keeps the new one (T23.7)', async () => {
  const storage = memoryStorage(), tabs = signal()
  const memory = new SignatureMemory(storage, tabs)
  await memory.load()
  memory.connect()
  storage.fail = 'write'
  await memory.save(signature)
  storage.fail = null
  await new SignatureMemory(storage).save(other)
  tabs.elsewhere()
  await memory.settled()
  expect(memory.state).toMatchObject({ kind: 'failed', action: 'save', signature: other })
  memory.acknowledge()
  expect(memory.state).toEqual({ kind: 'present', signature: other })
})

test('reading again after a change elsewhere fails quietly and keeps what is known (T23.7)', async () => {
  const storage = memoryStorage(serializeSignature(signature)), tabs = signal()
  const memory = new SignatureMemory(storage, tabs)
  await memory.load()
  memory.connect()
  storage.fail = 'read'
  tabs.elsewhere()
  await memory.settled()
  expect(memory.state).toEqual({ kind: 'present', signature })
})
