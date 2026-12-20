// Strg+C, Strg+X and Strg+V (T36): our objects, pictures, PDFs and text at the paste spot, and the page flows' reports
// while the page manager is closed (a pasted PDF). Everything else keeps the browser's own copy and paste.
import { useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import { fileUse, ObjectClipboard, pastedText, pasteSpot, PasteSteps, pdfGap, type PageAt } from '../core/clipboard'
import type { ObjectArrival, Tool } from '../core/editorMode'
import { isLifted } from '../core/foilLift'
import { pdfLanding, whenLanded, type InOrder } from '../core/images/arrivals'
import { keyOwner, type KeyOwner } from '../core/keyOwner'
import { lockReason } from '../core/locks'
import { isTextbox, type StrokePoint } from '../core/model'
import type { ActionResult } from '../core/objectActions'
import type { PagesOutcome, PagesScreen } from '../core/pagesSession'
import { pageSize } from '../core/pages'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { Made, PlaceTool } from '../core/placing'
import { selectedIds, type Selection } from '../core/selection'
import type { TextStyle } from '../core/textboxes'
import { screenToPagePoint, visibleArea, visibleCenter } from '../core/viewport'
import type { Workspace } from '../core/workspace'
import { errorText, say, t, type Msg } from '../i18n'
import { focusFacts, pressOf } from './focusPlace'
import type { HeldSelection } from './objectFocus'
import { saidOf } from './pagesFlow'

export interface ClipboardScreen {
  workspace: Workspace<HeldSelection>
  pdf: PdfHandle | null
  tool: Tool
  zoom: number
  selection: Selection
  textStyle: TextStyle
  pageManagerOpen: boolean
  sourceTextOpen: boolean
  busy: boolean
  pageBusy: boolean
  fieldsRefused(): Msg | null
  /** Pictures and pasted PDFs arrive one after another, so two quick ones are both set, in order. */
  arrivalOrder: InOrder
  working(): boolean
  pageElement(index: number): HTMLElement | null
  scrollerBox(): HTMLElement | null
  visiblePageIndex(): number
  place(tool: PlaceTool, what: { made: Made }): ActionResult
  settle(result: ActionResult, via?: 'key'): void
  onImportImage(file: File, targetPage?: number, dropPoint?: { x: number; y: number }, among?: boolean): Promise<void>
  /** The first page a pasted PDF brought, shown once the pages are drawn. */
  revealPage: RefObject<string | null>
  setError(text: string | null): void
  setNotice(text: string | null): void
  addProblem(text: string): void
}

export function useClipboard(inputs: ClipboardScreen) {
  const { workspace, pdf, tool, zoom, selection, textStyle, pageManagerOpen, sourceTextOpen, busy, pageBusy, fieldsRefused, arrivalOrder, working,
    pageElement, scrollerBox, visiblePageIndex, place, settle, onImportImage, revealPage: revealPageRef, setError, setNotice, addProblem } = inputs
  const { store, session, views, mode, lift, pagesSession, objects } = workspace
  /** What Strg+C or Strg+X took (T36): in this tab's memory only, across documents. */
  const objectClipboard = useMemo(() => new ObjectClipboard(), [])
  /** Pastes onto the same point step aside. */
  const pasteSteps = useMemo(() => new PasteSteps(), [])
  /** The mouse over the window (client point; null once it left or for touch) and the spot last chosen on free paper. */
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const chosenSpotRef = useRef<{ pageId: string; point: StrokePoint; sameDocument: () => boolean } | null>(null)
  /** The pasted PDF being inserted, named in its problem. */
  const pdfPasteRef = useRef<string | null>(null)

  /** The page and page point under a client point, if it lies on a page. */
  const pageAt = (x: number, y: number): PageAt | null => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pages .page[data-page-index]')
    const pageIndex = element ? Number(element.dataset.pageIndex) : -1
    const page = store.state.pages?.[pageIndex], rect = pageElement(pageIndex)?.getBoundingClientRect()
    if (!page || !rect) return null
    return { pageIndex, point: screenToPagePoint(x - rect.left, y - rect.top, pageSize(page).height, zoom) }
  }

  /** Where a paste goes (T36): under the mouse, else the spot chosen last, else the middle of what is seen of the page in view. */
  const currentPasteSpot = () => {
    const pages = store.state.pages ?? []
    const index = visiblePageIndex(), page = pages[index]
    const rect = pageElement(index)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const size = page ? pageSize(page) : { width: 0, height: 0 }
    const middle = rect && view && visibleArea(rect, view) > 0 ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 }
    const pointer = pointerRef.current ? pageAt(pointerRef.current.x, pointerRef.current.y) : null
    const chosen = chosenSpotRef.current
    return pasteSpot(pointer, chosen && { pageId: chosen.pageId, point: chosen.point, sameDocument: chosen.sameDocument() }, pages.map(item => item.id), { pageIndex: index, point: middle })
  }

  /** Pasted files in their order: pictures onto the page, PDFs as pages after the page of the spot (with the page manager
   *  open after the page chosen there), the same way as „Seiten einfügen“. Each one that fails says so; the rest come. */
  const pasteFiles = (files: readonly File[], arrival: ObjectArrival) => {
    setError(null)
    const spot = currentPasteSpot()
    const pages = store.state.pages ?? [], target = pages[spot.pageIndex]
    let gap = pdfGap(spot.pageIndex, pageManagerOpen ? { open: true, chosen: views.viewedPage ?? null } : { open: false }, pages.length)
    for (const file of files) {
      const use = fileUse(file)
      if (use === 'none') { addProblem(`${file.name}: ${t.app.main.nothingToPaste}`); continue }
      if (use === 'image') {
        if (arrival.kind === 'locked') { addProblem(`${file.name}: ${say(arrival.reason)}`); continue }
        if (target) void onImportImage(file, spot.pageIndex, pasteSteps.next(target.id, spot.point), true)
        continue
      }
      const watch = session.watch()
      void arrivalOrder.run(async () => {
        // The locks of „Seiten einfügen“, with the state when its turn comes (after an export or a redaction it waited for);
        // a lifted foil is laid back, as for everything that arrives.
        const way = await whenLanded(() => pdfLanding({ sameDocument: watch.sameDocument(), working: working() }, lockReason({
          pages: session.pageView.kind, pendingPageChange: mode.state.pageChange, redactionsPending: (store.state.redactions?.length ?? 0) > 0,
          pagesOpen: false, hasPages: true, lifted: false,
        }, 'managePages')), () => session.whenFree())
        if (way.kind === 'refused') addProblem(`${file.name}: ${say(way.reason)}`)
        if (way.kind !== 'insert') return
        if (isLifted(lift.state)) lift.land()
        const before = store.state.pages?.length ?? 0
        pdfPasteRef.current = file.name
        try {
          if (await pagesSession.insert({ kind: 'file', file }, gap)) gap += (store.state.pages?.length ?? 0) - before
        } finally { pdfPasteRef.current = null }
      })
    }
  }

  const pasteTaken = (owner: KeyOwner) => owner.kind !== 'dialog' && owner.kind !== 'field' && owner.kind !== 'sourceText' && mode.objectArrival().kind !== 'absent'

  /** Strg+V (T36): our objects, files (pictures, PDFs) or text at the paste spot; fields, notes, dialogs, menus, Text ändern
   *  and the table view keep the browser's own paste. */
  const pasteFrom = (event: ClipboardEvent, data: DataTransfer, owner: KeyOwner) => {
    if (!pasteTaken(owner)) return
    const arrival = mode.objectArrival()
    const content = objectClipboard.read(data, Array.from(data.files))
    event.preventDefault()
    setNotice(null)
    // PDFs are pages: they may come with the page manager open; everything else meets the lock first.
    if (content.kind === 'files') { pasteFiles(content.files, arrival); return }
    if (arrival.kind === 'locked') { setError(say(arrival.reason)); return }
    if (content.kind === 'none') { queueMicrotask(() => setNotice(t.app.main.nothingToPaste)); return }
    const spot = currentPasteSpot()
    const page = store.state.pages?.[spot.pageIndex]
    if (!page) return
    const target = { pageId: page.id, page: pageSize(page), centre: pasteSteps.next(page.id, spot.point), fieldsRefused: fieldsRefused() }
    const made = content.kind === 'objects' ? objectClipboard.paste(target) : { kind: 'placed' as const, overlays: [pastedText(content.text, target, textStyle)], left: 0 }
    if (made.kind === 'refused') { setError(say(made.reason)); return }
    if (made.kind === 'bound') { queueMicrotask(() => setNotice(t.app.main.pasteStaysOnPage)); return }
    if (arrival.kind === 'land') lift.land()
    place('paste', { made: { kind: 'overlay', overlays: made.overlays } })
    if (made.left) queueMicrotask(() => setNotice(t.app.main.pasteStaysOnPage))
  }

  /** Strg+C and Strg+X on chosen foil objects (pending areas stay out, as with Duplizieren). Marked text, fields and dialogs
   *  keep the browser's copy; in a chosen textbox's own field a caret alone copies the box. */
  const copied = (owner: KeyOwner, target: Element | null, cut: boolean) => {
    if (owner.kind === 'dialog' || owner.kind === 'sourceText' || sourceTextOpen) return null
    const chosen = selectedIds(selection)
    const field = target instanceof HTMLTextAreaElement && target.closest('.textbox') && target.selectionStart === target.selectionEnd ? target : null
    if (owner.kind === 'field' && (cut || !field || chosen.length !== 1)) return null
    if (owner.kind !== 'object' && owner.kind !== 'field' && !(window.getSelection()?.isCollapsed ?? true)) return null
    if (!chosen.length || objects.layerOf(chosen) !== 'overlay') return null
    return { chosen, items: store.state.overlays.filter(item => chosen.includes(item.id)).map(item => field && isTextbox(item) ? { ...item, text: field.value } : item) }
  }
  const copyFrom = (event: ClipboardEvent, data: DataTransfer, owner: KeyOwner, target: Element | null) => {
    const cut = event.type === 'cut'
    const what = copied(owner, target, cut)
    if (!what) return
    const { chosen, items } = what
    if (cut) {
      // Strg+X deletes: only where Delete may, else the reason (or nothing, where there are no tools at all).
      const answer = mode.availability()
      if (answer.kind !== 'available' || busy || pageBusy) {
        event.preventDefault()
        if (answer.kind === 'locked') setError(say(answer.reason))
        return
      }
    }
    event.preventDefault()
    objectClipboard.copy(items, items[0].pageId, data)
    if (cut) settle(objects.remove(chosen, 'cut'), 'key')
  }

  // The focus decides, as for keys; a key's clipboard event may be sent to the body or a text selection instead.
  const ownerOf = (event: Event) => {
    const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : event.target instanceof Element ? event.target : null
    return { target, owner: keyOwner(focusFacts(target)) }
  }
  const onClipboard = (event: ClipboardEvent) => {
    const data = event.clipboardData
    if (!data || !pdf || event.defaultPrevented) return
    const { target, owner } = ownerOf(event)
    if (event.type === 'paste') pasteFrom(event, data, owner)
    else copyFrom(event, data, owner, target)
  }
  // Safari offers Cmd+C, Cmd+X and Cmd+V outside a text field only when the page says it takes them, in these events
  // (Chromium sends them for its context menu only). Said only where the copy, cut or paste that follows is the app's.
  const offer = (event: Event) => {
    if (!pdf || event.defaultPrevented) return
    const { target, owner } = ownerOf(event)
    if (event.type === 'beforepaste' ? pasteTaken(owner) : copied(owner, target, event.type === 'beforecut')) event.preventDefault()
  }
  // A press on free paper chooses the spot for the next paste (T36).
  const pressed = (event: PointerEvent) => {
    if (!event.isPrimary || event.button !== 0 || pressOf(event, { tool }).kind !== 'paper') return
    const at = pageAt(event.clientX, event.clientY), page = at && store.state.pages?.[at.pageIndex]
    if (at && page) chosenSpotRef.current = { pageId: page.id, point: at.point, sameDocument: session.watch().sameDocument }
  }
  // The listeners stay for the life of the app and call what the last render made.
  const handlers = { onClipboard, offer, pressed }
  const latest = useRef(handlers)
  useEffect(() => { latest.current = handlers })

  useEffect(() => {
    const onClipboard = (event: ClipboardEvent) => latest.current.onClipboard(event)
    const offer = (event: Event) => latest.current.offer(event)
    const kinds = ['copy', 'cut', 'paste'] as const, offers = ['beforecopy', 'beforecut', 'beforepaste'] as const
    for (const kind of kinds) document.addEventListener(kind, onClipboard)
    for (const kind of offers) document.addEventListener(kind, offer)
    return () => {
      for (const kind of kinds) document.removeEventListener(kind, onClipboard)
      for (const kind of offers) document.removeEventListener(kind, offer)
    }
  }, [])

  // Where the mouse is, and the spot last chosen by a press on free paper (T36).
  useEffect(() => {
    const moved = (event: PointerEvent) => { pointerRef.current = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY } }
    const left = (event: PointerEvent) => { if (!event.relatedTarget) pointerRef.current = null }
    const pressed = (event: PointerEvent) => latest.current.pressed(event)
    document.addEventListener('pointermove', moved, true)
    document.addEventListener('pointerdown', pressed, true)
    document.addEventListener('pointerout', left, true)
    return () => {
      document.removeEventListener('pointermove', moved, true)
      document.removeEventListener('pointerdown', pressed, true)
      document.removeEventListener('pointerout', left, true)
    }
  }, [])

  // The page flows report here while the page manager is closed (a pasted PDF, T36); the open manager takes them over.
  const pagesTold = useRef<(outcome: PagesOutcome) => void>(() => undefined)
  useEffect(() => {
    pagesTold.current = outcome => {
      const said = saidOf(outcome)
      if (outcome.kind === 'done' && outcome.what === 'insert') {
        setNotice(said.text)
        revealPageRef.current = outcome.first ?? null
        return
      }
      if (!said.problem) return
      const text = outcome.kind === 'failed' ? errorText(outcome.error, said.text) : said.text
      addProblem(pdfPasteRef.current ? `${pdfPasteRef.current}: ${text}` : text)
    }
  })
  useLayoutEffect(() => {
    if (pageManagerOpen) return
    const screen: PagesScreen = {
      snapshot: () => session.snapshot(),
      download: () => undefined,
      pending: change => mode.pageChange(change),
      told: outcome => pagesTold.current(outcome),
    }
    pagesSession.attach(screen)
    return () => pagesSession.detach(screen)
  }, [mode, pageManagerOpen, pagesSession, session])
}
