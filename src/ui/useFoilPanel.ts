// „Auf der Folie“ from the screen: the list of edits and the ways from it to the page, the panel (or the phone's sheet) open or
// closed, and lifting the foil off the original (T26.13). The rules for entries live in `core/foil.ts`, lifting in `core/foilLift.ts`.
import { useCallback, useEffect, useMemo, useState, type RefObject } from 'react'
import { focusGoalOf } from '../core/focusGoal'
import { foilEntryOf, foilItems, foilJump, foilRemoves, inkBoundsOn, type FoilField, type FoilItem } from '../core/foil'
import { isLifted } from '../core/foilLift'
import { pageSize } from '../core/pages'
import { redactedPageItems } from '../core/redactionImpact'
import { chosenFoilKeys } from '../core/selection'
import { pageToText } from '../core/viewport'
import type { Workspace } from '../core/workspace'
import { sayText, t } from '../i18n'
import { isPhoneLayout } from './device'
import { focusLiftAgain, focusOn } from './focusGoal'
import { foilPanelOpen, initialFoilPanel, PHONE_WIDTH, saveFoilPanel, type FoilPanelChoice } from './foilPanelPreference'
import type { HeldSelection } from './objectFocus'
import { browserStorage } from './recentTool'
import type { EditorSelection } from './useSelection'

const NO_KEYS: ReadonlySet<string> = new Set()

function removeLabel(item: FoilItem): string | null {
  if (item.kind === 'comment') return t.app.main.removeComment(item.number ?? 0)
  // „Zeichnung löschen“ is the drawing bar's button for all drawings; the panel removes this one (T28.3).
  if (item.kind === 'ink') return t.app.main.removeDrawing
  if (item.target.type === 'overlay' || item.target.type === 'redaction') return t.app.main.removeNamed(sayText(item.title))
  return null
}

interface FoilScreen {
  phone: boolean
  selected: Pick<EditorSelection, 'selection' | 'settle' | 'choose'>
  /** The form fields the document brings, once read. */
  fields: readonly FoilField[] | undefined
  /** Fits the page into the room the panel leaves (or gives the zoom back). */
  fitForPanel: (open: boolean) => void
  /** The panel's switch, or the counter that opens the phone's sheet: the focus comes back to it. */
  button: RefObject<HTMLButtonElement | null>
}

