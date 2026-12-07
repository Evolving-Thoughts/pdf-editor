import { describe, expect, test } from 'vitest'
import { MORE_GROUPS, MORE_ITEMS, moreGroups } from '../../src/ui/tools'

describe('„Mehr“ in groups (T26.12)', () => {
  test('every tool stands in exactly one group, in the order of the menu, nothing left out', () => {
    expect(MORE_GROUPS.flatMap(group => group.items)).toEqual(MORE_ITEMS.map(item => item.id))
  })

  test('each group has a heading and at least one entry', () => {
    expect(MORE_GROUPS.map(group => group.label)).toEqual(['Formen', 'Einfügen', 'Zeichnen', 'Seiteninhalt'])
    for (const group of MORE_GROUPS) expect(group.items.length).toBeGreaterThan(0)
  })

  test('the groups hand out the menu entries themselves', () => {
    const groups = moreGroups()
    expect(groups.map(group => group.entries.map(entry => entry.label))).toEqual([
      ['Rechteck', 'Ellipse', 'Linie', 'Pfeil'],
      ['Bild einfügen', 'Symbol', 'Stempel'],
      ['Markieren', 'Stift', 'Radierer'],
      ['Schwärzen', 'Tabelle exportieren', 'Text erkennen'],
    ])
  })
})
