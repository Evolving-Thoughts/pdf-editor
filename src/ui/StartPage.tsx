import { useEffect, useRef, useState } from 'react'
import type { DraftSummary } from '../core/persistence/drafts'
import { focusAfterRemoval } from './draftFocus'
import { draftDetails, draftNames } from './draftLabels'
import { HelpLink } from './HelpLink'
import { Icon } from './Icon'

interface StartPageProps {
  drafts: DraftSummary[]
  /** The stored drafts have been read once; before that an empty list says nothing. */
  draftsLoaded: boolean
  draftsError: string | null
  loadingDraftId: string | null
  openingFile: boolean
  problem: string | null
  notice: string | null
  /** Rises when focus should land on „Zuletzt bearbeitet“, e.g. after the open draft was deleted. */
  focusRecent: number
  onOpenPdf: () => void
  onOpenDraft: (id: string) => void
  onDeleteDraft: (id: string) => Promise<boolean>
}

/** Without a document: what the editor promises, a place to drop a PDF, and the drafts on this device. */
export function StartPage({
  drafts, draftsLoaded, draftsError, loadingDraftId, openingFile, problem, notice, focusRecent, onOpenPdf, onOpenDraft, onDeleteDraft,
}: StartPageProps) {
  const recentTitle = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLUListElement>(null)
  const dragging = useFileDrag()
  const names = draftNames(drafts)
  const noDrafts = draftsLoaded && !draftsError && drafts.length === 0
  useEffect(() => { if (focusRecent) recentTitle.current?.focus() }, [focusRecent])

  return (
    <main className="start" aria-labelledby="start-title">
      <h1 id="start-title" className="start-title">Deine PDF verlässt dieses Gerät nicht.</h1>

      <section className="start-open" aria-label="PDF öffnen und Entwürfe" data-empty={noDrafts || undefined}>
        {/* Dropping works anywhere in the app; this area says so and opens the file picker. */}
        <div className="drop" data-dragging={dragging || undefined} onClick={event => { if (event.target === event.currentTarget) onOpenPdf() }}>
          <span className="drop-icon" aria-hidden="true"><Icon name="upload" size={24} /></span>
          <p className="drop-big">{dragging ? 'Loslassen zum Öffnen' : 'PDF hierher ziehen'}</p>
          <p className="drop-or">oder</p>
          <button type="button" className="drop-button" onClick={onOpenPdf}><Icon name="file" />PDF öffnen</button>
        </div>
        {openingFile && <p role="status" className="start-status">PDF wird geöffnet …</p>}
        {problem && <p role="alert" className="error start-error">{problem}</p>}

        <h2 id="recent-title" ref={recentTitle} tabIndex={-1} className="recent-title">Zuletzt bearbeitet</h2>
        {notice && <p className="recent-notice"><Icon name="check" size={16} />{notice}</p>}
        <div className="recent" aria-busy={!draftsLoaded}>
          {draftsError && <p className="recent-empty" role="status">{draftsError}</p>}
          {!draftsError && draftsLoaded && drafts.length === 0 && (
            <p className="recent-empty">Noch keine Entwürfe. Sobald du eine PDF bearbeitest, wird sie hier automatisch als Entwurf gespeichert.</p>
          )}
          {!draftsError && drafts.length > 0 && (
            <ul ref={list} className="recent-list" aria-labelledby="recent-title">
              {drafts.map((draft, index) => {
                const name = names.get(draft.id) ?? draft.name
                return (
                  <li key={draft.id} className="recent-row">
                    <button type="button" className="draft-open recent-open" onClick={() => onOpenDraft(draft.id)}>
                      <span className="recent-sheet" aria-hidden="true"><Icon name="file" /></span>
                      <span className="recent-text">
                        <span className="recent-name">{name}</span>
                        <span className="recent-meta">{draftDetails(draft)}{draft.id === loadingDraftId && ' · wird geöffnet …'}</span>
                      </span>
                      <span className="recent-go" aria-hidden="true">Weiter</span>
                    </button>
                    <button type="button" className="draft-delete recent-delete" data-tip="Entwurf löschen" aria-label={`Entwurf „${name}“ löschen`}
                      onClick={event => {
                        const row = event.currentTarget.closest('li')
                        void onDeleteDraft(draft.id).then(deleted => { if (deleted) focusAfterRemoval(list.current, row, index, () => recentTitle.current) })
                      }}>
                      <Icon name="trash" size={18} />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="start-note">
          <Icon name="device" size={18} />
          <div>
            Entwürfe liegen nur in diesem Browser.
            <details>
              <summary>Mehr dazu<Icon name="chevron-down" size={16} /></summary>
              <p>Sie liegen unverschlüsselt im Browser dieses Geräts, auch wenn das Original-PDF ein Passwort hat. Wer dieses Gerätekonto nutzt, kann sie öffnen.</p>
              <HelpLink topic="datenschutz" />
            </details>
          </div>
        </div>
      </section>

      <div className="start-explain">
        <p className="start-lede">Du bearbeitest auf einer Folie über dem Original. Beim Export entsteht daraus ein echtes PDF mit deinen Änderungen.</p>
        <figure className="steps">
          <StepsDrawing />
          <ol className="steps-caps">
            <li><b>Original</b>bleibt unverändert</li>
            <li><b>Folie mit deinen Änderungen</b>jederzeit rückgängig zu machen</li>
            <li><b>Fertiges PDF</b>Änderungen fest eingeschrieben</li>
          </ol>
        </figure>
        <section className="usp" aria-labelledby="usp-title">
          <div>
            <h2 id="usp-title">Vorhandenen Text wirklich ändern – nicht nur überdecken.</h2>
            <p>Wo das nicht sicher geht, zum Beispiel bei Formular-PDFs oder gedrehten Seiten, sagen wir dir, warum.</p>
          </div>
          <p className="demo" role="img" aria-label="Beispiel: Aus „Die Miete beträgt 850 Euro“ wird „Die Miete beträgt 870 Euro“.">
            Die Miete beträgt <del>850</del> <ins>870</ins> Euro.
          </p>
        </section>
      </div>
    </main>
  )
}

/** Whether files are being dragged over the window. Counted on the window, because the app's drop handler stops the event. */
function useFileDrag() {
  const [dragging, setDragging] = useState(false)
  useEffect(() => {
    let depth = 0
    const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files')
    const enter = (event: DragEvent) => { if (hasFiles(event)) { depth += 1; setDragging(true) } }
    const leave = (event: DragEvent) => { if (hasFiles(event)) { depth = Math.max(0, depth - 1); if (!depth) setDragging(false) } }
    const done = () => { depth = 0; setDragging(false) }
    window.addEventListener('dragenter', enter, true)
    window.addEventListener('dragleave', leave, true)
    window.addEventListener('drop', done, true)
    window.addEventListener('dragend', done, true)
    return () => {
      window.removeEventListener('dragenter', enter, true)
      window.removeEventListener('dragleave', leave, true)
      window.removeEventListener('drop', done, true)
      window.removeEventListener('dragend', done, true)
    }
  }, [])
  return dragging
}

/** Original → foil with the edits → finished PDF. The sheets are paper and stay white in the dark scheme. */
function StepsDrawing() {
  const lines = (x: number, skip?: number) =>
    [[40, 60], [60, 92], [72, 84], [84, 74], [104, 92], [116, 60], [158, 56]]
      .filter(([y]) => y !== skip)
      .map(([y, w]) => `M${x} ${y}h${w}`).join('')
  const signature = (x: number) => `M${x} 152c4-8 6-14 9-14s-2 14 2 14 5-9 8-9 1 7 4 7 4-4 7-4`
  return (
    <svg className="steps-drawing" viewBox="0 0 640 190" aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect className="sheet" x="40" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(54)} />
        <path className="step-arrow" d="M186 100h44M222 92l8 8-8 8" />
        <rect className="sheet" x="260" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(274)} />
        <g className="foil">
          <rect className="foil-sheet" x="250" y="8" width="140" height="176" rx="4" />
          <rect className="foil-field" x="270" y="78" width="80" height="12" rx="2" />
          <path className="sheet-signature" d={signature(278)} />
          <rect className="foil-check" x="356" y="100" width="14" height="14" rx="3" />
        </g>
        <path className="step-arrow" d="M406 100h44M442 92l8 8-8 8" />
        <rect className="sheet sheet-final" x="480" y="20" width="120" height="160" rx="2" />
        <path className="sheet-text" d={lines(494, 84)} />
        <path className="sheet-written" d="M494 84h74" />
        <path className="sheet-signature" d={signature(498)} />
        <rect className="sheet-box" x="576" y="100" width="14" height="14" rx="3" />
      </g>
    </svg>
  )
}
