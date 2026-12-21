// The pages on screen: the scroller and its pages as the viewport measures them (T29.6), the zoom and its fits, the page in
// view, the room beside the pages, and the ready signature resting on touch. The viewport itself lives in the core.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { pageFrame } from '../core/notePlace'
import { pageSize } from '../core/pages'
import { screenRectOf } from '../core/rects'
import type { SearchHit } from '../core/search'
import { placePageTop } from '../core/steadyScroll'
import { polygonCenter, visibleArea, visibleCenter, type ParagraphRefit, type ScrollerMeasure } from '../core/viewport'
import type { Workspace } from '../core/workspace'
import type { StrokePoint } from '../core/model'
import { PHONE_QUERY, RAIL_YIELDS_QUERY, TOUCH_OR_PHONE_QUERY } from './breakpoints'
import type { HeldSelection } from './objectFocus'
import { useClientWidth } from './useClientWidth'
import { useDocumentState } from './useDocumentState'
import { usePageShift } from './usePageShift'
import { rideContent, scrollSteadily, useSteadyContent } from './useSteadyContent'

/** Touch screens: nothing hovers, so nothing follows a pointer. */
const NO_HOVER = '(hover: none)'

/** The page scroller as the viewport measures it. */
const measureScroller = (scroller: HTMLElement | null): ScrollerMeasure | null => scroller && {
  box: screenRectOf(scroller.getBoundingClientRect()), width: scroller.clientWidth, height: scroller.clientHeight,
  get padding() { const style = getComputedStyle(scroller); return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) },
  left: scroller.scrollLeft, top: scroller.scrollTop,
}

/** Where a page is laid out, a ride that only draws it elsewhere for a moment left out (`rideContent`, T28.2). */
function laidOut(page: HTMLElement) {
  // The ride moves the scroller's children: the page itself or what holds it.
  let rider: HTMLElement = page
  while (rider.parentElement && !rider.parentElement.dataset.leadMotion && rider.parentElement !== document.body) rider = rider.parentElement
  const riding = !!rider.parentElement?.dataset.leadMotion && rider.getAnimations().length > 0
  const box = screenRectOf(page.getBoundingClientRect()), shift = riding ? new DOMMatrixReadOnly(getComputedStyle(rider).transform).m42 : 0
  return shift ? { ...box, top: box.top - shift, bottom: box.bottom - shift } : box
}

