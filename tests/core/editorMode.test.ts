import { msg, say } from '../../src/i18n'
import { fieldsRefusal } from '../../src/core/formFields/fields'
import { describe, expect, test } from 'vitest'
import {
  availability, COMMAND_TOOL, EditorMode, objectArrival, KEY_HOLD_MS, keyWhileHeld, holdAfterPagePress, KEYS_FREE, MORE_COMMANDS,
  type BarCommand, type ModeFacts, type ModeView, type RecentToolId,
} from '../../src/core/editorMode'
import { EditorViews } from '../../src/core/editorViews'
import type { Signature } from '../../src/core/signature'
import type { ChosenStamp } from '../../src/core/stamps'

const settled = () => new Promise(resolve => setTimeout(resolve))
const FREE: ModeFacts = { document: true, busy: false, pages: 'shown', lifted: false, redactionsPending: false, hasPages: true }
const SIGNATURE = { aspect: 3 } as Signature
const STAMP = { design: { id: 'ok', text: 'OK', color: '#000', dated: false }, lines: ['OK'] } as ChosenStamp

function setup(options: { facts?: Partial<ModeFacts>; saved?: boolean; leave?: () => Promise<boolean> } = {}) {
  const views = new EditorViews()
  let facts = { ...FREE, ...options.facts }
  let now = 0
  const log = { selected: [] as (string | null)[], images: 0, saved: [] as RecentToolId[], leaves: 0 }
  const mode = new EditorMode<string>({
    views,
    facts: () => facts,
    select: id => { log.selected.push(id) },
    pageInView: () => ({ index: 2, top: 40 }),
    holdTextSelection: () => 'held text',
    savedSignature: () => options.saved ?? false,
    pickImage: () => { log.images += 1 },
    leaveSourceText: () => { log.leaves += 1; return options.leave ? options.leave() : Promise.resolve().then(() => { views.closeMain(); return true }) },
    settings: { loadRecent: () => null, saveRecent: id => { log.saved.push(id) } },
    now: () => now,
  })
  return { mode, views, log, setFacts: (next: Partial<ModeFacts>) => { facts = { ...facts, ...next } }, wait: (ms: number) => { now += ms } }
}

describe('after command X the tool is Y and the rest is closed', () => {
  const placing = (Object.keys(COMMAND_TOOL) as BarCommand[]).filter(command => command !== 'sign' && command !== 'stamp')
  test.each(placing)('%s switches its tool and ends a selection (text keeps it)', command => {
    const { mode, log } = setup()
    mode.openPicker('symbol')
    mode.command(command, 'key')
    expect(mode.state.tool).toBe(COMMAND_TOOL[command])
    expect(mode.state.panel).toEqual({ kind: 'none' })
    expect(log.selected).toEqual(command === 'text' ? [] : [null])
  })

  test.each(placing)('%s pressed again goes back to selecting', command => {
    const { mode } = setup()
    mode.command(command, 'key')
    mode.command(command, 'key')
    expect(mode.state.tool).toBe('select')
  })

  test('symbol and stamp by a click open their picker, and a second click keeps the tool', () => {
    const { mode } = setup()
    mode.command('symbol', 'pointer')
    expect(mode.state).toMatchObject({ tool: 'symbol', panel: { kind: 'picker', picker: 'symbol' } })
    mode.command('symbol', 'pointer')
    expect(mode.state.tool).toBe('symbol')
  })

  test('stamp without a chosen stamp only opens the picker; with one it is the tool', () => {
    const { mode } = setup()
    mode.command('stamp', 'key')
    expect(mode.state).toMatchObject({ tool: 'select', panel: { kind: 'picker', picker: 'stamp' } })
    mode.takeStamp(STAMP)
    expect(mode.state.tool).toBe('stamp')
    mode.command('stamp', 'key')
    expect(mode.state.tool).toBe('select')
    mode.command('stamp', 'key')
    expect(mode.state.tool).toBe('stamp')
  })

  test('sign opens the menu with a saved signature, the pad without; pressed again it puts both away', () => {
    const saved = setup({ saved: true })
    saved.mode.command('sign', 'pointer')
    expect(saved.mode.state).toMatchObject({ tool: 'select', panel: { kind: 'signing', step: 'menu' } })
    saved.mode.command('sign', 'pointer')
    expect(saved.mode.state.panel).toEqual({ kind: 'none' })
    const fresh = setup()
    fresh.mode.command('sign', 'key')
    expect(fresh.mode.state.panel).toEqual({ kind: 'signing', step: 'pad' })
    fresh.mode.armSignature(SIGNATURE)
    expect(fresh.mode.state).toMatchObject({ tool: 'signature', panel: { kind: 'none' } })
    fresh.mode.command('sign', 'key')
    expect(fresh.mode.state.tool).toBe('select')
  })

  test('Text ändern, the table and text recognition open their view; the image opens the file chooser', () => {
    const { mode, views, log } = setup()
    mode.command('pen', 'key')
    expect(mode.command('sourceText', 'key')).toEqual({ kind: 'opened', view: 'sourceText', byKey: true })
    expect(views.main).toBe('sourceText')
    expect(mode.state.tool).toBe('select')
    views.closeMain()
    mode.command('table', 'pointer')
    expect(views.main).toBe('table')
    mode.command('table', 'pointer')
    expect(views.main).toBe('document')
    mode.command('ocr', 'pointer')
    expect(views.dialog).toBe('ocr')
    mode.command('image', 'pointer')
    expect(log.images).toBe(1)
  })

  test('a tool from the table closes the table and starts the tool', () => {
    const { mode, views } = setup()
    mode.command('pen', 'key')
    mode.command('table', 'key')
    mode.command('pen', 'key')
    expect(views.main).toBe('document')
    expect(mode.state.tool).toBe('pen')
  })

  test('„Mehr“ tools take the recent slot and are saved, Schwärzen and the tasks do not', () => {
    const { mode, log } = setup()
    mode.command('rect', 'pointer')
    mode.command('redact', 'pointer')
    mode.command('text', 'pointer')
    expect(mode.state.recent).toBe('rect')
    expect(log.saved).toEqual(['rect'])
  })

  test('the text tool holds the selected text for Enter; taking it ends the hold', () => {
    const { mode } = setup()
    mode.command('text', 'key')
    expect(mode.takeHeldSelection()).toBe('held text')
    expect(mode.takeHeldSelection()).toBeNull()
  })
})