export function useFoilPanel(workspace: Workspace<HeldSelection>, { phone, selected, fields, fitForPanel, button }: FoilScreen) {
  const { store, session, views, mode, lift, viewport, objects, sourceText } = workspace
  const { selection, settle, choose } = selected
  const lifted = isLifted(lift.state)
  const [choice, setChoice] = useState<FoilPanelChoice>(() =>
    ({ open: initialFoilPanel(browserStorage(), window.innerWidth), phone: isPhoneLayout() }))
  // Crossing the phone width starts the panel over: a sheet starts closed, a desktop panel as remembered.
  const open = foilPanelOpen(choice, phone, browserStorage(), window.innerWidth)
  const { overlays, pages, redactions, formValues } = store.state
  const items = useMemo(() => foilItems({ overlays, pages, redactions, formValues }, fields), [overlays, pages, redactions, formValues, fields])
  const redacted = useMemo(() => redactedPageItems(pages ?? []), [pages])
  /** Every entry whose edit is chosen on the page: one, or all of a group (T27.7). */
  const chosenKeys = useMemo(() => chosenFoilKeys(items, selection), [items, selection])
  const withFoil = useMemo(() => new Set(items.map(item => item.pageIndex)), [items])

  /** Selects what the page can select and brings its place into view. It reads the pages and zoom as they are now,
   *  so it can go on after Text ändern has ended. */
  const showItem = useCallback((item: FoilItem) => {
    lift.land()
    const page = store.state.pages?.[item.pageIndex]
    if (!page) return
    const { select, drawing, what } = foilJump(item)
    mode.settle('select', { keep: item.kind === 'comment' ? 'comment' : undefined, ...(drawing ? {} : { select }) })
    if (drawing) choose(drawing)
    // The focus goes along to the object, so the arrow keys move it (T28.1); a comment opens its note. On a phone the sheet goes
    // first: its scrim lies over the object.
    if (isPhoneLayout()) setChoice({ open: false, phone: true })
    focusOn(focusGoalOf({ kind: 'jumped', what, id: select, pageIndex: item.pageIndex }, store.state.overlays))
    viewport.showPoint(item.pageIndex, pageToText(item.at, pageSize(page).height))
  }, [choose, lift, mode, store, viewport])
  /** From the foil list to the edit; from Text ändern only once it has ended. */
  const jumpToItem = useCallback((item: FoilItem) => {
    if (item.target.type === 'draft') { sourceText.openDraft(item.target.key); return }
    if (item.kind === 'watermark' && views.main !== 'sourceText') { lift.land(); views.openDialog('watermark', item.pageIndex); return }
    if (views.main !== 'sourceText') { showItem(item); return }
    void sourceText.finish().then(left => { if (left && views.main !== 'sourceText') showItem(item) })
  }, [lift, showItem, sourceText, views])
  /** „Kommentar #2 zeigen“ from Text ändern (which has ended): the edit selected in the document, a comment with its note open and its pin focused. */
  const showEdit = useCallback((id: string) => {
    const item = foilEntryOf(items, id)
    if (!item) return
    jumpToItem(item)
    if (item.kind !== 'comment') return
    // The pin comes with its page, which waits for the PDF worker after the view switch.
    focusOn({ kind: 'object', id })
  }, [items, jumpToItem])
  const removeItem = useCallback((item: FoilItem) => {
    if (lift.state.kind !== 'laid') return
    const ids = foilRemoves(item)
    if (ids) settle(objects.remove(ids, 'foilPanel'), 'list')
  }, [lift, objects, settle])
  const toggle = useCallback((open: boolean) => {
    setChoice({ open, phone: isPhoneLayout() })
    if (!isPhoneLayout()) fitForPanel(open)
    if (window.innerWidth > PHONE_WIDTH) saveFoilPanel(browserStorage(), open)
    // A phone sheet takes the focus while open and gives it back to its counter.
    else focusOn(open ? { kind: 'foilSheet' } : button.current)
  }, [button, fitForPanel])
  /** Puts the phone's open sheet away; true when there was one. */
  const closeSheet = useCallback(() => {
    if (!phone || !open) return false
    setChoice({ open: false, phone: true })
    return true
  }, [open, phone])
  const toggleLift = useCallback(() => {
    if (lift.state.kind !== 'laid') { lift.land(); return }
    mode.settle('select', { select: null })
    window.getSelection()?.removeAllRanges()
    lift.lift(store.state.pages, session.original)
    // A phone sheet would hide the original and the way back (T25.4): it closes. On every width the banner takes the focus (T26.13).
    closeSheet()
    focusOn(focusGoalOf({ kind: 'lifted' }, []))
  }, [closeSheet, lift, mode, session, store])
  /** „Folie wieder auflegen“ in the banner: the banner goes, the focus goes back to the foil's switch or counter. */
  const landFromBanner = useCallback(() => {
    lift.land()
    focusLiftAgain(button.current)
  }, [button, lift])
  useEffect(() => () => lift.reset(), [lift])

  const liftState = lift.state
  /** The page of the original under a page, while the foil is lifted off it. */
  const originalOf = (pageId: string) => liftState.kind === 'lifted' && liftState.original?.pageNumber.has(pageId)
    ? { pdf: liftState.original.handle, pageNumber: liftState.original.pageNumber.get(pageId)! } : undefined

  return {
    items, open, lifted, liftState, toggle, toggleLift, landFromBanner, jumpToItem, showEdit, closeSheet, originalOf,
    /** The page has edits on the foil: its corner lifts the foil. */
    onPage: (pageIndex: number) => withFoil.has(pageIndex),
    inkBounds: (pageIndex: number) => inkBoundsOn(items, pageIndex),
    /** The panel beside the document. */
    documentPanel: { items, open, onOpenChange: toggle, chosenKeys, lifted, onLift: toggleLift, onJump: jumpToItem, removeLabel, onRemove: removeItem, redacted },
    /** The panel beside „Text ändern“: its unchecked paragraphs first, they can be discarded there; the foil cannot be lifted. */
    sourcePanel: {
      items: [...sourceText.foilItems(), ...items], open, onOpenChange: toggle, chosenKeys: NO_KEYS, lifted: false, onJump: jumpToItem,
      removeLabel: (item: FoilItem) => (item.target.type === 'draft' ? t.app.main.discardDraft(sayText(item.detail)) : null),
      onRemove: (item: FoilItem) => { if (item.target.type === 'draft') sourceText.discard(item.target.key) },
    },
  }
}
