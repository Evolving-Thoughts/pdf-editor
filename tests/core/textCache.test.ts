import { describe, expect, it } from 'vitest'
import { PageTextCache, textOf, type PageTextSource } from '../../src/core/textCache'
import type { SearchFragment } from '../../src/core/search'

const size = { width: 600, height: 800 }
/** A fragment of evenly wide characters, top-left origin like PDF.js geometry. */
const fragment = (text: string, left = 100, top = 100, width = 10, height = 20): SearchFragment => ({
  text,
  quad: [{ x: left, y: top }, { x: left + text.length * width, y: top }, { x: left + text.length * width, y: top + height }, { x: left, y: top + height }],
})

/** Played page text: counts every read, can hold reads back and fail the next one. */
function playedText(pages: SearchFragment[][]) {
  const reads: number[] = []
  let waiting: (() => void)[] = []
  let held = false, failNext = false
  const source: PageTextSource = {
    async getSearchText(pageNumber) {
      reads.push(pageNumber)
      if (held) await new Promise<void>(resolve => waiting.push(resolve))
      if (failNext) { failNext = false; throw new Error('kaputt') }
      return pages[pageNumber - 1]
    },
    async getPageSize() { return size },
  }
  return {
    source, reads,
    hold() { held = true },
    release() { held = false; const now = waiting; waiting = []; now.forEach(resolve => resolve()) },
    failOnce() { failNext = true },
  }
}

describe('page text cache', () => {
  it('reads a page once and answers again from the cache', async () => {
    const played = playedText([[fragment('Hallo Welt')], [fragment('Seite zwei')]])
    const cache = new PageTextCache(played.source)
    const first = await cache.text(0)
    const again = await cache.text(0)
    expect(again).toBe(first)
    expect(played.reads).toEqual([1])
    await cache.text(1)
    expect(played.reads).toEqual([1, 2])
  })

  it('loads a page once for requests that arrive at the same time', async () => {
    const played = playedText([[fragment('Hallo')]])
    const cache = new PageTextCache(played.source)
    played.hold()
    const both = Promise.all([cache.text(0), cache.text(0), cache.text(0)])
    played.release()
    const [a, b, c] = await both
    expect(a).toBe(b)
    expect(b).toBe(c)
    expect(played.reads).toEqual([1])
  })

  it('tries a failed read again next time', async () => {
    const played = playedText([[fragment('Hallo')]])
    const cache = new PageTextCache(played.source)
    played.failOnce()
    await expect(cache.text(0)).rejects.toThrow('kaputt')
    await expect(cache.text(0)).resolves.toMatchObject({ pageIndex: 0 })
    expect(played.reads).toEqual([1, 1])
  })

  it('starts empty for a new revision of the document', async () => {
    const before = playedText([[fragment('Alter Text')]])
    const after = playedText([[fragment('Neuer Text')]])
    expect(textOf(before.source)).toBe(textOf(before.source))
    const old = await textOf(before.source).text(0)
    const fresh = await textOf(after.source).text(0)
    expect(old.fragments[0].text).toBe('Alter Text')
    expect(fresh.fragments[0].text).toBe('Neuer Text')
    expect(after.reads).toEqual([1])
  })

  it('hands out the forms callers need from one read', async () => {
    const played = playedText([[fragment('Name ____'), fragment('   ', 100, 200)]])
    const text = await new PageTextCache(played.source).text(0)
    expect(text.size).toEqual(size)
    expect(text.hasText).toBe(true)
    expect(text.glyphs.length).toBe('Name____'.length)
    expect(text.lines).toHaveLength(1)
    expect(text.words.map(word => word.text)).toContain('Name')
    expect(text.visible.length).toBeGreaterThan(0)
    expect(text.glyphs).toBe(text.glyphs)
  })

  it('says a page without text has none', async () => {
    const text = await new PageTextCache(playedText([[fragment('  ')]]).source).text(0)
    expect(text.hasText).toBe(false)
  })
})
