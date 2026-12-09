import { describe, expect, it } from 'vitest'
import { clickFocus, keyOwner, objectKind, PAGE_OBJECTS, pressOwner, pressReaches, reachesChosen, singleKeysApply, type FocusFacts, type KeyOwner, type PressFacts, type PressPart } from '../../src/core/keyOwner'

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

  describe('where a click puts the focus', () => {
    const table: [string, string, PressPart, boolean, 'text' | 'object'][] = [
      ['a plain click on a comment pin', 'data-comment-id', 'text', false, 'text'],
      ['a plain click on the rim of a pin (it is the pin)', 'data-comment-id', 'text', false, 'text'],
      ['a drag of a pin', 'data-comment-id', 'text', true, 'object'],
      ['a click into the text of a textbox', 'data-textbox-id', 'text', false, 'text'],
      ['a click on the drag surface of a textbox', 'data-textbox-id', 'dragSurface', false, 'object'],
      ['a drag of a textbox', 'data-textbox-id', 'dragSurface', true, 'object'],
      ['a click on a picture', 'data-image-id', 'text', false, 'object'],
      ['a click on a shape', 'data-shape-id', 'text', false, 'object'],
      ['a click on a drawing', 'data-stroke-id', 'text', false, 'object'],
      ['a click on a pending area', 'data-redaction-id', 'text', false, 'object'],
    ]
    for (const [name, attribute, part, dragged, focus] of table)
      it(name, () => expect(clickFocus(objectKind(attribute), { part, dragged })).toBe(focus))
  })
})

describe('who a pointer press belongs to (T32.1)', () => {
  const paper: PressFacts = { surface: false, object: null, control: 'none', typing: false, grouped: false, tool: 'select', touch: false, outside: false }
  const press = (facts: Partial<PressFacts>) => pressOwner({ ...paper, ...facts })
  const TOOLS = ['select', 'text', 'comment', 'redact', 'pen', 'rect', 'marker', 'signature', 'stamp']

  for (const kind of PAGE_OBJECTS) {
    const object = { attribute: kind.attribute, id: 'x' }
    for (const tool of TOOLS) {
      it(`${kind.stands[0]} with ${tool}: the object, its grip, a group member, a bar over it`, () => {
        expect(press({ object, tool })).toEqual({ kind: 'object', id: 'x', object: kind })
        expect(press({ object, tool, control: 'button' })).toEqual({ kind: 'control', id: 'x' })
        expect(press({ object, tool, grouped: true })).toEqual({ kind: 'member', id: 'x', object: kind })
        expect(press({ object, tool, surface: true })).toEqual({ kind: 'surface' })
      })
    }
  }
  it('free paper is the page’s, with every tool', () => {
    for (const tool of TOOLS) expect(press({ tool })).toEqual({ kind: 'paper' })
  })
  it('bars, popovers and form fields over the page keep their presses, also with an object under them', () => {
    expect(press({ surface: true })).toEqual({ kind: 'surface' })
    expect(press({ surface: true, control: 'text' })).toEqual({ kind: 'surface' })
    expect(press({ surface: true, object: { attribute: 'data-shape-id', id: 's' }, control: 'button' })).toEqual({ kind: 'surface' })
  })
  it('a button on the page that belongs to no object („Schwärzen“ at a text selection) is a control', () => {
    expect(press({ control: 'button' })).toEqual({ kind: 'control', id: null })
  })
  it('a textbox’s text is the object until it is typed in; then it keeps its presses', () => {
    const object = { attribute: 'data-textbox-id', id: 't' }
    expect(press({ object, control: 'text' })).toMatchObject({ kind: 'object', id: 't' })
    expect(press({ object, control: 'text', grouped: true })).toMatchObject({ kind: 'member', id: 't' })
    expect(press({ object, control: 'text', typing: true })).toEqual({ kind: 'control', id: 't' })
  })
  describe('a pin while commenting (besideSeenPin, T27.1)', () => {
    const pin = { attribute: 'data-comment-id', id: 'c' }
    it('a touch whose own point lies beside the pin sets a new pin: the paper takes it', () => {
      expect(press({ object: pin, tool: 'comment', touch: true, outside: true })).toEqual({ kind: 'paper' })
    })
    it('on the pin, with the mouse, or with another tool, the pin keeps it', () => {
      expect(press({ object: pin, tool: 'comment', touch: true })).toMatchObject({ kind: 'object', id: 'c' })
      expect(press({ object: pin, tool: 'comment', outside: true })).toMatchObject({ kind: 'object', id: 'c' })
      expect(press({ object: pin, tool: 'select', touch: true, outside: true })).toMatchObject({ kind: 'object', id: 'c' })
    })
    it('only pins: a touch moved onto another object stays with it', () => {
      expect(press({ object: { attribute: 'data-image-id', id: 'i' }, tool: 'comment', touch: true, outside: true })).toMatchObject({ kind: 'object' })
    })
  })
  it('an object’s own drag starts from it or its grips only', () => {
    expect(pressReaches(press({ object: { attribute: 'data-image-id', id: 'i' } }), 'i')).toBe(true)
    expect(pressReaches(press({ object: { attribute: 'data-image-id', id: 'i' }, control: 'button' }), 'i')).toBe(true)
    expect(pressReaches(press({ object: { attribute: 'data-image-id', id: 'i' } }), 'j')).toBe(false)
    expect(pressReaches(press({ object: { attribute: 'data-image-id', id: 'i' }, surface: true }), 'i')).toBe(false)
    expect(pressReaches(press({ object: { attribute: 'data-image-id', id: 'i' }, grouped: true }), 'i')).toBe(false)
  })
})
