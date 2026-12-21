import { describe, expect, it, vi } from 'vitest'
import { DraftClaims, type ClaimChannel, type ClaimHandlers, type ClaimMessage, type LockManagerPort } from '../../src/core/persistence/draftClaims'

/** One browser's locks, as the Web Locks API grants them: exclusive, queued, `ifAvailable`, `steal`, `signal`. */
function browserLocks(): LockManagerPort {
  type Entry = { grant: () => void; reject: (problem: unknown) => void }
  const held = new Map<string, Entry>(), queues = new Map<string, Entry[]>()
  const abort = () => Object.assign(new Error('aborted'), { name: 'AbortError' })
  return {
    request(name, options, callback) {
      return new Promise((resolve, reject) => {
        const entry: Entry = {
          reject,
          grant: () => {
            held.set(name, entry)
            Promise.resolve(callback({ name })).then(value => {
              if (held.get(name) !== entry) return
              held.delete(name)
              resolve(value)
              const next = queues.get(name)?.shift()
              next?.grant()
            }, reject)
          },
        }
        if (options.steal) {
          held.get(name)?.reject(abort())
          entry.grant()
        } else if (!held.has(name)) entry.grant()
        else if (options.ifAvailable) Promise.resolve(callback(null)).then(resolve, reject)
        else {
          const queue = queues.get(name) ?? []
          queues.set(name, queue)
          queue.push(entry)
          options.signal?.addEventListener('abort', () => {
            const at = queue.indexOf(entry)
            if (at >= 0) { queue.splice(at, 1); reject(abort()) }
          })
        }
      })
    },
  }
}

/** A BroadcastChannel between tabs: a tab does not hear itself. */
function channels() {
  const all: Array<{ listeners: Set<(message: ClaimMessage) => void> }> = []
  return (): ClaimChannel => {
    const me = { listeners: new Set<(message: ClaimMessage) => void>() }
    all.push(me)
    return {
      post: message => { for (const other of all) if (other !== me) for (const listener of other.listeners) queueMicrotask(() => listener(message)) },
      listen: listener => { me.listeners.add(listener); return () => { me.listeners.delete(listener) } },
    }
  }
}

const flush = () => new Promise(resolve => setTimeout(resolve, 0))

function browser() {
  const locks = browserLocks(), channel = channels()
  return (handlers: Partial<ClaimHandlers> = {}) => {
    const leave = vi.fn(handlers.leave ?? (async () => true)), lost = vi.fn(handlers.lost ?? (() => {}))
    return { claims: new DraftClaims(locks, channel(), { leave, lost }), leave, lost }
  }
}

describe('Ein PDF, ein schreibender Tab', () => {
  it('a draft open in one tab is not claimed by another; a different draft is', async () => {
    const tab = browser(), a = tab(), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await b.claims.claim('one')).toBe('elsewhere')
    expect(await b.claims.claim('two')).toBe('held')
    expect(a.claims.isHeld('one')).toBe(true)
    expect(b.claims.isHeld('one')).toBe(false)
  })

  it('taking over asks the holder to save and close it, then holds it', async () => {
    const tab = browser(), a = tab(), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await b.claims.takeOver('one', 1000)).toBe('held')
    expect(a.leave).toHaveBeenCalledWith('one', expect.any(Function))
    expect(a.claims.isHeld('one')).toBe(false)
    expect(b.claims.isHeld('one')).toBe(true)
    expect(await a.claims.claim('one')).toBe('elsewhere')
  })

  it('a holder that cannot save keeps it, and says so', async () => {
    const tab = browser(), a = tab({ leave: async () => false }), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await b.claims.takeOver('one', 1000)).toBe('kept')
    expect(a.claims.isHeld('one')).toBe(true)
    expect(b.claims.isHeld('one')).toBe(false)
  })

  it('a holder that does not answer is waited for, then only taken from on purpose', async () => {
    const tab = browser(), a = tab({ leave: () => new Promise<boolean>(() => {}) }), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await b.claims.takeOver('one', 20)).toBe('noAnswer')
    expect(a.claims.isHeld('one')).toBe(true)
    await b.claims.force('one')
    await flush()
    expect(b.claims.isHeld('one')).toBe(true)
    expect(a.claims.isHeld('one')).toBe(false)
    expect(a.lost).toHaveBeenCalledWith('one')
  })

  it('the shown draft is let go when another one is shown, unless an action still holds it', async () => {
    const tab = browser(), a = tab(), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await a.claims.claim('two')).toBe('held')
    a.claims.follow('two')
    await flush()
    expect(await b.claims.claim('one')).toBe('held')
    a.claims.unpin('two')
    expect(a.claims.isHeld('two')).toBe(true)
    a.claims.follow(null)
    await flush()
    expect(await b.claims.claim('two')).toBe('held')
  })

  it('a claim given up is free for the next tab; closing the tab frees all', async () => {
    const tab = browser(), a = tab(), b = tab()
    expect(await a.claims.claim('one')).toBe('held')
    a.claims.unpin('one')
    await flush()
    expect(await b.claims.claim('one')).toBe('held')
    b.claims.dispose()
    await flush()
    expect(await a.claims.claim('one')).toBe('held')
  })

  it('without Web Locks every tab writes, as before', async () => {
    const claims = new DraftClaims(undefined, { post: () => {}, listen: () => () => {} }, { leave: async () => true, lost: () => {} })
    expect(await claims.claim('one')).toBe('held')
    expect(await claims.takeOver('one', 10)).toBe('held')
    expect(claims.isHeld('anything')).toBe(true)
  })
})

describe('Ein PDF, ein schreibender Tab: an action under way, a claim refused, an answer too late', () => {
  it('a draft held for opening or deleting here is not given away before it is shown', async () => {
    const tab = browser(), a = tab(), b = tab()
    expect(await a.claims.claim('one')).toBe('held')
    expect(await b.claims.takeOver('one', 1000)).toBe('kept')
    expect(a.leave).not.toHaveBeenCalled()
    expect(a.claims.isHeld('one')).toBe(true)
  })

  it('a shown draft whose claim was refused is held as soon as the other tab lets go', async () => {
    const tab = browser(), a = tab(), b = tab()
    expect(await b.claims.claim('one')).toBe('held')
    a.claims.follow('one')
    await flush()
    expect(a.claims.isHeld('one')).toBe(false)
    b.claims.unpin('one')
    await flush()
    expect(a.claims.isHeld('one')).toBe(true)
  })

  it('a tab that answers after the asker gave up keeps the draft', async () => {
    let finish: (left: boolean) => void = () => {}
    const tab = browser(), a = tab({ leave: () => new Promise<boolean>(resolve => { finish = resolve }) }), b = tab()
    a.claims.follow('one')
    await flush()
    expect(await b.claims.takeOver('one', 20)).toBe('noAnswer')
    await flush()
    finish(true)
    await flush()
    expect(a.claims.isHeld('one')).toBe(true)
    b.claims.unpin('one')
  })
})

it('two tabs asking at once: the one that gets it says so, the other hears it was taken, not that nobody answered', async () => {
  const tab = browser(), a = tab(), b = tab(), c = tab()
  a.claims.follow('one')
  await flush()
  const [fromB, fromC] = await Promise.all([b.claims.takeOver('one', 500), c.claims.takeOver('one', 500)])
  expect([fromB, fromC].sort()).toEqual(['held', 'taken'])
  expect(a.leave).toHaveBeenCalledTimes(1)
})