/** `ghost`: a ready signature waits for its spot (touch shows it resting where Enter would set it). */
export function usePageGeometry(workspace: Workspace<HeldSelection>, { phone, ghost }: { phone: boolean; ghost: boolean }) {
  const { views, store, session, viewport } = workspace
  const pageManagerOpen = views.main === 'pages', sourceTextOpen = views.main === 'sourceText', tableOpen = views.main === 'table'
  const documentView = !pageManagerOpen && !sourceTextOpen && !tableOpen
  const { pdf, activeDraftId, pagesStale: pageBusy } = session
  const documentPages = store.state.pages
  const [currentPage, setCurrentPage] = useDocumentState(session, 0)
  const [sourcePage, setSourcePage] = useState(0)
  /** The first page a pasted PDF brought, shown once the pages are drawn. */
  const revealPage = useRef<string | null>(null)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const steadyPages = useSteadyContent()
  const [measurePages, pagesWidth] = useClientWidth()
  const [pagesElement, setPagesElement] = useState<HTMLDivElement | null>(null)
  const [sourceScroller, setSourceScroller] = useState<HTMLElement | null>(null)
  const pagesRef = useCallback((element: HTMLDivElement | null) => {
    const steady = steadyPages(element), measured = measurePages(element)
    setPagesElement(element)
    return () => { steady?.(); measured?.(); setPagesElement(null) }
  }, [steadyPages, measurePages])
  // „Text ändern“ shows its page in its own scroller with the same padding, so „Breite“ fits it alike.
  const scrollerBox = useCallback(() => workspaceRef.current?.querySelector<HTMLElement>('.pages, .source-scroller') ?? null, [])
  const pageElement = useCallback((index: number) => scrollerBox()?.querySelector<HTMLElement>(`.page[data-page-index="${index}"]`) ?? null, [scrollerBox])
  // The view onto the pages (T29.6): the zoom and its fit, the reading position, jumps to a place on a page.
  useLayoutEffect(() => viewport.connect({
    scroller: () => measureScroller(scrollerBox()),
    page: index => { const page = pageElement(index); return page?.offsetHeight ? laidOut(page) : null },
    pages: () => Array.from(scrollerBox()?.querySelectorAll<HTMLElement>('.page[data-page-index]') ?? [], page =>
      ({ index: Number(page.dataset.pageIndex), box: laidOut(page) })),
    viewedPage: () => views.viewedPage,
    pageWidths: () => (store.state.pages ?? []).map(page => pageSize(page).width),
    scrollTo: (left, top) => scrollerBox()?.scrollTo({ left, top }),
    scrollSteadily: top => { const scroller = scrollerBox(); if (scroller) scrollSteadily(scroller, top) },
    placeTop: (wanted, now) => {
      const scroller = scrollerBox()
      return scroller ? placePageTop(wanted, now, { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight }).top : 0
    },
    reveal: (index, block) => pageElement(index)?.scrollIntoView({ block }),
    frame: run => { const frame = requestAnimationFrame(run); return () => cancelAnimationFrame(frame) },
  }), [pageElement, scrollerBox, store, viewport, views])
  const zoom = useSyncExternalStore(viewport.subscribe, viewport.getZoom)
  /** The page the reader sees most of (T27.3). */
  const visiblePageIndex = useCallback(() => viewport.pageInView().index, [viewport])
  const onSourcePage = useCallback((index: number) => { views.rememberPage(index); setSourcePage(index) }, [views])

  const jumpToPage = useCallback((index: number) => {
    if (viewport.jumpToPage(index)) setCurrentPage(index)
  }, [setCurrentPage, viewport])
  // The first pasted page is shown once the pages are drawn anew.
  const pagesShown = session.pageView.kind === 'shown'
  useEffect(() => {
    const id = revealPage.current
    const index = id && pagesShown ? documentPages?.findIndex(page => page.id === id) ?? -1 : -1
    if (index < 0) return
    revealPage.current = null
    jumpToPage(index)
  }, [documentPages, jumpToPage, pagesShown])

  /** Touch has no pointer to follow: the ready signature rests faint where Enter would set it, a tap sets it where tapped (T23.6). */
  const [restingGhost, setRestingGhost] = useState<{ index: number; point: StrokePoint } | null>(null)
  const restGhost = useCallback(() => {
    const index = visiblePageIndex(), page = store.state.pages?.[index]
    const rect = pageElement(index)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    if (!page || !rect || !view || visibleArea(rect, view) <= 0) { setRestingGhost(null); return }
    setRestingGhost({ index, point: visibleCenter(rect, view, zoom, pageSize(page).height) })
  }, [pageElement, scrollerBox, store, visiblePageIndex, zoom])
  useEffect(() => {
    if (!ghost || !window.matchMedia(NO_HOVER).matches) return
    const frame = requestAnimationFrame(restGhost)
    return () => { cancelAnimationFrame(frame); setRestingGhost(null) }
  }, [ghost, restGhost])

  const scrollFrame = useRef(0)
  const onPagesScroll = useCallback(() => {
    cancelAnimationFrame(scrollFrame.current)
    scrollFrame.current = requestAnimationFrame(() => {
      setCurrentPage(visiblePageIndex())
      if (ghost && window.matchMedia(NO_HOVER).matches) restGhost()
    })
  }, [ghost, restGhost, setCurrentPage, visiblePageIndex])
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), [])

  // Pages laid out at a new zoom: the reading place held for it goes back to the top of the view.
  useLayoutEffect(() => viewport.drawn(), [viewport, zoom])
  /** Opening the foil panel on a narrow desktop fits the page into the room left, unless it was zoomed in past the width on purpose; closing gives that zoom back. */
  const fitForPanel = useCallback((open: boolean) => viewport.panel(open, () => {
    const panel = document.querySelector<HTMLElement>('.editor-body > .foil-panel')
    if (!panel?.parentElement) return null
    // Below 1024 px the page rail gives its room to the open panel (app.css).
    const rail = panel.parentElement.querySelector<HTMLElement>(':scope > .page-rail')
    const railRoom = rail && window.matchMedia(RAIL_YIELDS_QUERY).matches ? rail.offsetWidth : 0
    return parseFloat(getComputedStyle(panel.parentElement).getPropertyValue('--foil-panel-w')) - panel.offsetWidth - railRoom
  }), [viewport])
  const fitWidth = useCallback(() => viewport.fitWidth(), [viewport])
  // A newly opened document that is wider than the screen (phones) starts fitted to its width, measured from the laid-out
  // scroller before the first page paints at the wrong size. The same document loaded again keeps its fit.
  useLayoutEffect(() => viewport.loaded(pdf ?? null, activeDraftId), [activeDraftId, documentPages, pdf, viewport])

  // Crossing the phone width fits the page again: narrower only shrinks, wider undoes a phone fit.
  useEffect(() => {
    const phone = window.matchMedia(PHONE_QUERY)
    let frame = 0
    const change = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => viewport.phoneChanged(phone.matches))
    }
    phone.addEventListener('change', change)
    return () => { phone.removeEventListener('change', change); cancelAnimationFrame(frame) }
  }, [viewport])

  // A fitted page is fitted again when its room changes (window, panel, rail), in „Text ändern“ too; a zoom set by hand stays (T23.6).
  const refit = useRef(() => {})
  const sourceRefit = useRef<ParagraphRefit | null>(null)
  useLayoutEffect(() => {
    refit.current = () => {
      if (pageManagerOpen || tableOpen) return
      // A paragraph zoomed in „Text ändern“ stays zoomed, fitted to the new width (T26.14).
      viewport.roomChanged(sourceTextOpen ? sourceRefit.current : null)
    }
  })
  // Keyed to whether a document is open, not to its PDF: a changed PDF arriving mid-resize must not drop the pending refit.
  const documentShown = !!pdf
  useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace || !documentShown) return
    let timer = 0, width = workspace.clientWidth
    // Settles first: the panel glides in width, and every zoom step renders the pages again.
    const observer = new ResizeObserver(() => {
      if (workspace.clientWidth === width) return
      width = workspace.clientWidth
      clearTimeout(timer)
      timer = window.setTimeout(() => refit.current(), 160)
    })
    observer.observe(workspace)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [documentShown])

  /** A search hit into view, clear of the search window. */
  const showHit = useCallback((hit: SearchHit) => {
    if (!hit.polygons[0]?.length) return
    const panel = workspaceRef.current?.querySelector<HTMLElement>('.search-window')?.getBoundingClientRect()
    viewport.showPoint(hit.pageIndex, polygonCenter(hit.polygons[0]), { panel: panel && screenRectOf(panel), start: 'now' })
  }, [viewport])

  // Before the first frame where possible: back from Text ändern the page stands where that view left it (T26.9).
  useLayoutEffect(() => {
    const index = views.returnPage
    if (index === null || pageManagerOpen || sourceTextOpen || tableOpen || pageBusy || !pdf) return
    // Back from „Text ändern“ after its page rode up under the head: the page stands where it was before opening and rides
    // there from where „Text ändern“ showed it (T28.2), once.
    const handed = views.handedTop
    let ride = handed.kind === 'at' ? handed.from : undefined
    return viewport.returnTo(index, handed, () => {
      const scroller = scrollerBox(), page = pageElement(index), at = page && laidOut(page).top
      if (ride !== undefined && scroller && at != null) rideContent(scroller, ride - at)
      ride = undefined
      views.returned()
    })
  }, [pageManagerOpen, sourceTextOpen, tableOpen, pageBusy, pdf, viewport, views, scrollerBox, pageElement])

  const widestPage = documentPages?.length ? Math.max(...documentPages.map(page => pageSize(page).width)) * zoom : 0
  useLayoutEffect(() => {
    setSourceScroller(sourceTextOpen ? workspaceRef.current?.querySelector<HTMLElement>('.source-scroller') ?? null : null)
  }, [sourceTextOpen, activeDraftId])
  const pageShift = usePageShift(workspaceRef, documentView ? pagesElement : sourceScroller, widestPage, (sourceTextOpen || (documentView && !pageBusy)) && !phone)
  const touchNotes = window.matchMedia(TOUCH_OR_PHONE_QUERY).matches
  /** Where a page's notes go (`notes`: how many with text it has) and the column for its labels, in the room the pages have now. */
  const frameOf = (page: { width: number; height: number }, notes: number) => pageFrame(page, { zoom, width: pagesWidth, shift: pageShift }, notes, touchNotes)

  return {
    workspaceRef, pagesRef, scrollerBox, pageElement, zoom, visiblePageIndex, currentPage, sourcePage, onSourcePage, jumpToPage,
    revealPage, restingGhost, onPagesScroll, fitForPanel, fitWidth, sourceRefit, showHit, frameOf,
  }
}

export type PageGeometry = ReturnType<typeof usePageGeometry>
