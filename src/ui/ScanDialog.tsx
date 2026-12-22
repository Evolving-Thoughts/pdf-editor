import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ScanAnalyst } from '../core/scan/scanWorker'
import { cameraProblemOf, ScanSession } from '../core/scan/scanSession'
import { scanPdfBytes, straightSize } from '../core/scan/scanPages'
import { getLocale, intlLocale, MessageError, msg, say, t, type Msg } from '../i18n'
import type { ConfirmQuestion } from './ConfirmDialog'
import { CornerEditor } from './CornerEditor'
import { Icon } from './Icon'
import { CameraFeed, cameraSupported, shotFromFile, takenPage, type ScanShot, type TakenPage } from './scanPictures'
import { unloadQuestion } from './unloadQuestion'
import { useModalDialog } from './useModalDialog'

const problemOf = (error: unknown, fallback: Msg) => error instanceof MessageError ? error.msg : fallback

/** Where the scanned pages go: a new PDF, pages inserted before `gap`, or the person chooses (a document is open). */
export type ScanTarget = { kind: 'new' } | { kind: 'insert'; gap: number } | { kind: 'either'; gap: number }
export type ScanDelivery = { file: File; how: 'new' | 'insert'; count: number; recognize: boolean }

/** „Scannen“ (T39.10): camera or picture file, corners, straight pages, then a new PDF or inserted pages. */
export function ScanDialog({ target, onDeliver, confirm, onClose }: {
  target: ScanTarget
  /** Takes the pages on; a rejection keeps them in the dialog. */
  onDeliver: (delivery: ScanDelivery) => Promise<void>
  confirm: (question: ConfirmQuestion) => Promise<boolean>
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [recognize, setRecognize] = useState(true)
  const [videoReady, setVideoReady] = useState(false)
  const [camera] = useState(() => new CameraFeed())
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null)
  const [analyst] = useState(() => new ScanAnalyst())
  const [session] = useState(() => new ScanSession<ScanShot, TakenPage>({
    openCamera: () => camera.open(),
    closeCamera: () => { camera.close(); setVideoReady(false) },
    guess: shot => analyst.guess(shot.image, 'photo'),
    straighten: async (shot, quad) => takenPage(await analyst.warp(shot.image, quad, straightSize(quad))),
    releaseShot: shot => shot.bitmap.close(),
    releasePage: page => URL.revokeObjectURL(page.url),
    cameraProblem: error => cameraProblemOf(error, { secure: window.isSecureContext, supported: cameraSupported() }),
  }))
  const state = useSyncExternalStore(session.subscribe, session.getState)
  const { step, pages } = state
  const words = t.pages.scan

  useModalDialog(dialog)
  useEffect(() => camera.attach(videoElement), [camera, videoElement])
  useEffect(() => {
    const unlisten = camera.listen(() => session.cameraLost(), setVideoReady)
    // Back from the lock screen or another app: a camera that ended meanwhile is said, a paused picture plays again.
    const back = () => { if (document.visibilityState === 'visible') camera.recheck() }
    document.addEventListener('visibilitychange', back)
    return () => { unlisten(); document.removeEventListener('visibilitychange', back) }
  }, [camera, session])
  // Shown again (iOS pauses a video that is not shown): the picture plays on.
  useEffect(() => { if (step.kind === 'camera') void camera.play() }, [camera, step.kind])
  useEffect(() => {
    session.open()
    return () => { session.close(); analyst.close() }
  }, [session, analyst])

  // Until they are handed on, the scanned pages exist only here: closing the tab asks like „Abbrechen“ does.
  const holdsPages = pages.length > 0
  useEffect(() => {
    unloadQuestion.set('scan', holdsPages)
    return () => unloadQuestion.set('scan', false)
  }, [holdsPages])

  const leave = async () => {
    // While the PDF is made, cancelling waits like the button does (Escape, Android Back: Codex 14).
    if (session.state.step.kind === 'finishing') return
    if (session.state.pages.length && !await confirm({ title: words.discardTitle, message: words.discardMessage(session.state.pages.length), confirmLabel: words.discard, danger: true })) return
    session.close()
    onClose()
  }
  const take = async () => {
    try { await session.took(await camera.shot(), 'camera') }
    catch (error) { session.unreadable(problemOf(error, msg('pages.imageNotLoaded'))) }
  }
  const chose = async (file: File | undefined) => {
    if (!file) return
    try { await session.took(await shotFromFile(file), 'file') }
    catch (error) { session.unreadable(problemOf(error, msg('pages.imageUnreadable'))) }
  }
  const finish = async (how: 'new' | 'insert') => {
    if (await session.finish(async (taken, stillWanted) => {
      const bytes = await scanPdfBytes(taken)
      if (!stillWanted()) return
      const date = new Intl.DateTimeFormat(intlLocale(getLocale()), { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
      const file = new File([bytes as BlobPart], words.fileName(date), { type: 'application/pdf' })
      await onDeliver({ file, how, count: taken.length, recognize })
    })) onClose()
  }

  // Without a camera in this browser the dialog says so at once instead of offering a button that cannot work.
  const cameraProblem = state.cameraProblem ?? (cameraSupported() ? null : window.isSecureContext ? 'unsupported' : 'insecure')
  const working = step.kind === 'analysing' || step.kind === 'straightening' || step.kind === 'finishing' || step.kind === 'opening'
  const canChooseFile = step.kind === 'choose' || step.kind === 'camera'
  const status = step.kind === 'opening' ? words.opening : step.kind === 'analysing' ? words.analysing
    : step.kind === 'straightening' ? words.straightening : step.kind === 'finishing' ? words.finishing : ''
  const gap = target.kind === 'new' ? 0 : target.gap
  const finishing = pages.length > 0 && step.kind !== 'corners'

  return (
    <dialog ref={dialog} className="password-dialog scan-dialog" aria-labelledby="scan-title" onCancel={event => { event.preventDefault(); void leave() }}>
      <h2 id="scan-title">{words.title}</h2>
      {step.kind === 'choose' && <p>{words.intro}</p>}
      {cameraProblem && step.kind === 'choose' && <p role="alert" className="scan-problem"><Icon name="warning" size={18} />{words.camera[cameraProblem]}</p>}
      {state.problem && <p role="alert" className="scan-problem"><Icon name="warning" size={18} />{say(state.problem)}</p>}
      {status && <p role="status" className="scan-status">{status}</p>}

      <div className={step.kind === 'camera' ? 'scan-camera' : 'scan-camera scan-camera-away'} aria-hidden={step.kind !== 'camera'}>
        <video ref={setVideoElement} className="scan-video" playsInline muted autoPlay aria-label={words.cameraLabel}
          onLoadedMetadata={() => setVideoReady(true)} />
        <p className="scan-tip">{words.tip}</p>
      </div>

      {step.kind === 'corners' && <>
        <p className="scan-said">{step.guess.kind === 'sheet' ? words.found : words.notFound}</p>
        <CornerEditor bitmap={step.shot.bitmap} width={step.shot.width} height={step.shot.height} quad={step.quad}
          maxHeight={Math.max(220, Math.round(window.innerHeight * 0.5))} onMove={(index, point) => session.moveCorner(index, point)} />
        <div className="scan-corner-actions">
          <button type="button" onClick={() => session.resetCorners('whole')}>{words.wholePicture}</button>
          {step.guess.kind === 'sheet' && <button type="button" onClick={() => session.resetCorners('found')}>{words.foundEdges}</button>}
        </div>
      </>}

      {pages.length > 0 && (
        <section className="scan-pages" aria-label={words.pagesTitle(pages.length)}>
          <h3>{words.pagesTitle(pages.length)}</h3>
          <ol>
            {pages.map((page, index) => (
              <li key={page.url}>
                <img src={page.url} alt={words.pageThumb(index + 1)} />
                <button type="button" className="scan-page-remove" aria-label={words.removePage(index + 1)} data-tip={words.removePage(index + 1)}
                  disabled={working} onClick={() => session.removePage(index)}><Icon name="trash" size={16} /></button>
              </li>
            ))}
          </ol>
          <p className="export-detail scan-only-here">{words.onlyHere}</p>
          <label className="scan-ocr"><input type="checkbox" checked={recognize} onChange={event => setRecognize(event.target.checked)} />{words.ocrAfter}</label>
        </section>
      )}

      <input ref={fileInput} type="file" accept="image/*" hidden onChange={event => { void chose(event.target.files?.[0]); event.target.value = '' }} />
      <div className="password-actions scan-actions">
        <button type="button" onClick={() => void leave()} disabled={step.kind === 'finishing'}>{t.common.cancel}</button>
        {canChooseFile && <button type="button" disabled={working} onClick={() => fileInput.current?.click()}>{words.chooseFile}</button>}
        {step.kind === 'choose' && !cameraProblem &&
          <button type="button" className="export-primary" autoFocus onClick={() => void session.startCamera()}><Icon name="camera" size={18} />{words.useCamera}</button>}
        {step.kind === 'camera' && <button type="button" className="export-primary" disabled={!videoReady} onClick={() => void take()}><Icon name="camera" size={18} />{words.take}</button>}
        {step.kind === 'corners' && <>
          <button type="button" onClick={() => session.retake()}>{words.retake}</button>
          <button type="button" className="export-primary" onClick={() => void session.accept()}>{words.accept}</button>
        </>}
      </div>
      {finishing && (
        <div className="password-actions scan-finish">
          {target.kind !== 'insert' && <button type="button" className={target.kind === 'new' ? 'export-primary' : undefined} disabled={working} onClick={() => void finish('new')}>{words.openAsPdf(pages.length)}</button>}
          {target.kind === 'insert' && <button type="button" className="export-primary" disabled={working} onClick={() => void finish('insert')}>{words.insert(pages.length)}</button>}
          {target.kind === 'either' && <button type="button" className="export-primary" disabled={working} onClick={() => void finish('insert')}>{words.insertAfter(pages.length, gap)}</button>}
        </div>
      )}
    </dialog>
  )
}
