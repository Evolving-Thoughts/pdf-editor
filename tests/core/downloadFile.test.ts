import { afterEach, expect, test, vi } from 'vitest'

/** A stand-in for the page: records what the link did and which URLs were given back. */
function page() {
  const events: string[] = [], listeners = new Map<string, () => void>()
  let next = 0
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:${++next}`)
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(url => { events.push(`revoke ${url}`) })
  vi.stubGlobal('window', { addEventListener: (type: string, listener: () => void) => listeners.set(type, listener) })
  vi.stubGlobal('document', {
    body: { append: () => events.push('append') },
    createElement: () => {
      const link = { href: '', download: '', rel: '', style: {} as Record<string, string>, click: () => events.push(`click ${link.href} ${link.download}`), remove: () => events.push('remove') }
      return link
    },
  })
  return { events, leave: () => listeners.get('pagehide')?.() }
}

/** A fresh module per test: it listens for leaving the page once, on the page it first runs in. */
async function freshDownload() {
  vi.resetModules()
  return (await import('../../src/core/pdf/downloadPdf')).downloadFile
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

test('the file stays readable while iOS Safari still asks whether to download it (Gemini review 4)', async () => {
  vi.useFakeTimers()
  const { events } = page(), downloadFile = await freshDownload()
  downloadFile(new Uint8Array([1, 2, 3]), 'export.pdf', 'application/pdf')
  // The link is in the page when it is clicked (some browsers ignore a click on a detached link).
  expect(events.slice(0, 3)).toEqual(['append', 'click blob:1 export.pdf', 'remove'])
  vi.advanceTimersByTime(10_000)
  expect(events).not.toContain('revoke blob:1')
  vi.advanceTimersByTime(60_000)
  expect(events).toContain('revoke blob:1')
})

test('leaving the page gives every held file back at once', async () => {
  vi.useFakeTimers()
  const { events, leave } = page(), downloadFile = await freshDownload()
  downloadFile(new Uint8Array([1]), 'a.pdf', 'application/pdf')
  downloadFile(new Uint8Array([2]), 'b.pdf', 'application/pdf')
  leave()
  expect(events.filter(event => event.startsWith('revoke')).sort()).toEqual(['revoke blob:1', 'revoke blob:2'])
  vi.advanceTimersByTime(120_000)
  expect(events.filter(event => event.startsWith('revoke'))).toHaveLength(2)
})
