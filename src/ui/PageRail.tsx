import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { PdfHandle } from '../core/pdf/loadPdf'

const MAX_SCALE = 0.16
const MAX_SHEET_WIDTH = 120
const FALLBACK = { width: 595, height: 842 }
/** A thumbnail waits this long in view before it renders, so fast scrolling past costs nothing. */
const RENDER_DELAY_MS = 150

/** All pages at one fixed scale, so page sizes stay comparable; the current page is marked. */
export function PageRail({ pdf, sizes, pageCount, current, onJump, marks }: {
  pdf: PdfHandle
  sizes: readonly { width: number; height: number }[] | null
  pageCount: number
  current: number
  onJump: (index: number) => void
  /** Pages with something to note („offen“ in Text ändern), by index. */
  marks?: ReadonlyMap<number, string>
}) {
  const listRef = useRef<HTMLOListElement>(null)
  const widest = Math.max(...(sizes ?? [FALLBACK]).map(size => size.width))
  const scale = Math.min(MAX_SCALE, MAX_SHEET_WIDTH / widest)
  const [focusIndex, setFocusIndex] = useState<number | null>(null)
  const tabIndexPage = Math.min(focusIndex ?? current, pageCount - 1)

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
    const next = Math.max(0, Math.min(pageCount - 1, tabIndexPage + step))
    setFocusIndex(next)
    listRef.current?.querySelector<HTMLElement>(`[data-rail-index="${next}"] button`)?.focus()
  }

  return (
    <nav className="page-rail" aria-label="Seiten">
      <h2>{pageCount} {pageCount === 1 ? 'Seite' : 'Seiten'}</h2>
      <ol ref={listRef} onKeyDown={onKeyDown} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusIndex(null) }}>
        {Array.from({ length: pageCount }, (_, index) => {
          const size = sizes?.[index] ?? FALLBACK
          return (
            <li key={index} data-rail-index={index}>
              <button type="button" className="rail-page" aria-label={`Seite ${index + 1}`} aria-description={marks?.get(index)}
                aria-current={index === current ? 'page' : undefined} tabIndex={index === tabIndexPage ? 0 : -1}
                onFocus={() => setFocusIndex(index)} onClick={() => onJump(index)}>
                <RailSheet pdf={pdf} index={index} width={size.width * scale} height={size.height * scale} scale={scale} />
                <span aria-hidden="true">{index + 1}</span>
                {marks?.has(index) && <span className="rail-mark" aria-hidden="true">{marks.get(index)}</span>}
              </button>
            </li>
          )
        })}
      </ol>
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
    const observer = new IntersectionObserver(([entry]) => {
      window.clearTimeout(timer)
      if (entry.isIntersecting) timer = window.setTimeout(() => setShow(true), RENDER_DELAY_MS)
      else setShow(false)
    }, { root: element.closest('ol'), rootMargin: '150px 0px' })
    observer.observe(element)
    return () => { window.clearTimeout(timer); observer.disconnect() }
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
