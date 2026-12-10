import { describe, expect, it } from 'vitest'
import { focusGoalOf, type FocusGoal, type FocusOutcome } from '../../src/core/focusGoal'
import type { Overlay, Stroke, Textbox } from '../../src/core/model'

const box: Textbox = { id: 'box', pageId: 'p2', x: 10, y: 10, text: 'A', font: 'helvetica', fontSize: 12, bold: false, italic: false, underline: false }
const line: Stroke = { id: 'line', pageId: 'p2', points: [{ x: 0, y: 0 }, { x: 5, y: 5 }], color: '#000', width: 1 }
const overlays: Overlay[] = [box, { ...box, id: 'other' }, line]

describe('where the focus goes after an outcome (T32.5, V5)', () => {
  const table: [string, FocusOutcome, FocusGoal | null][] = [
    ['one object carried: it, on the target page', { kind: 'action', after: { kind: 'chosen', ids: ['box'], pageIndex: 1 } }, { kind: 'object', id: 'box', pageIndex: 1 }],
    ['several carried: the group frame there', { kind: 'action', after: { kind: 'chosen', ids: ['box', 'other'], pageIndex: 2 } }, { kind: 'groupFrame', pageIndex: 2 }],
    ['a drawing carried: the group frame, a line has no view of its own', { kind: 'action', after: { kind: 'chosen', ids: ['line'], pageIndex: 0 } }, { kind: 'groupFrame', pageIndex: 0 }],
    ['deleted: the page it stood on, where reading goes on', { kind: 'action', after: { kind: 'none', pageIndex: 2 } }, { kind: 'page', pageIndex: 2 }],
    ['deleted, page unknown: the focus stays', { kind: 'action', after: { kind: 'none' } }, null],
    ['a comment deleted by key: what follows its pin in the Tab order (E3)', { kind: 'action', via: 'key', after: { kind: 'none', pageIndex: 1, removed: ['c'], comment: true } }, { kind: 'tabAfter', id: 'c' }],
    ['a comment deleted by pointer: its page, like any object', { kind: 'action', via: 'pointer', after: { kind: 'none', pageIndex: 1, removed: ['c'], comment: true } }, { kind: 'page', pageIndex: 1 }],
    ['a textbox deleted by key: its page', { kind: 'action', via: 'key', after: { kind: 'none', pageIndex: 1, removed: ['box'] } }, { kind: 'page', pageIndex: 1 }],
    ['removed in the foil panel: the focus stays in the list', { kind: 'action', via: 'list', after: { kind: 'none', pageIndex: 1, removed: ['c'], comment: true } }, null],
    ['an empty note that took itself away: the focus stays where it went', { kind: 'action', after: { kind: 'none', removed: ['c'] } }, null],
    ['redaction applied with replacement text: the first of it', { kind: 'applied', ids: ['t1', 't2'] }, { kind: 'object', id: 't1' }],
    ['redaction applied: „Exportieren“, the next step', { kind: 'applied', ids: [] }, { kind: 'export' }],
    ['an image placed: it', { kind: 'action', after: { kind: 'chosen', ids: ['img'], pageIndex: 2, placed: 'image' } }, { kind: 'object', id: 'img', pageIndex: 2 }],
    ['moved: the focus stays', { kind: 'action', after: { kind: 'same' } }, null],
    ['chosen nothing: the focus stays', { kind: 'action', after: { kind: 'chosen', ids: [], pageIndex: 0 } }, null],
    ['a signature placed: it', { kind: 'action', after: { kind: 'chosen', ids: ['sig'], pageIndex: 2, placed: 'signature' } }, { kind: 'object', id: 'sig', pageIndex: 2 }],
    ['a stamp placed: it', { kind: 'action', after: { kind: 'chosen', ids: ['stamp'], pageIndex: 2, placed: 'stamp' } }, { kind: 'object', id: 'stamp', pageIndex: 2 }],
    ['an area placed: it', { kind: 'action', after: { kind: 'chosen', ids: ['area'], pageIndex: 2, placed: 'redact' } }, { kind: 'object', id: 'area', pageIndex: 2 }],
    ['a textbox placed: its own field', { kind: 'action', after: { kind: 'chosen', ids: ['box'], pageIndex: 2, placed: 'text' } }, null],
    ['a note placed: its own field', { kind: 'action', after: { kind: 'chosen', ids: ['note'], pageIndex: 2, placed: 'comment' } }, null],
    ['made from a selection: the first', { kind: 'made', ids: ['m1', 'm2'] }, { kind: 'object', id: 'm1' }],
    ['made nothing: the focus stays', { kind: 'made', ids: [] }, null],
    ['jumped to a picture: it', { kind: 'jumped', what: 'other', id: 'img', pageIndex: 3, phone: false }, { kind: 'object', id: 'img' }],
    ['jumped to a drawing: the group frame', { kind: 'jumped', what: 'ink', id: null, pageIndex: 3, phone: false }, { kind: 'groupFrame', pageIndex: 3 }],
    ['jumped to a comment: its note opens', { kind: 'jumped', what: 'comment', id: 'c', pageIndex: 3, phone: false }, null],
    ['jumped on a phone: the sheet keeps it', { kind: 'jumped', what: 'other', id: 'img', pageIndex: 3, phone: true }, null],
    ['repaired: „Schwärzung anwenden …“', { kind: 'repaired' }, { kind: 'redactionPrimary' }],
    ['export closed: „Exportieren“', { kind: 'exportClosed' }, { kind: 'export' }],
    ['signing menu: „Unterschreiben“', { kind: 'signing' }, { kind: 'command', command: 'sign' }],
    ['tool switch undone: the pressed tool', { kind: 'switchUndone' }, { kind: 'activeTool' }],
    ['lifted: the banner', { kind: 'lifted' }, { kind: 'liftBanner' }],
    ['laid back: „Folie abheben“', { kind: 'landed' }, { kind: 'foilLift' }],
  ]
  for (const [what, outcome, goal] of table) it(what, () => expect(focusGoalOf(outcome, overlays)).toEqual(goal))
})
