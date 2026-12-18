import { useEffect, useId, useRef, useState } from 'react'
import { Icon } from './Icon'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { SearchSession, SearchSource } from '../core/searchSession'
import type { SearchHit } from '../core/search'
import { LockableButton } from './Lockable'
import { t, type Text } from '../i18n'
import type { RedactionTarget } from '../core/textRedaction'
import { textOf } from '../core/textCache'
import { KEY_ORDER, useKeys } from './keyRouter'
import type { WordKeep } from '../core/initials'
import { WordKeepChoice } from './WordKeepChoice'

/** The text of a loaded PDF as the search reads it: one source per PDF, so its index stays when the window opens again. */
const sources = new WeakMap<PdfHandle, SearchSource>()
function sourceOf(pdf: PdfHandle): SearchSource {
  let source = sources.get(pdf)
  if (!source) sources.set(pdf, source = { pageCount: pdf.pageCount, text: page => textOf(pdf).text(page) })
  return source
}

export function SearchWindow({
  pdf,
  session,
  onClose,
  onJump,
  redactLock,
  onRedact,
  wordKeep = 'whole',
  onWordKeep,
}: {
  pdf: PdfHandle
  /** What it draws: the search of the shown document (T34.4). */
  session: SearchSession
  onClose: () => void
  onJump: (hit: SearchHit) => void
  /** Why hits cannot be marked for redaction right now. */
  redactLock: Text | null
  /** Marks the hits' text for redaction (pending only) as one command; returns how many areas were added. */
  onRedact: (targets: RedactionTarget[]) => number
  /** Whether hits are redacted whole or keep their initials (T39.12). */
  wordKeep?: WordKeep
  onWordKeep?: (keep: WordKeep) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const windowRef = useRef<HTMLElement>(null)
  const { index, query, wholeWords, hits, active, marked } = session.state
  // Narrow views (768, phones): one row with the hit navigation; „Nur ganze Wörter“ and „schwärzen“ open below it (T26.8).
  const [more, setMore] = useState(false)
  const moreId = useId()
  useEffect(() => session.show(sourceOf(pdf)), [session, pdf])
  useEffect(() => () => session.close(), [session])
  useEffect(() => session.onJump(onJump), [session, onJump])
  const ready = index.kind === 'ready'
  const failure = index.kind === 'failed'
  const blankPages = session.blankPages()
  const nothingFound = ready && !!query.trim() && !hits.length
  const { open, inTextboxes, inWords, one, all } = session.redaction(wordKeep)
  const activeHit = session.activeHit
  const thisLock: Text | null = redactLock ?? (one === 'inTextbox' ? t.app.search.inTextbox : one === 'alreadyMarked' ? t.app.search.alreadyMarked : null)
  const allLock: Text | null = redactLock ?? (all === 'allMarked' ? t.app.search.allMarked : all === 'onlyTextboxes' ? t.app.search.onlyTextboxes : null)
  const redact = (chosen: SearchHit[]) => session.redact(chosen, onRedact, wordKeep)
  const move = (step: number) => session.move(step)
  // A new observer reports once, so another zoom also brings the hit back.
  useEffect(() => {
    const parent = windowRef.current?.parentElement
    if (!parent) return
    const observer = new ResizeObserver(() => {
      const hit = session.activeHit
      if (hit) onJump(hit)
    })
    observer.observe(parent)
    return () => observer.disconnect()
  }, [onJump, session])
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
          onChange={(event) => session.setQuery(event.target.value)}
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
        <input type="checkbox" checked={wholeWords} onChange={event => session.setWholeWords(event.target.checked)} />
        {t.app.search.wholeWords}
      </label>
      {ready && query.trim() && hits.length > 0 && <div className="search-redact" role="group" aria-label={t.app.search.redactGroup}>
        <LockableButton className="search-redact-one" reason={thisLock} onClick={() => activeHit && redact([activeHit])}>{t.app.search.redactOne}</LockableButton>
        <LockableButton className="search-redact-all" reason={allLock} onClick={() => redact(open)}>{t.app.search.redactAll(open.length)}</LockableButton>
        {onWordKeep && <WordKeepChoice value={wordKeep} onChange={onWordKeep} />}
        {inWords > 0 && <p className="search-note search-in-words">{t.app.search.inWords(inWords)}</p>}
        {inTextboxes > 0 && <p className="search-note">{t.app.search.inTextboxes(inTextboxes)}</p>}
      </div>}
      <small>{t.app.search.scope}</small>
      </div>
      {nothingFound && blankPages > 0 && <p className="search-note search-blank">{index.kind === 'ready' && blankPages === index.groups.length
        ? t.app.search.noText
        : t.app.search.blankPages(blankPages)}</p>}
      <p className="search-done" role="status">{marked?.query === query ? t.app.search.marked(marked.count) : ''}</p>
    </section>
  )
}
