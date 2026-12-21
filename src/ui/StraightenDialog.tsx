import { useEffect, useRef, useState } from 'react'
import type { EditorStore } from '../core/editorStore'
import { pageSize, straightenPage } from '../core/pages'
import { preparePages } from '../core/pdf/pageOperations'
import { pageHasWidgets } from '../core/pdf/acroForm'
import type { DocumentSnapshot } from '../core/pdf/documentOutput'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { CornerGuess } from '../core/scan/findSheet'
import { fullQuad, isConvexQuad, type Point, type Quad } from '../core/scan/geometry'
import { pagePixels, scanPdfBytes, straightSize } from '../core/scan/scanPages'
import { ScanAnalyst } from '../core/scan/scanWorker'
import { errorText, MessageError, msg, say, t } from '../i18n'
import { CornerEditor } from './CornerEditor'
import { shotFromFile, takenPage, type ScanShot } from './scanPictures'
import { useModalDialog } from './useModalDialog'

type Phase =
  | { kind: 'rendering' }
  | { kind: 'corners'; shot: ScanShot; guess: CornerGuess; quad: Quad }
  | { kind: 'working'; shot: ScanShot; guess: CornerGuess; quad: Quad }
  | { kind: 'failed'; problem: string }

/**
 * „Gerade rücken“ for a page that is already in the document (T39.10): the page as a picture, its sheet or its tilt found, the
 * corners to correct, then one command that puts the straight picture in its place (undo brings the page back).
 */
export function StraightenDialog({ pdf, store, pageId, pageHasFields, originalBytes, snapshot, onDone, onClose }: {
  pdf: PdfHandle
  store: EditorStore
  pageId: string
  pageHasFields: boolean
  originalBytes: number
  /** The document as it is: the page's file is asked for form widgets itself (Gemini review 7). */
  snapshot: () => DocumentSnapshot
  onDone: (message: string) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [analyst] = useState(() => new ScanAnalyst())
  const [version] = useState(() => store.getVersion())
  const [phase, setPhase] = useState<Phase>({ kind: 'rendering' })
  const [problem, setProblem] = useState('')
  const pages = store.state.pages ?? []
  const index = pages.findIndex(page => page.id === pageId)
  const words = t.pages.scan

  useModalDialog(dialog)
  useEffect(() => () => analyst.close(), [analyst])
  useEffect(() => {
    let live = true, made: ScanShot | null = null
    void (async () => {
      try {
        const { image } = await pdf.renderForOcr(index + 1)
        made = await shotFromFile(new File([image], 'page.png', { type: 'image/png' }))
        const guess = await analyst.guess(made.image, 'page')
        if (live) setPhase({ kind: 'corners', shot: made, guess, quad: guess.quad })
      } catch (error) {
        if (live) setPhase({ kind: 'failed', problem: errorText(error, t.pages.manager.failed) })
      }
    })()
    return () => { live = false; made?.bitmap.close() }
  }, [pdf, index, analyst])

  const move = (corner: number, point: Point) => {
    if (phase.kind !== 'corners') return
    const at = { x: Math.max(0, Math.min(phase.shot.width, point.x)), y: Math.max(0, Math.min(phase.shot.height, point.y)) }
    setPhase({ ...phase, quad: phase.quad.map((p, i) => i === corner ? at : p) as unknown as Quad })
    setProblem('')
  }
  const apply = async () => {
    if (phase.kind !== 'corners') return
    if (!isConvexQuad(phase.quad)) { setProblem(say(msg('scan.cornersCrossed'))); return }
    setPhase({ ...phase, kind: 'working' })
    try {
      const old = pages[index]
      // Widgets of any kind, also while the editor's own inspection of the forms is still running or could not run.
      const { original, state } = snapshot()
      const hasFields = pageHasFields || await pageHasWidgets(original, state.pageSources ?? [], old)
      // A photo placed as a page keeps the sheet's proportions; a tilted scan keeps its page size.
      const sheet = phase.guess.kind === 'sheet'
      const pixels = sheet ? straightSize(phase.quad) : pagePixels(pageSize(old))
      const page = await takenPage(await analyst.warp(phase.shot.image, phase.quad, pixels))
      URL.revokeObjectURL(page.url)
      const shown = pageSize(old)
      const size = sheet ? { width: shown.width, height: shown.width * page.height / page.width } : shown
      const made = await preparePages(await scanPdfBytes([page], size), old.name)
      if (store.getVersion() !== version) throw new MessageError(msg('scan.pageChanged'))
      store.dispatch(straightenPage(store.state, pageId, { page: made.pages[0], source: made.source }, { pageHasFields: hasFields, originalBytes }))
      onDone(t.pages.manager.straightened)
      onClose()
    } catch (error) {
      setPhase({ ...phase, kind: 'corners' })
      setProblem(errorText(error, say(msg('scan.straightenFailed'))))
    }
  }
  const said = phase.kind === 'corners' || phase.kind === 'working'
    ? phase.guess.kind === 'sheet' ? words.found
      : phase.guess.kind === 'skew' ? words.skew(new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 }).format(Math.abs(phase.guess.degrees))) : words.straight
    : ''

  return (
    <dialog ref={dialog} className="password-dialog scan-dialog straighten-dialog" aria-labelledby="straighten-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <h2 id="straighten-title">{words.straightenTitle(index + 1)}</h2>
      <p>{words.straightenIntro}</p>
      {phase.kind === 'rendering' && <p role="status" className="scan-status">{words.rendering}</p>}
      {phase.kind === 'working' && <p role="status" className="scan-status">{words.straightening}</p>}
      {phase.kind === 'failed' && <p role="alert" className="scan-problem">{phase.problem}</p>}
      {problem && <p role="alert" className="scan-problem">{problem}</p>}
      {(phase.kind === 'corners' || phase.kind === 'working') && <>
        <p className="scan-said">{said}</p>
        <CornerEditor bitmap={phase.shot.bitmap} width={phase.shot.width} height={phase.shot.height} quad={phase.quad}
          maxHeight={Math.max(220, Math.round(window.innerHeight * 0.5))} onMove={move} />
        <div className="scan-corner-actions">
          <button type="button" disabled={phase.kind !== 'corners'} onClick={() => phase.kind === 'corners' && setPhase({ ...phase, quad: fullQuad(phase.shot.width, phase.shot.height) })}>{words.wholePicture}</button>
          {phase.guess.kind !== 'none' && <button type="button" disabled={phase.kind !== 'corners'} onClick={() => phase.kind === 'corners' && setPhase({ ...phase, quad: phase.guess.quad })}>{words.foundEdges}</button>}
        </div>
      </>}
      <div className="password-actions scan-actions">
        <button type="button" onClick={onClose}>{t.common.cancel}</button>
        <button type="button" className="export-primary" disabled={phase.kind !== 'corners'} onClick={() => void apply()}>{words.apply}</button>
      </div>
    </dialog>
  )
}
