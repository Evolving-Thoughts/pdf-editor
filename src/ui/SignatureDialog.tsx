import { useEffect, useReducer, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { flushSync } from 'react-dom'
import { initialPad, PAD_LINES, padReducer, padStatus, type PadTab } from '../core/signaturePad'
import { drawnSignature, SIGNATURE_INKS, signaturePath, SignatureProblem, type Signature } from '../core/signature'
import { typedSignatureInCaveat } from '../core/signatureFont'
import { strokeToSvgPath } from '../core/drawing'
import { LockableButton } from './Lockable'
import type { StrokePoint } from '../core/model'
import { useTaskName } from './device'
import { msg, say, t, type Msg } from '../i18n'
import { useModalDialog } from './useModalDialog'

/** Pad units: 600 wide, a 3:1 field on wide screens (on phones as tall as the sheet allows); the line width comes from `PAD_LINES`. */
const PAD = { width: 600, height: 200 }
const TABS: PadTab[] = ['draw', 'type']
const tabLabel = (tab: PadTab) => (tab === 'draw' ? t.objects.signature.draw : t.objects.signature.type)

/** A remembered signature as a small picture, e.g. in the menu. */
export function SignaturePreview({ signature, height = 28 }: { signature: Signature; height?: number }) {
  const width = Math.min(height * signature.aspect, height * 6)
  const fitted = Math.min(height, width / signature.aspect)
  const outline = signature.ink.kind === 'outline'
  return (
    <svg className="signature-preview" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path transform={`translate(0 ${(height - fitted) / 2})`} d={signaturePath(signature.ink, fitted * signature.aspect, fitted)}
        fill={outline ? signature.color : 'none'} stroke={outline ? 'none' : signature.color}
        strokeWidth={outline ? 0 : Math.max(1, signature.lineWidth * fitted * signature.aspect)} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The signature pad (T22.5): draw or type, choose the ink, remember it on this device if wanted, then set it. */
export function SignatureDialog({ loadProblem, onSet, onClose }: {
  /** The remembered signature could not be read; said here, where it matters. */
  loadProblem: Msg | null
  onSet: (signature: Signature, remember: boolean) => void
  onClose: () => void
}) {
  const [pad, dispatch] = useReducer(padReducer, undefined, initialPad)
  const name = useTaskName()
  const status = padStatus(pad)
  const dialog = useRef<HTMLDialogElement>(null)
  const tabRefs = useRef<Record<PadTab, HTMLButtonElement | null>>({ draw: null, type: null })
  const nameRef = useRef<HTMLInputElement>(null)
  const surface = useRef<SVGSVGElement>(null)
  // The units follow the drawn box, so a taller field on phones keeps round strokes.
  const [height, setHeight] = useState(PAD.height)
  useEffect(() => {
    const element = surface.current
    if (!element) return
    const observer = new ResizeObserver(() => {
      const box = element.getBoundingClientRect()
      if (box.width > 0 && box.height > 0) setHeight(Math.round(PAD.width * box.height / box.width))
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [pad.tab])

  useModalDialog(dialog, {
    first: () => tabRefs.current.draw?.focus(),
    // From the menu, the opener is gone: the focus goes to „Unterschreiben“, where Enter sets a ready signature.
    back: opener => opener ?? document.querySelector<HTMLElement>('.toolbar [data-command="sign"]'),
  })

  // Strokes drawn in a taller field (a phone upright) stay whole when the field gets lower (turned): the view grows to hold
  // them and the drawing shows smaller, instead of being cut off below (Gemini 14).
  const lineUnits = PAD_LINES.find(line => line.id === pad.line)!.units
  const viewHeight = pad.strokes.reduce((most, stroke) => stroke.reduce((top, p) => Math.max(top, Math.ceil(p.y + lineUnits)), most), height)
  const point = (clientX: number, clientY: number): StrokePoint => {
    const element = surface.current!, matrix = element.getScreenCTM()
    const at = matrix ? new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse()) : (() => {
      const box = element.getBoundingClientRect()
      return { x: (clientX - box.left) * PAD.width / box.width, y: (clientY - box.top) * viewHeight / box.height }
    })()
    return { x: Math.max(0, Math.min(PAD.width, at.x)), y: Math.max(0, Math.min(viewHeight, at.y)) }
  }
  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || !event.isPrimary || pad.phase.kind === 'preparing') return
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dispatch({ type: 'start', pointerId: event.pointerId, point: point(event.clientX, event.clientY) })
  }
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (pad.phase.kind !== 'drawing' || pad.phase.pointerId !== event.pointerId) return
    const samples = event.nativeEvent.getCoalescedEvents?.() ?? []
    dispatch({ type: 'move', pointerId: event.pointerId, points: (samples.length ? samples : [event]).map(sample => point(sample.clientX, sample.clientY)) })
  }
  const onPointerEnd = (event: PointerEvent<SVGSVGElement>) => dispatch({ type: 'end', pointerId: event.pointerId })

  /** Arrow keys stay in the tab list (tabs pattern); a click, Enter or Space on „Tippen“ goes on to the name
   * in the same event, so letters typed right after it all land in the field. */
  const chooseTab = (tab: PadTab, via: 'arrow' | 'press') => {
    flushSync(() => dispatch({ type: 'tab', tab }))
    if (via === 'press' && tab === 'type') nameRef.current?.focus()
    else tabRefs.current[tab]?.focus()
  }
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(pad.tab)
    const next = event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? TABS.length - 1 : null
    if (next === null) return
    event.preventDefault()
    chooseTab(TABS[(next + TABS.length) % TABS.length], 'arrow')
  }

  const canSet = status === 'drawn' || status === 'typed' || (status === 'failed' && (pad.tab === 'draw' ? pad.strokes.length > 0 : pad.name.trim().length > 0))
  const set = async () => {
    if (!canSet) return
    dispatch({ type: 'prepare' })
    try {
      const signature = pad.tab === 'draw' ? drawnSignature(pad.strokes, lineUnits, pad.color) : await typedSignatureInCaveat(pad.name, pad.color)
      if (!signature) throw new SignatureProblem(msg('objects.signature.signFirst'))
      onSet(signature, pad.remember)
    } catch (problem) {
      dispatch({ type: 'failed', message: problem instanceof SignatureProblem ? problem.msg : msg('objects.signature.fontFailed') })
      if (pad.tab === 'type') nameRef.current?.focus()
    }
  }

  const drawing = pad.phase.kind === 'drawing' ? pad.phase.points : null
  return (
    <dialog ref={dialog} className="signature-dialog" data-state={status} aria-labelledby="signature-title" aria-describedby="signature-intro"
      onCancel={event => { event.preventDefault(); if (pad.phase.kind !== 'preparing') onClose() }}>
      <h2 id="signature-title">{t.objects.signature.title}</h2>
      <p id="signature-intro">{t.objects.signature.intro}</p>
      {loadProblem && <p className="signature-note">{say(loadProblem)}</p>}
      <div className="signature-tabs" role="tablist" aria-label={t.objects.signature.kind}>
        {TABS.map(tab => (
          <button key={tab} ref={element => { tabRefs.current[tab] = element }} type="button" role="tab" id={`signature-tab-${tab}`}
            aria-selected={pad.tab === tab} aria-controls={`signature-panel-${tab}`} tabIndex={pad.tab === tab ? 0 : -1}
            onClick={() => chooseTab(tab, 'press')} onKeyDown={onTabKey}>{tabLabel(tab)}</button>
        ))}
      </div>
      <div className="signature-panel" role="tabpanel" id={`signature-panel-${pad.tab}`} aria-labelledby={`signature-tab-${pad.tab}`}>
        {pad.tab === 'draw' ? (
          <div className="signature-pad">
            <svg ref={surface} className="signature-surface" viewBox={`0 0 ${PAD.width} ${viewHeight}`} role="img"
              aria-label={pad.strokes.length ? t.objects.signature.surfaceSigned : t.objects.signature.surfaceEmpty}
              onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerEnd}
              onPointerCancel={event => dispatch({ type: 'cancel', pointerId: event.pointerId })}
              // Lost without a pointerup (palm rejection, a back swipe): the stroke was interrupted, not finished (Gemini 14).
              onLostPointerCapture={event => dispatch({ type: 'cancel', pointerId: event.pointerId })}>
              <line className="signature-baseline" x1="40" x2={PAD.width - 40} y1={height * 0.74} y2={height * 0.74} />
              {[...pad.strokes, ...(drawing ? [drawing] : [])].map((stroke, index) => (
                <path key={index} d={strokeToSvgPath(stroke.map(p => ({ x: p.x, y: viewHeight - p.y })), viewHeight)} fill="none" stroke={pad.color}
                  strokeWidth={lineUnits} strokeLinecap="round" strokeLinejoin="round" />
              ))}
            </svg>
            {!pad.strokes.length && !drawing && <span className="signature-placeholder" aria-hidden="true">{t.objects.signature.here}</span>}
            <p className="signature-turn">{t.objects.signature.turn}</p>
            <button type="button" className="signature-clear" disabled={!pad.strokes.length || pad.phase.kind === 'preparing'} onClick={() => dispatch({ type: 'clear' })}>{t.objects.signature.clear}</button>
          </div>
        ) : (
          <form className="signature-type" onSubmit={event => { event.preventDefault(); void set() }}>
            <label>{t.objects.signature.name}
              <input ref={nameRef} type="text" value={pad.name} maxLength={80} autoComplete="name" spellCheck={false}
                onChange={event => dispatch({ type: 'name', name: event.target.value })} />
            </label>
            <p className="signature-typed" style={{ color: pad.color }} aria-hidden="true">{pad.name.trim() || t.objects.signature.yourName}</p>
          </form>
        )}
      </div>
      <div className="signature-choices">
      <fieldset className="signature-inks">
        <legend>{t.objects.signature.ink}</legend>
        {SIGNATURE_INKS.map(ink => (
          <label key={ink.color}>
            <input type="radio" name="signature-ink" value={ink.color} checked={pad.color === ink.color} onChange={() => dispatch({ type: 'color', color: ink.color })} />
            <span className="signature-ink-dot" style={{ background: ink.color }} aria-hidden="true" />{say(ink.label)}
          </label>
        ))}
      </fieldset>
      {/* Typed names have no stroke; the choice keeps its place, so the dialog does not change height. */}
      <fieldset className="signature-inks signature-lines" inert={pad.tab !== 'draw'}>
        <legend>{t.objects.signature.line}</legend>
        {PAD_LINES.map(line => (
          <label key={line.id}>
            <input type="radio" name="signature-line" value={line.id} checked={pad.line === line.id} onChange={() => dispatch({ type: 'line', line: line.id })} />
            <span className="signature-line-sample" data-line={line.id} style={{ background: pad.color }} aria-hidden="true" />{say(line.label)}
          </label>
        ))}
      </fieldset>
      </div>
      <label className="signature-remember">
        <input type="checkbox" checked={pad.remember} onChange={event => dispatch({ type: 'remember', remember: event.target.checked })} />
        <span>{t.objects.signature.remember}
          <small>{t.objects.signature.rememberDetail(name('sign'))}</small>
        </span>
      </label>
      <p className="signature-problem" role="alert">{pad.phase.kind === 'failed' ? say(pad.phase.message) : ''}</p>
      <div className="confirm-actions">
        <button type="button" disabled={pad.phase.kind === 'preparing'} onClick={onClose}>{t.common.cancel}</button>
        <LockableButton className="confirm-primary signature-set" disabled={pad.phase.kind === 'preparing'}
          reason={canSet || pad.phase.kind === 'preparing' ? null : pad.tab === 'draw' ? t.objects.signature.drawFirst : t.objects.signature.typeFirst}
          onClick={() => void set()}>{pad.phase.kind === 'preparing' ? t.objects.signature.preparing : t.objects.signature.set}</LockableButton>
      </div>
    </dialog>
  )
}
