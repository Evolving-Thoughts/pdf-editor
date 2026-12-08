import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Icon } from './Icon'
import type { PdfHandle } from '../core/pdf/loadPdf'
import {
  visibleFragments,
  searchDocument,
  type SearchGroup,
  type SearchHit,
  type SearchFragment,
} from '../core/search'
import { isTextbox, type Overlay } from '../core/model'
import { resolvedOverlayClips } from '../core/overlayClipping'
import type { DocumentPage } from '../core/pages'
import { TEXT_LINE_HEIGHT } from '../core/textLayout'
import { FONT_CSS } from './fontStacks'
import { LockableButton } from './Lockable'
import { t, type Text } from '../i18n'
import type { Redaction } from '../core/redactions'
import { redactionMarks, type RedactionTarget } from '../core/textRedaction'
import { pageGlyphs } from '../core/textCover'
import { browserStorage } from './recentTool'
import { loadWholeWords, saveWholeWords } from './searchPreference'
import { textOf } from '../core/textCache'
import { KEY_ORDER, useKeys } from './keyRouter'

// Browser font measurement follows the editor fonts. PDF substring advances
// are font-measured estimates (PDF.js does not expose individual glyph advances).
function overlayGroups(
  overlays: Overlay[],
  sizes: { width: number; height: number }[],
  pages: readonly DocumentPage[],
): SearchGroup[] {
  const context = document.createElement('canvas').getContext('2d')
  return overlays.filter(isTextbox).flatMap((box) => {
    const pageIndex = pages.findIndex((page) => page.id === box.pageId)
    const size = sizes[pageIndex]
    if (!size || !context) return []
    context.font = `${box.italic ? 'italic' : 'normal'} ${box.bold ? 'bold' : 'normal'} ${box.fontSize}px ${FONT_CSS[box.font]}`
    const angle = ((box.rotation ?? 0) * Math.PI) / 180,
      cos = Math.cos(angle),
      sin = Math.sin(angle)
    const point = (x: number, y: number) => ({
      x: box.x + cos * x - sin * y,
      y: size.height - box.y + sin * x + cos * y,
    })
    const fragments: SearchFragment[] = box.text
      .split('\n')
      .map((text, line) => {
        const width = context.measureText(text).width,
          top = line * box.fontSize * TEXT_LINE_HEIGHT - box.fontSize * 0.85,
          bottom = top + box.fontSize
        const advances =
          width > 0
            ? Array.from(
                { length: text.length + 1 },
                (_, i) => context.measureText(text.slice(0, i)).width / width,
              )
            : undefined
        return {
          text,
          breakAfter: true,
          advances,
          quad: [
            point(0, top),
            point(width, top),
            point(width, bottom),
            point(0, bottom),
          ],
        }
      })
    // Fully outside a cropped page/clip contributes no hidden text to search.
    const clips = resolvedOverlayClips(box).map((p) =>
      p.map((v) => ({ x: v.x, y: size.height - v.y })),
    )
    return [
      {
        pageIndex,
        fragments: visibleFragments(fragments, size, clips),
        textbox: true,
      },
    ]
  })
}