describe('leaving Text ändern is a transition', () => {
  test('a tool asks Text ändern to finish first, then starts once it has ended', async () => {
    const { mode, views, log } = setup()
    mode.command('sourceText', 'pointer')
    expect(mode.command('comment', 'key')).toEqual({ kind: 'leaving' })
    expect(mode.command('comment', 'key')).toEqual({ kind: 'leaving' })
    await settled()
    expect(log.leaves).toBe(1)
    expect(views.main).toBe('document')
    expect(mode.state.tool).toBe('comment')
  })

  test('kept open (the person cancelled the question): nothing switches', async () => {
    const { mode, views } = setup({ leave: () => Promise.resolve(false) })
    mode.command('sourceText', 'pointer')
    mode.command('pen', 'pointer')
    await settled()
    expect(views.main).toBe('sourceText')
    expect(mode.state.tool).toBe('select')
  })

  test('its own button ends it and opens nothing else', async () => {
    const { mode, views } = setup()
    mode.command('sourceText', 'pointer')
    mode.command('sourceText', 'pointer')
    await settled()
    expect(views.main).toBe('document')
  })
})

describe('one answer for whether tools can be used', () => {
  const document: ModeView = { kind: 'document' }
  test('a plain document: everything', () => {
    expect(availability(document, FREE)).toEqual({ kind: 'available' })
    expect(availability(document, FREE, 'sourceText')).toEqual({ kind: 'available' })
  })

  test('no document, an opening document and the page manager have no tools at all', () => {
    expect(availability(document, { ...FREE, document: false })).toEqual({ kind: 'absent' })
    expect(availability(document, { ...FREE, busy: true })).toEqual({ kind: 'absent' })
    expect(availability({ kind: 'pages', change: null }, FREE)).toEqual({ kind: 'absent' })
    expect(availability({ kind: 'pages', change: 'crop' }, FREE)).toEqual({ kind: 'absent' })
  })

  test('a lifted foil and rebuilt pages lock with a reason', () => {
    expect(availability({ kind: 'lifted' }, FREE, 'pen')).toEqual({ kind: 'locked', reason: msg('lock.lifted') })
    expect(availability(document, { ...FREE, pages: 'building' }, 'pen')).toEqual({ kind: 'locked', reason: msg('lock.pageBusy') })
  })

  test('pending redactions lock the other views, not the tools', () => {
    const facts = { ...FREE, redactionsPending: true }
    expect(availability(document, facts, 'pen')).toEqual({ kind: 'available' })
    for (const command of ['sourceText', 'table', 'ocr'] as const)
      expect(availability(document, facts, command)).toEqual({ kind: 'locked', reason: msg('lock.redactionPending') })
  })

  test('Text ändern and the table offer the tools: a tool leaves them', () => {
    expect(availability({ kind: 'sourceText' }, FREE, 'pen')).toEqual({ kind: 'available' })
    expect(availability({ kind: 'table' }, FREE, 'pen')).toEqual({ kind: 'available' })
  })

  test('a locked command changes nothing', () => {
    const { mode, setFacts } = setup()
    setFacts({ lifted: true })
    expect(mode.command('pen', 'key')).toEqual({ kind: 'locked', reason: msg('lock.lifted') })
    expect(mode.state.tool).toBe('select')
  })

  test('placing by Enter needs the document view and free tools', () => {
    const { mode, views, setFacts } = setup()
    mode.command('rect', 'key')
    expect(mode.placing).toBe(true)
    setFacts({ pages: 'building' })
    expect(mode.placing).toBe(false)
    setFacts({ pages: 'shown' })
    views.openTable(0)
    expect(mode.placing).toBe(false)
  })

  test('the page manager: its crop belongs to the view and goes with it', () => {
    const { mode, views } = setup()
    mode.togglePages()
    mode.pageChange('crop')
    expect(mode.view).toEqual({ kind: 'pages', change: 'crop' })
    mode.togglePages()
    expect(views.main).toBe('document')
    expect(mode.view).toEqual({ kind: 'document' })
  })
})

