import { describe, expect, test } from 'vitest'
import { checkedSignature, sourcesKey } from '../../src/core/pdf/signedSources'

describe('the signature answer belongs to the files it checked (Review Codex r3 4)', () => {
  const original = [{ sourceId: 'original' }]
  test('a page from another file makes the answer pending until that set is checked', () => {
    const held = { key: sourcesKey(original), answer: 'unsigned' as const }
    expect(checkedSignature(held, original)).toBe('unsigned')
    const inserted = [...original, { sourceId: 'beilage' }]
    expect(checkedSignature(held, inserted)).toBe('pending')
    expect(checkedSignature({ key: sourcesKey(inserted), answer: 'signed' }, inserted)).toBe('signed')
    expect(checkedSignature(null, original)).toBe('pending')
  })
  test('order and repeats do not matter; the source of a corrected page counts', () => {
    expect(sourcesKey([{ sourceId: 'b' }, { sourceId: 'original' }, { sourceId: 'b' }])).toBe(sourcesKey([{ sourceId: 'original' }, { sourceId: 'b' }]))
    expect(sourcesKey([{ sourceId: 'original', revisionOf: 'x' }])).not.toBe(sourcesKey(original))
  })
})
