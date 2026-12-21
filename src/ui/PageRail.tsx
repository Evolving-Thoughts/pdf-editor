import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { t } from '../i18n'
import { Icon } from './Icon'
import { watchNear } from './nearView'
import { railPageName, type PageMark } from './pageMarks'
import { tapped, useLockHint } from './useLockHint'

/** What the rail notes at a page: its edits, paragraphs „Text ändern“ must leave alone, an open change. */
export interface RailNote {
  edits?: number
  /** The lock: redacted, or paragraphs „Text ändern“ must leave alone; a word (or only a sign) under the thumbnail, the sentence in the tooltip (T26.12, T27.6). */
  mark?: PageMark
  open?: boolean
  /** How far down the page its edits and open changes lie (0 top, 1 bottom): marks beside the thumbnail (T25.3). */
  places?: readonly number[]
  openPlaces?: readonly number[]
}
/** The page's notes in one sentence for screen readers and the tooltip. */
const railNoteText = (note: RailNote | undefined) =>
  note ? [note.edits ? t.common.edits(note.edits) : '', note.mark?.text ?? '', note.open ? t.pages.rail.openChange : ''].filter(Boolean).join(' · ') : ''

const MAX_SCALE = 0.16
const MAX_SHEET_WIDTH = 120
const FALLBACK = { width: 595, height: 842 }
/** A thumbnail waits this long in view before it renders, so fast scrolling past costs nothing. */
const RENDER_DELAY_MS = 150

/** All pages at one fixed scale, so page sizes stay comparable; the current page is marked. */
export function PageRail({ pdf, sizes, pageCount, current, onJump, notes }: {
  pdf: PdfHandle
  sizes: readonly { width: number; height: number }[] | null
  pageCount: number
  current: number
  onJump: (index: number) => void
  /** Pages with something to note, by index. */
  notes?: ReadonlyMap<number, RailNote>
}) {
  const listRef = useRef<HTMLOListElement>(null)
  // The lock's sentence is its tooltip; a finger cannot hover, so a tap says it (T28.4).
  const lockHint = useLockHint()
  const widest = Math.max(...(sizes ?? [FALLBACK]).map(size => size.width))
  const scale = Math.min(MAX_SCALE, MAX_SHEET_WIDTH / widest)
  // The tab stop follows the visible page; a page reached by arrow keys keeps it only while that page is still the one in view
  // (a click, a jump or scrolling moves it on, T24.7).
  const [focused, setFocused] = useState<{ index: number; seen: number } | null>(null)
  const tabIndexPage = Math.min(focused && focused.seen === current ? focused.index : current, pageCount - 1)

  useEffect(() => {
    const list = listRef.current
    const item = list?.querySelector<HTMLElement>(`[data-rail-index="${current}"]`)
    if (!list || !item) return
    const top = item.offsetTop - list.offsetTop, bottom = top + item.offsetHeight
    if (top < list.scrollTop) list.scrollTop = top - 8
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight + 8
  }, [current])

  const onKeyDown = (event: KeyboardEvent<HTMLOListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -pageCount, End: pageCount }[event.key]
    if (step === undefined) return
    event.preventDefault()
    const from = Number((event.target as HTMLElement).closest<HTMLElement>('[data-rail-index]')?.dataset.railIndex ?? tabIndexPage)
    const next = Math.max(0, Math.min(pageCount - 1, from + step))
    setFocused({ index: next, seen: current })
    listRef.current?.querySelector<HTMLElement>(`[data-rail-index="${next}"] button`)?.focus()
  }

  return (
    <nav className="page-rail" aria-label={t.pages.rail.label}>
      <h2>{t.common.pages(pageCount)}</h2>
      <ol ref={listRef} onKeyDown={onKeyDown} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocused(null) }}>
        {Array.from({ length: pageCount }, (_, index) => {
          const size = sizes?.[index] ?? FALLBACK, note = notes?.get(index), said = railNoteText(note)
          return (
            <li key={index} data-rail-index={index}>
              <button type="button" className="rail-page" aria-label={railPageName(index + 1, note?.mark)} aria-description={said || undefined} data-tip={said || undefined}
                aria-current={index === current ? 'page' : undefined} tabIndex={index === tabIndexPage ? 0 : -1}
                onFocus={() => setFocused({ index, seen: current })} onClick={event => {
                  setFocused(null)
                  onJump(index)
                  if (note?.mark && tapped(event)) lockHint.show(event.currentTarget, note.mark.text)
                }}>
                <span className="rail-frame">
                  <RailSheet pdf={pdf} index={index} width={size.width * scale} height={size.height * scale} scale={scale} />
                  {/* Where on the page the edits lie, beside the thumbnail instead of on it. */}
                  {(!!note?.places?.length || !!note?.openPlaces?.length) && <span className="rail-places" aria-hidden="true">
                    {note.places?.map(at => <i key={`e${at}`} style={{ top: `${at * 100}%` }} />)}
                    {note.openPlaces?.map(at => <i key={`o${at}`} data-open style={{ top: `${at * 100}%` }} />)}
                  </span>}
                </span>
                <span className="rail-label" aria-hidden="true">
                  {note?.mark && <span className="rail-lock" data-mark={note.mark.word ?? 'sign'} data-tip={note.mark.word === null ? note.mark.text : undefined}><Icon name="lock" size={12} />{note.mark.word && <span className="rail-lock-word">{note.mark.word}</span>}</span>}
                  <span className="rail-number">{index + 1}</span>
                  {note?.open && <span className="rail-mark">{t.pages.rail.open}</span>}
                  {!!note?.edits && <span className="rail-edits">{note.edits}</span>}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
      {lockHint.region}
    </nav>
  )
}

function RailSheet({ pdf, index, width, height, scale }: { pdf: PdfHandle; index: number; width: number; height: number; scale: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [show, setShow] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    let timer = 0
    const stop = watchNear(element, element.closest('ol'), '150px 0px', near => {
      window.clearTimeout(timer)
      if (near) timer = window.setTimeout(() => setShow(true), RENDER_DELAY_MS)
      else setShow(false)
    })
    return () => { window.clearTimeout(timer); stop() }
  }, [])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!show || !canvas) return
    const controller = new AbortController()
    pdf.renderPage(index + 1, canvas, scale, controller.signal).catch(() => { /* A missing thumbnail is not an error worth showing. */ })
    return () => controller.abort()
  }, [show, pdf, index, scale])
  return (
    <span ref={ref} className="rail-sheet" style={{ width, height }}>
      {show && <canvas ref={canvasRef} />}
    </span>
  )
}