describe('tool keys: hint, undo and the hold after a page press', () => {
  test('a key switch shows a hint that undo takes back', () => {
    const { mode } = setup()
    mode.command('comment', 'key')
    mode.command('rect', 'key')
    expect(mode.state.hint).toEqual({ kind: 'switched', from: 'comment', to: 'rect' })
    expect(mode.undoSwitch()).toBe(true)
    expect(mode.state).toMatchObject({ tool: 'comment', hint: { kind: 'none' } })
  })

  test('a click switches without a hint; undo after another tool took over does nothing', () => {
    const { mode } = setup()
    mode.command('rect', 'pointer')
    expect(mode.state.hint).toEqual({ kind: 'none' })
    mode.command('pen', 'key')
    mode.settle('select')
    expect(mode.undoSwitch()).toBe(false)
    expect(mode.state.tool).toBe('select')
  })

  test('undo needs the document view', () => {
    const { mode, views } = setup()
    mode.command('pen', 'key')
    views.openTable(0)
    expect(mode.undoSwitch()).toBe(false)
  })

  test('letters wait right after a press on the page, typing on keeps them waiting, a pause frees them', () => {
    const { mode, wait } = setup()
    mode.pressed(true)
    expect(mode.letterPressed()).toBe('held')
    expect(mode.state.hint).toEqual({ kind: 'held' })
    wait(KEY_HOLD_MS - 1)
    mode.keyTyped('a', true)
    wait(KEY_HOLD_MS - 1)
    expect(mode.letterPressed()).toBe('held')
    wait(KEY_HOLD_MS)
    expect(mode.letterPressed()).toBe('free')
  })

  test('Esc frees the letters and drops the hint; a press elsewhere frees them too', () => {
    const { mode } = setup()
    mode.pressed(true)
    mode.letterPressed()
    mode.keyTyped('Escape', true)
    expect(mode.state.hint).toEqual({ kind: 'none' })
    expect(mode.letterPressed()).toBe('free')
    mode.pressed(true)
    mode.pressed(false)
    expect(mode.letterPressed()).toBe('free')
  })

  test('the hold rule itself', () => {
    expect(keyWhileHeld(holdAfterPagePress(1000), 1000 + KEY_HOLD_MS - 1).suppress).toBe(true)
    expect(keyWhileHeld(holdAfterPagePress(0), KEY_HOLD_MS)).toEqual({ suppress: false, hold: KEYS_FREE })
    expect(keyWhileHeld(KEYS_FREE, 5)).toEqual({ suppress: false, hold: KEYS_FREE })
  })
})