export function SearchWindow({
  pdf,
  overlays,
  pages,
  onClose,
  onHits,
  onJump,
  marks,
  redactLock,
  onRedact,
}: {
  pdf: PdfHandle
  overlays: Overlay[]
  pages: readonly DocumentPage[]
  onClose: () => void
  onHits: (hits: SearchHit[], active: number) => void
  onJump: (hit: SearchHit) => void
  /** Pending redaction areas: hits they already cover count as marked. */
  marks: readonly Redaction[]
  /** Why hits cannot be marked for redaction right now. */
  redactLock: Text | null
  /** Marks the hits' text for redaction (pending only) as one command; returns how many areas were added. */
  onRedact: (targets: RedactionTarget[]) => number
}) {
  const input = useRef<HTMLInputElement>(null)
  const windowRef = useRef<HTMLElement>(null)
  const [query, setQuery] = useState('')
  const [index, setIndex] = useState(0)
  const [wholeWords, setWholeWords] = useState(() => loadWholeWords(browserStorage()))
  const [data, setData] = useState<{
    pdf: PdfHandle
    groups: SearchGroup[]
    sizes: { width: number; height: number }[]
  } | null>(null)
  const [failure, setFailure] = useState(false)
  // Narrow views (768, phones): one row with the hit navigation; „Nur ganze Wörter“ and „schwärzen“ open below it (T26.8).
  const [more, setMore] = useState(false)
  const moreId = useId()
  useEffect(() => {
    let cancelled = false
    async function indexPages() {
      const groups: SearchGroup[] = [],
        sizes: { width: number; height: number }[] = []
      // Sequential indexing avoids launching a worker request for every page at once.
      for (let page = 1; page <= pdf.pageCount; page++) {
        if (cancelled) return
        const text = await textOf(pdf).text(page - 1)
        sizes.push(text.size)
        groups.push({ pageIndex: page - 1, fragments: text.visible })
      }
      if (!cancelled) {
        setData({ pdf, groups, sizes })
        setFailure(false)
      }
    }
    void indexPages().catch(() => {
      if (!cancelled) setFailure(true)
    })
    return () => {
      cancelled = true
    }
  }, [pdf])
  const ready = data?.pdf === pdf
  const hits = useMemo(
    () =>
      ready
        ? searchDocument(
            [...data.groups, ...overlayGroups(overlays, data.sizes, pages)],
            query,
            { wholeWords },
          )
        : [],
    [ready, data, overlays, pages, query, wholeWords],
  )
  const active = hits.length ? Math.min(index, hits.length - 1) : 0
  // Pages without any text are mostly scans: the search cannot see into the picture.
  const blankPages = ready ? data.groups.filter(group => !group.fragments.some(fragment => fragment.text.trim())).length : 0
  const nothingFound = ready && !!query.trim() && !hits.length
  const [marked, setMarked] = useState<{ query: string; count: number } | null>(null)
  // Hits cover whole words: an area that would cut a word or number group grows over it.
  const glyphs = useMemo(() => ready ? data.groups.map(group => pageGlyphs(group.fragments, data.sizes[group.pageIndex])) : [], [ready, data])
  const target = (hit: SearchHit): RedactionTarget[] => {
    const page = pages[hit.pageIndex], size = data?.sizes[hit.pageIndex]
    return page && size ? [{ pageId: page.id, size, polygons: hit.polygons, glyphs: glyphs[hit.pageIndex] }] : []
  }
  // Text on the foil is not the PDF's: its hit geometry is a font estimate and the box can still move, so it is left out.
  const textHits = hits.filter(hit => !hit.textbox)
  const open = textHits.filter(hit => redactionMarks(marks, target(hit), 'black').length > 0)
  const inTextboxes = hits.length - textHits.length
  const inWords = open.filter(hit => hit.inWord).length
  const activeHit = hits[active] as SearchHit | undefined
  const thisLock: Text | null = redactLock ?? (activeHit?.textbox
    ? t.app.search.inTextbox
    : activeHit && !open.includes(activeHit) ? t.app.search.alreadyMarked : null)
  const allLock: Text | null = redactLock ?? (open.length ? null
    : textHits.length ? t.app.search.allMarked : t.app.search.onlyTextboxes)
  const redact = (chosen: SearchHit[]) => {
    const added = onRedact(chosen.flatMap(target))
    if (added) setMarked({ query, count: added })
  }
  const move = (delta: number) =>
    setIndex((current) =>
      hits.length
        ? (Math.min(current, hits.length - 1) + delta + hits.length) %
          hits.length
        : 0,
    )
  const jumpHit = useRef<SearchHit | undefined>(undefined)
  const jumpedTo = useRef<string | null>(null)
  useEffect(() => {
    onHits(hits, active)
  }, [hits, active, onHits])
  // Edits elsewhere recompute the hits: the marks follow, the view only moves
  // for a new query or another hit.
  useEffect(() => {
    jumpHit.current = hits[active]
    const target = hits[active] ? `${active}:${query}` : null
    if (target !== null && target !== jumpedTo.current) onJump(hits[active])
    jumpedTo.current = target
  }, [hits, active, query, onJump])
  // A new observer reports once, so another zoom also brings the hit back.
  useEffect(() => {
    const parent = windowRef.current?.parentElement
    if (!parent) return
    const observer = new ResizeObserver(() => {
      if (jumpHit.current) onJump(jumpHit.current)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [onJump])
  // Docked under the pages (T26.8): the pages end above it, so it covers no line, no note and no hit.
  useEffect(() => {
    const element = windowRef.current, parent = element?.parentElement
    if (!element || !parent) return
    const observer = new ResizeObserver(() => parent.style.setProperty('--search-h', `${element.offsetHeight}px`))
    observer.observe(element)
    return () => { observer.disconnect(); parent.style.removeProperty('--search-h') }
  }, [])
  useEffect(() => {
    input.current?.focus()
  }, [])
  useKeys('early', KEY_ORDER.search, (event, owner) => {
      if (owner.kind === 'dialog') return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        input.current?.focus()
        input.current?.select()
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopImmediatePropagation()
        onClose()
        return 'handled'
      }
  })
  return (
    <section
      ref={windowRef}
      className="search-window"
      aria-label={t.app.search.region}
      data-more={more || undefined}
    >
      <button type="button" className="search-more-toggle" aria-label={t.app.search.moreOptions} aria-expanded={more} aria-controls={moreId}
        onClick={() => setMore(open => !open)}><Icon name="more" /></button>
      <div className="search-query">
        <input
          ref={input}
          aria-label={t.app.search.query}
          placeholder={t.app.search.placeholder}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setIndex(0)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              move(event.shiftKey ? -1 : 1)
            }
          }}
        />
      </div>
      <div className="search-controls">
        <span role="status">
          {failure
            ? t.app.search.failed
            : !ready
              ? t.app.search.loading
              : nothingFound
                ? t.app.search.nothingFound
                : query.trim()
                  ? t.app.search.position(active + 1, hits.length)
                  : t.app.search.enterQuery}
        </span>
        <button
          type="button"
          aria-label={t.app.search.previous}
          disabled={!hits.length}
          onClick={() => move(-1)}
        ><Icon name="arrow-up" /></button>
        <button
          type="button"
          aria-label={t.app.search.next}
          disabled={!hits.length}
          onClick={() => move(1)}
        ><Icon name="arrow-down" /></button>
        <button type="button" aria-label={t.app.search.close} onClick={onClose}><Icon name="close" /></button>
      </div>
      <div className="search-more" id={moreId}>
      <label className="search-whole">
        <input type="checkbox" checked={wholeWords} onChange={event => {
          setWholeWords(event.target.checked)
          saveWholeWords(browserStorage(), event.target.checked)
          setIndex(0)
        }} />
        {t.app.search.wholeWords}
      </label>
      {ready && query.trim() && hits.length > 0 && <div className="search-redact" role="group" aria-label={t.app.search.redactGroup}>
        <LockableButton className="search-redact-one" reason={thisLock} onClick={() => activeHit && redact([activeHit])}>{t.app.search.redactOne}</LockableButton>
        <LockableButton className="search-redact-all" reason={allLock} onClick={() => redact(open)}>{t.app.search.redactAll(open.length)}</LockableButton>
        {inWords > 0 && <p className="search-note search-in-words">{t.app.search.inWords(inWords)}</p>}
        {inTextboxes > 0 && <p className="search-note">{t.app.search.inTextboxes(inTextboxes)}</p>}
      </div>}
      <small>{t.app.search.scope}</small>
      </div>
      {nothingFound && blankPages > 0 && <p className="search-note search-blank">{blankPages === data?.groups.length
        ? t.app.search.noText
        : t.app.search.blankPages(blankPages)}</p>}
      <p className="search-done" role="status">{marked?.query === query ? t.app.search.marked(marked.count) : ''}</p>
    </section>
  )
}
