import { describe, expect, test } from 'vitest'
import { isMoreAction, MORE_ACTIONS, MORE_GROUPS, MORE_ITEMS, moreGroups } from '../../src/ui/tools'

describe('„Mehr“ in groups (T26.12)', () => {
  test('every tool stands in exactly one group, in the order of the menu, nothing left out', () => {
    expect(MORE_GROUPS.flatMap(group => group.items).filter(id => !isMoreAction(id))).toEqual(MORE_ITEMS.map(item => item.id))
  })

  test('each tool group has a heading and at least one entry; the help comes last without one (T26.17)', () => {
    expect(MORE_GROUPS.filter(group => group.heading).map(group => group.label)).toEqual(['Formen', 'Einfügen', 'Zeichnen', 'Seiteninhalt'])
    expect(MORE_GROUPS.at(-1)).toMatchObject({ label: 'Hilfe', heading: false, items: ['help'] })
    expect(MORE_ACTIONS.map(item => [item.label, item.key])).toEqual([['Hilfe', 'F1']])
    for (const group of MORE_GROUPS) expect(group.items.length).toBeGreaterThan(0)
  })

  test('the groups hand out the menu entries themselves', () => {
    const groups = moreGroups()
    expect(groups.map(group => group.entries.map(entry => entry.label))).toEqual([
      ['Rechteck', 'Ellipse', 'Linie', 'Pfeil'],
      ['Bild einfügen', 'Symbol', 'Stempel', 'Formularfeld'],
      ['Markieren', 'Stift', 'Radierer'],
      ['Schwärzen', 'Tabelle exportieren', 'Text erkennen'],
      ['Hilfe'],
    ])
  })
})

test('the core knows the same „Mehr“ entries as the bar (T29.4)', async () => {
  const { MORE_COMMANDS } = await import('../../src/core/editorMode')
  expect([...MORE_COMMANDS]).toEqual(MORE_ITEMS.map(item => item.id))
})
