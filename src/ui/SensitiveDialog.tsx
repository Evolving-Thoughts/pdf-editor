import { useEffect, useId, useRef, useState } from 'react'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { DocumentPage } from '../core/pages'
import { findSensitive, parseNames, SENSITIVE_KINDS, type SensitiveHit, type SensitiveKind, type SensitivePage } from '../core/sensitive/sensitiveData'
import type { WordKeep } from '../core/initials'
import type { RedactionTarget } from '../core/textRedaction'
import { textOf } from '../core/textCache'
import { t, type Text } from '../i18n'
import { LockableButton } from './Lockable'
import { useModalDialog } from './useModalDialog'
import { WordKeepChoice } from './WordKeepChoice'

type Phase =
  | { kind: 'setup'; problem?: string }
  | { kind: 'searching' }
  | { kind: 'review'; hits: SensitiveHit[]; blankPages: number[]; pageCount: number; targets: (hit: SensitiveHit, keep: WordKeep) => RedactionTarget[] }

/** A checkbox for a whole group: checked, unchecked or in between. */
function GroupBox({ label, checked, mixed, onChange }: { label: string; checked: boolean; mixed: boolean; onChange: (on: boolean) => void }) {
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { if (box.current) box.current.indeterminate = mixed }, [mixed])
  return <label className="export-confirm sensitive-group-box">
    <input ref={box} type="checkbox" checked={checked} onChange={event => onChange(event.target.checked)} />
    <strong>{label}</strong>
  </label>
}

/** „Sensible Daten finden“ (T39.5): searches only from the button, lists the hits by kind, marks the chosen ones as one step. */
export function SensitiveDialog({ pdf, pages, wordKeep, onWordKeep, lock, onMark, onClose }: {
  pdf: PdfHandle
  pages: readonly DocumentPage[]
  wordKeep: WordKeep
  onWordKeep: (keep: WordKeep) => void
  /** Why nothing can be marked right now. */
  lock: Text | null
  /** Marks the targets as pending areas, one command; returns how many areas were added. */
  onMark: (targets: RedactionTarget[]) => number
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [names, setNames] = useState('')
  const [phase, setPhase] = useState<Phase>({ kind: 'setup' })
  const [off, setOff] = useState<ReadonlySet<SensitiveHit>>(new Set())
  const namesId = useId(), hintId = useId()
  const run = useRef(0)
  useModalDialog(dialog)
  useEffect(() => () => { run.current++ }, [])

  const start = async () => {
    const mine = ++run.current
    setPhase({ kind: 'searching' })
    try {
      const read: (SensitivePage & { size: { width: number; height: number }; glyphs: RedactionTarget['glyphs'] })[] = []
      for (let index = 0; index < pdf.pageCount; index++) {
        const text = await textOf(pdf).text(index)
        if (run.current !== mine) return
        read.push({ pageIndex: index, fragments: text.visible, size: text.size, glyphs: text.glyphs })
      }
      const { hits, blankPages } = findSensitive(read, parseNames(names))
      const targets = (hit: SensitiveHit, keep: WordKeep): RedactionTarget[] => {
        const page = pages[hit.pageIndex], text = read[hit.pageIndex]
        if (!page || !text) return []
        return [{ pageId: page.id, size: text.size, polygons: hit.polygons, glyphs: text.glyphs, ...(hit.kind === 'name' && keep === 'initials' ? { keep } : {}) }]
      }
      setOff(new Set())
      setPhase({ kind: 'review', hits, blankPages, pageCount: pdf.pageCount, targets })
    } catch {
      if (run.current === mine) setPhase({ kind: 'setup', problem: t.app.sensitive.failed })
    }
  }

  const texts = t.app.sensitive
  const chosen = phase.kind === 'review' ? phase.hits.filter(hit => !off.has(hit)) : []
  const toggle = (hits: readonly SensitiveHit[], on: boolean) => setOff(current => {
    const next = new Set(current)
    for (const hit of hits) if (on) next.delete(hit); else next.add(hit)
    return next
  })
  const mark = () => {
    if (phase.kind !== 'review') return
    onMark(chosen.flatMap(hit => phase.targets(hit, wordKeep)))
    onClose()
  }
  const hasNames = phase.kind === 'review' && phase.hits.some(hit => hit.kind === 'name')

  return (
    <dialog ref={dialog} className="password-dialog sensitive-dialog" aria-labelledby="sensitive-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <h2 id="sensitive-title">{texts.title}</h2>
      {phase.kind !== 'review' && <>
        <p>{texts.intro} {texts.searched}</p>
        <label htmlFor={namesId}>{texts.namesLabel}</label>
        <input id={namesId} type="text" autoComplete="off" spellCheck={false} aria-describedby={hintId} value={names} autoFocus
          disabled={phase.kind === 'searching'} onChange={event => setNames(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void start() } }} />
        <p id={hintId} className="export-detail">{texts.namesHint}</p>
        <WordKeepChoice value={wordKeep} onChange={onWordKeep} disabled={phase.kind === 'searching'} />
        <p role="status" aria-live="polite">{phase.kind === 'searching' ? texts.searching : ''}</p>
        {phase.kind === 'setup' && phase.problem && <p role="alert" className="export-error">{phase.problem}</p>}
        <div className="password-actions">
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          <button type="button" className="export-primary" disabled={phase.kind === 'searching'} onClick={() => void start()}>{texts.start}</button>
        </div>
      </>}
      {phase.kind === 'review' && <>
        <p role="status">{phase.hits.length ? texts.found(phase.hits.length) : texts.nothing}</p>
        {phase.blankPages.length > 0 && <p className="password-warning sensitive-blank">{phase.blankPages.length === phase.pageCount
          ? texts.noText
          : texts.blankPages(phase.blankPages.map(index => index + 1).join(', '))}</p>}
        {phase.hits.length > 0 && <div className="sensitive-results" role="group" aria-label={texts.results}>
          {SENSITIVE_KINDS.map(kind => {
            const group = phase.hits.filter(hit => hit.kind === kind)
            if (!group.length) return null
            const on = group.filter(hit => !off.has(hit)).length
            return <fieldset key={kind} className="sensitive-group">
              <legend className="visually-hidden">{texts.kinds[kind as SensitiveKind]}</legend>
              <GroupBox label={texts.group(texts.kinds[kind as SensitiveKind], group.length)} checked={on === group.length} mixed={on > 0 && on < group.length} onChange={value => toggle(group, value)} />
              <ul>
                {group.map((hit, index) => <li key={index}>
                  <label className="export-confirm">
                    <input type="checkbox" checked={!off.has(hit)} onChange={event => toggle([hit], event.target.checked)} />
                    <span>{texts.hit(hit.pageIndex + 1, hit.text)}</span>
                  </label>
                </li>)}
              </ul>
            </fieldset>
          })}
        </div>}
        {hasNames && <WordKeepChoice value={wordKeep} onChange={onWordKeep} />}
        <div className="password-actions">
          <button type="button" onClick={() => setPhase({ kind: 'setup' })}>{texts.back}</button>
          <LockableButton className="export-primary" reason={lock} disabled={!chosen.length} onClick={mark}>{texts.mark(chosen.length)}</LockableButton>
        </div>
      </>}
    </dialog>
  )
}
