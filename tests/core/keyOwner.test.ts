import { describe, expect, it } from 'vitest'
import { clickFocus, keyOwner, PAGE_OBJECTS, reachesChosen, singleKeysApply, type FocusFacts, type KeyOwner } from '../../src/core/keyOwner'

const nothing: FocusFacts = { editable: false, inDialog: false, dialogOpen: false, inSourceText: false, objectId: null, groupFrame: false, inBar: false, pageIndex: null }
const at = (facts: Partial<FocusFacts>) => keyOwner({ ...nothing, ...facts })

describe('who a key belongs to', () => {
  const table: [string, Partial<FocusFacts>, KeyOwner][] = [
    ['nothing focused (the body)', {}, { kind: 'page', pageIndex: null }],
    ['the text layer of page 2', { pageIndex: 1 }, { kind: 'page', pageIndex: 1 }],
    ['a comment pin, also pressed at its rim', { objectId: 'c1', pageIndex: 0 }, { kind: 'object', id: 'c1' }],
    ['the note field of a comment', { objectId: 'c1', editable: true, pageIndex: 0 }, { kind: 'field' }],
    ['a textbox after Esc (its grip)', { objectId: 't1', pageIndex: 0 }, { kind: 'object', id: 't1' }],
    ['a textbox while typing', { objectId: 't1', editable: true }, { kind: 'field' }],
    ['the frame of a group', { groupFrame: true, pageIndex: 0 }, { kind: 'object', id: null }],
    ['a button in the top bar', { inBar: true }, { kind: 'bar' }],
    ['an item of an open menu', { inDialog: true, inBar: true }, { kind: 'dialog' }],
    ['the page while a dialog is open', { dialogOpen: true, pageIndex: 0 }, { kind: 'dialog' }],
    ['a field inside a dialog', { inDialog: true, dialogOpen: true, editable: true }, { kind: 'dialog' }],
    ['a paragraph in Text ändern', { inSourceText: true }, { kind: 'sourceText' }],
    ['the input of an open paragraph', { inSourceText: true, editable: true }, { kind: 'field' }],
  ]
  for (const [name, facts, owner] of table) it(name, () => expect(at(facts)).toEqual(owner))
})

describe('single keys', () => {
  it('work everywhere except in fields, editable text, dialogs and menus', () => {
    expect(singleKeysApply(at({}))).toBe(true)
    expect(singleKeysApply(at({ objectId: 'c1' }))).toBe(true)
    expect(singleKeysApply(at({ inBar: true }))).toBe(true)
    expect(singleKeysApply(at({ inSourceText: true }))).toBe(true)
    expect(singleKeysApply(at({ editable: true }))).toBe(false)
    expect(singleKeysApply(at({ inDialog: true }))).toBe(false)
    expect(singleKeysApply(at({ dialogOpen: true }))).toBe(false)
  })
})

describe('arrows and Delete', () => {
  it('reach what is chosen only from the object itself or its group frame', () => {
    expect(reachesChosen(at({ objectId: 'a' }), ['a'])).toBe(true)
    expect(reachesChosen(at({ objectId: 'b' }), ['a'])).toBe(false)
    expect(reachesChosen(at({ groupFrame: true }), ['a', 'b'])).toBe(true)
    expect(reachesChosen(at({ pageIndex: 0 }), ['a'])).toBe(false)
    expect(reachesChosen(at({ inBar: true }), ['a'])).toBe(false)
    expect(reachesChosen(at({ objectId: 'a', editable: true }), ['a'])).toBe(false)
    expect(reachesChosen(at({ groupFrame: true }), [])).toBe(false)
  })
})

describe('page objects', () => {
  it('know every kind of thing on the foil once', () => {
    const stands = PAGE_OBJECTS.flatMap(kind => kind.stands)
    for (const thing of ['Textfeld', 'Bild', 'Form', 'Unterschrift', 'Stempel', 'Zeichnung', 'Kommentar', 'Schwärzungsbereich', 'Textmarker']) expect(stands).toContain(thing)
    expect(new Set(stands).size).toBe(stands.length)
    expect(new Set(PAGE_OBJECTS.map(kind => kind.attribute)).size).toBe(PAGE_OBJECTS.length)
  })

  it('put the focus in the text of a comment and a textbox, on the object for all others', () => {
    const by = (attribute: string) => clickFocus(PAGE_OBJECTS.find(kind => kind.attribute === attribute)!)
    expect(by('data-comment-id')).toBe('text')
    expect(by('data-textbox-id')).toBe('text')
    for (const attribute of ['data-image-id', 'data-shape-id', 'data-stroke-id', 'data-redaction-id']) expect(by(attribute)).toBe('object')
  })
})
