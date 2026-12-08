import { describe, it, expect } from 'vitest'
import { searchDocument, type SearchFragment } from '../../src/core/search'
const fragment = (text: string, x = 0): SearchFragment => ({
  text,
  quad: [
    { x, y: 0 },
    { x: x + text.length * 10, y: 0 },
    { x: x + text.length * 10, y: 10 },
    { x, y: 10 },
  ],
})
describe('document search', () => {
  it('matches literal text case insensitively, never interpreting markup or regex', () => {
    const groups = [
      { pageIndex: 0, fragments: [fragment('Antrag ANTRAG <img> a.b')] },
    ]
    expect(searchDocument(groups, 'antrag')).toHaveLength(2)
    expect(searchDocument(groups, 'a.b')).toHaveLength(1)
    expect(searchDocument(groups, '<img>')).toHaveLength(1)
    expect(searchDocument(groups, '   ')).toEqual([])
  })
  it('joins PDF items and line whitespace but not pages or separate overlays', () => {
    expect(
      searchDocument(
        [
          {
            pageIndex: 0,
            fragments: [
              { ...fragment('Zum'), breakAfter: true },
              fragment('Antrag', 30),
            ],
          },
        ],
        'Zum Antrag',
      ),
    ).toEqual([
      {
        pageIndex: 0,
        polygons: [
          [
            { x: 0, y: 0 },
            { x: 30, y: 0 },
            { x: 30, y: 10 },
            { x: 0, y: 10 },
          ],
          [
            { x: 30, y: 0 },
            { x: 90, y: 0 },
            { x: 90, y: 10 },
            { x: 30, y: 10 },
          ],
        ],
      },
    ])
    expect(
      searchDocument(
        [
          { pageIndex: 0, fragments: [fragment('Zum')] },
          { pageIndex: 0, fragments: [fragment('Antrag')] },
        ],
        'Zum Antrag',
      ),
    ).toEqual([])
  })
  it('returns partial-match geometry and document order', () => {
    const hits = searchDocument(
      [
        { pageIndex: 2, fragments: [fragment('xxAda')] },
        { pageIndex: 0, fragments: [fragment('Ada')] },
      ],
      'Ada',
    )
    expect(hits.map((h) => h.pageIndex)).toEqual([0, 2])
    expect(hits[1].polygons[0][0].x).toBe(20)
  })
  it('handles lowercase expansion without shifting subsequent geometry', () => {
    expect(
      searchDocument(
        [{ pageIndex: 0, fragments: [fragment('İ Ada')] }],
        'Ada',
      )[0].polygons[0][0].x,
    ).toBe(20)
  })
})

import { visibleFragments } from '../../src/core/search'
it('excludes text outside the visible page and overlay clipping', () => {
  const visible = visibleFragments(
    [fragment('SECRET Ada')],
    { width: 100, height: 10 },
    [
      [
        { x: 70, y: 0 },
        { x: 100, y: 0 },
        { x: 100, y: 10 },
        { x: 70, y: 10 },
      ],
    ],
  )
  const groups = [{ pageIndex: 0, fragments: visible }]
  expect(searchDocument(groups, 'SECRET')).toEqual([])
  expect(searchDocument(groups, 'Ada')).toHaveLength(1)
  expect(
    searchDocument(
      [
        {
          pageIndex: 0,
          fragments: visibleFragments([fragment('Ada', 200)], {
            width: 100,
            height: 10,
          }),
        },
      ],
      'Ada',
    ),
  ).toEqual([])
})
it('uses measured character advances for variable-width text', () => {
  const item = { ...fragment('Wi'), advances: [0, 0.8, 1] }
  expect(
    searchDocument([{ pageIndex: 0, fragments: [item] }], 'i')[0].polygons[0][0]
      .x,
  ).toBe(16)
})
it('retains every hit and geometry in a long item stream', () => {
  const fragments = Array.from({ length: 20000 }, (_, i) =>
    fragment('Ada ', i * 40),
  )
  const hits = searchDocument([{ pageIndex: 0, fragments }], 'Ada')
  expect(hits).toHaveLength(20000)
  expect(hits[19999].polygons[0][0].x).toBe(799960)
})

describe('whole words', () => {
  const lease = [{ pageIndex: 0, fragments: [fragment('Vermietet wird die Wohnung. § 2 Miete: Die Miete, an die Mieterin, für Monatsgrundmieten')] }]

  it('„Nur ganze Wörter“: „Miete“ finds the word, not „Vermietet“, „Mieterin“ or „Monatsgrundmieten“', () => {
    expect(searchDocument(lease, 'Miete')).toHaveLength(5)
    expect(searchDocument(lease, 'Miete', { wholeWords: true })).toHaveLength(2)
  })

  it('tells which hits lie inside a longer word', () => {
    expect(searchDocument(lease, 'Miete').filter(hit => hit.inWord)).toHaveLength(3)
    expect(searchDocument(lease, 'Miete', { wholeWords: true }).some(hit => hit.inWord)).toBe(false)
  })

  it('reads a visible gap between two items as a word boundary, two touching items as one word', () => {
    const gap = [{ pageIndex: 0, fragments: [fragment('Kunde'), fragment('Miete', 60)] }]
    expect(searchDocument(gap, 'Miete', { wholeWords: true })).toHaveLength(1)
    const touching = [{ pageIndex: 0, fragments: [fragment('Ver'), fragment('miete', 30)] }]
    expect(searchDocument(touching, 'miete', { wholeWords: true })).toHaveLength(0)
    expect(searchDocument(touching, 'miete')[0].inWord).toBe(true)
  })

  it('finds a phrase of whole words and a search that ends in punctuation', () => {
    expect(searchDocument(lease, 'die miete', { wholeWords: true })).toHaveLength(1)
    expect(searchDocument(lease, '§ 2', { wholeWords: true })).toHaveLength(1)
  })
})

describe('words divided at the end of a line („Miet-/vertrag“)', () => {
  const at = (text: string, y: number, breakAfter = false): SearchFragment => ({
    text, breakAfter, quad: [{ x: 0, y }, { x: text.length * 10, y }, { x: text.length * 10, y: y + 10 }, { x: 0, y: y + 10 }],
  })
  const divided = [{ pageIndex: 0, fragments: [at('Der Miet-', 0, true), at('vertrag gilt ab Mai.', 20)] }]

  it('finds the whole word across the line, with one polygon on each line', () => {
    const [hit] = searchDocument(divided, 'Mietvertrag')
    expect(hit.polygons).toHaveLength(2)
    expect(hit.inWord).toBeUndefined()
    expect(searchDocument(divided, 'Mietvertrag', { wholeWords: true })).toHaveLength(1)
  })

  it('„Nur ganze Wörter“ treats both halves as parts of one word', () => {
    expect(searchDocument(divided, 'Miet', { wholeWords: true })).toHaveLength(0)
    expect(searchDocument(divided, 'vertrag', { wholeWords: true })).toHaveLength(0)
    expect(searchDocument(divided, 'vertrag')[0].inWord).toBe(true)
  })

  it('keeps a hyphen inside a line, before a capital or before a space as it is', () => {
    const kept = [{ pageIndex: 0, fragments: [at('Miet- und Nebenkosten, Max-', 0, true), at('Planck', 20)] }]
    expect(searchDocument(kept, 'Miet', { wholeWords: true })).toHaveLength(1)
    expect(searchDocument(kept, 'Planck', { wholeWords: true })).toHaveLength(1)
    expect(searchDocument(kept, 'MaxPlanck')).toHaveLength(0)
  })
})