describe('transitions without a command', () => {
  test('settle keeps a tool that should stay and chooses an object', () => {
    const { mode, log } = setup()
    mode.command('comment', 'key')
    mode.settle('select', { keep: 'comment', select: 'c1' })
    expect(mode.state.tool).toBe('comment')
    mode.settle('select', { select: 'x' })
    expect(mode.state.tool).toBe('select')
    expect(log.selected.slice(-2)).toEqual(['c1', 'x'])
  })

  test('the signature tool needs a ready signature, the stamp tool a chosen stamp', () => {
    const { mode } = setup()
    mode.settle('signature')
    expect(mode.state.tool).toBe('select')
    mode.settle('stamp')
    expect(mode.state.tool).toBe('select')
  })

  test('another document starts over', () => {
    const { mode, views } = setup()
    mode.armSignature(SIGNATURE)
    views.openTable(1)
    mode.reset()
    expect(mode.state).toMatchObject({ tool: 'select', signature: null, panel: { kind: 'none' } })
    expect(views.main).toBe('document')
  })

  test('every change is announced once', () => {
    const { mode } = setup()
    let calls = 0
    mode.subscribe(() => { calls += 1 })
    mode.command('pen', 'pointer')
    expect(calls).toBe(1)
    expect(mode.getVersion()).toBe(1)
  })

  test('every „Mehr“ entry is a command the mode knows', () => {
    for (const command of MORE_COMMANDS) expect(() => setup().mode.command(command, 'pointer')).not.toThrow()
  })
})

describe('an object that arrives (picked, dropped, pasted)', () => {
  const lifted: ModeView = { kind: 'lifted' }, shown: ModeView = { kind: 'document' }
  test('on the document it is set', () => {
    expect(objectArrival(shown, FREE)).toEqual({ kind: 'place' })
  })
  test('while the foil is only lifted, the foil is laid back first and the image set, without a lock', () => {
    expect(objectArrival(lifted, { ...FREE, lifted: true })).toEqual({ kind: 'land' })
  })
  test('other locks stay, lifted or not: a running or failed rebuild says its reason', () => {
    expect(objectArrival(lifted, { ...FREE, lifted: true, pages: 'building' })).toEqual({ kind: 'locked', reason: msg('lock.pageBusy') })
    expect(objectArrival(shown, { ...FREE, pages: 'failed' })).toEqual({ kind: 'locked', reason: msg('lock.pagesFailed') })
  })
  test('the page manager and a document without pages say why nothing is set', () => {
    expect(objectArrival({ kind: 'pages', change: null }, FREE)).toEqual({ kind: 'locked', reason: msg('lock.pagesOpen') })
    expect(objectArrival(shown, { ...FREE, hasPages: false })).toEqual({ kind: 'locked', reason: msg('lock.noPages') })
  })
  test('without a document to set it in, or while one opens, there is nothing to say', () => {
    expect(objectArrival(shown, { ...FREE, document: false })).toEqual({ kind: 'absent' })
    expect(objectArrival(shown, { ...FREE, busy: true })).toEqual({ kind: 'absent' })
  })
})


describe('T39.4: „Formularfeld“ on signed and XFA documents', () => {
  test('the tool is locked with the reason of the one refusal; the other tools stay free', () => {
    const view: ModeView = { kind: 'document' }
    for (const document of [{ signature: 'signed', xfa: false }, { signature: 'unsigned', xfa: true }, { signature: 'pending', xfa: false }, { signature: 'unknown', xfa: false }] as const) {
      const reason = fieldsRefusal(document)!
      const facts = { ...FREE, fieldsRefused: reason }
      expect(availability(view, facts, 'field')).toEqual({ kind: 'locked', reason })
      expect(availability(view, facts, 'rect')).toEqual({ kind: 'available' })
      expect(availability(view, facts)).toEqual({ kind: 'available' })
    }
    expect(availability(view, { ...FREE, fieldsRefused: null }, 'field')).toEqual({ kind: 'available' })
  })

  test('choosing it is refused and says why; the tool stays as it was', () => {
    const reason = fieldsRefusal({ signature: 'signed', xfa: false })!
    const { mode } = setup({ facts: { fieldsRefused: reason } })
    expect(mode.command('field', 'pointer')).toEqual({ kind: 'locked', reason })
    expect(mode.state.tool).toBe('select')
    expect(say(reason)).toBe('Das PDF ist signiert: Ein neues Formularfeld würde die Signatur ungültig machen.')
    expect(say(fieldsRefusal({ signature: 'unsigned', xfa: true })!)).toBe('Das ist ein XFA-Formular: Neue Formularfelder würden darin nicht wirken.')
    expect(fieldsRefusal({ signature: 'unsigned', xfa: false })).toBeNull()
  })

  test('until the signature check has answered „not signed“, no field may be added (Review Codex 9)', () => {
    expect(say(fieldsRefusal({ signature: 'pending', xfa: false })!)).toBe('Das PDF wird noch auf eine Signatur geprüft. Formularfelder gehen gleich.')
    expect(say(fieldsRefusal({ signature: 'unknown', xfa: false })!)).toBe('Ob das PDF signiert ist, ließ sich nicht prüfen: Neue Formularfelder bleiben deshalb gesperrt.')
  })
})
