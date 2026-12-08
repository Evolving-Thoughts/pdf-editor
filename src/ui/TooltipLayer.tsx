import { useEffect, useLayoutEffect, useReducer, useRef } from 'react'
import { linkTip, placeTip, TIP_HIDDEN, TIP_ID, TIP_MORE_ID, tipShown, tipStep, tipTimer, unlinkTip, type TipState } from './tooltip'
import { keyRouter, KEY_ORDER } from './keyRouter'
import { t } from '../i18n'

/** Controls with a tip carry `data-tip` (the sentence) and, while single keys are on, `data-tip-key` (shown as `kbd`). */
const TIPPED = '[data-tip]'
/** Bars keep the tip outside themselves, so it never covers their other controls or the field they belong to. */
const BAR = '[role="toolbar"], .drawing-toolbar, .redaction-bar, .source-preview-bar'
/** Menus and the page rail put it beside their entries instead of on the next one. */
const BESIDE = '[role="menu"], .page-rail'
/** An open popover or menu: tips then show only inside it, never over it. */
const OPEN_POPUP = '[aria-expanded="true"][aria-haspopup], .bar-task[aria-expanded="true"]'
const QUIET_KEYS = new Set(['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'])
const MOVE_CANCELS_PRESS = 10

const tipTarget = (node: EventTarget | null) => node instanceof Element ? node.closest<HTMLElement>(TIPPED) : null

function blocked(target: HTMLElement): boolean {
  if (!target.isConnected || !target.dataset.tip || target.closest('[inert]')) return true
  if (document.querySelector('.lock-hint[data-visible]')) return true
  for (const open of document.querySelectorAll<HTMLElement>(OPEN_POPUP))
    if (open === target || !open.parentElement?.contains(target)) return true
  return false
}

const inside = (rect: DOMRect | undefined, x: number, y: number) => !!rect && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom

/**
 * The one tooltip of the app (T26.12). Listens on the document, so a control only needs `data-tip`; the state (`TipState`)
 * decides which control's tip shows and why. The tip takes no pointer events, so it never swallows a click.
 */
export function TooltipLayer() {
  const [state, dispatch] = useReducer(tipStep<HTMLElement>, TIP_HIDDEN as TipState<HTMLElement>)
  const [, refresh] = useReducer((count: number) => count + 1, 0)
  const stateRef = useRef(state)
  const tipRef = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLSpanElement>(null)
  /** A long press asks what a control is; the click a browser may send after letting go must not also use it. */
  const swallow = useRef<HTMLElement | null>(null)
  const pressAt = useRef({ x: 0, y: 0 })
  useLayoutEffect(() => { stateRef.current = state })
  const shown = tipShown(state)
  const target = shown?.target ?? null

  useEffect(() => {
    const wait = tipTimer(state)
    if (wait === null) return
    const timer = window.setTimeout(() => dispatch({ type: 'elapsed' }), wait)
    return () => window.clearTimeout(timer)
  }, [state])

  useEffect(() => {
    if (state.kind === 'shown' && state.cause === 'press') swallow.current = state.target
  }, [state])

  useEffect(() => {
    const current = () => stateRef.current
    const over = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const control = tipTarget(event.target)
      if (control && !blocked(control)) dispatch({ type: 'enter', target: control })
    }
    const out = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return
      const control = tipTarget(event.target)
      if (control && !(event.relatedTarget instanceof Node && control.contains(event.relatedTarget))) dispatch({ type: 'leave', target: control })
    }
    const move = (event: PointerEvent) => {
      const state = current()
      if (event.pointerType === 'touch') {
        if (state.kind === 'pressing' && Math.hypot(event.clientX - pressAt.current.x, event.clientY - pressAt.current.y) > MOVE_CANCELS_PRESS) dispatch({ type: 'release' })
        return
      }
      // Hoverable (WCAG 1.4.13): the tip stays while the pointer is on it, though it lets every click through.
      const onTip = inside(tipRef.current?.getBoundingClientRect(), event.clientX, event.clientY)
      if (state.kind === 'leaving' && onTip) dispatch({ type: 'onTip' })
      else if (state.kind === 'shown' && state.cause === 'hover' && !onTip && !inside(state.target.getBoundingClientRect(), event.clientX, event.clientY))
        dispatch({ type: 'leave', target: state.target })
    }
    const down = (event: PointerEvent) => {
      swallow.current = null
      const control = tipTarget(event.target)
      const touch = event.pointerType === 'touch'
      pressAt.current = { x: event.clientX, y: event.clientY }
      if (control && (!touch || !blocked(control))) dispatch({ type: 'press', target: control, touch })
      else dispatch({ type: 'dismiss' })
    }
    const up = (event: PointerEvent) => { if (event.pointerType === 'touch') dispatch({ type: 'release' }) }
    const menu = (event: Event) => {
      const state = current()
      const held = state.kind === 'pressing' || (state.kind === 'shown' && (state.cause === 'press' || state.cause === 'release'))
      if (held && event.target instanceof Node && state.target.contains(event.target)) event.preventDefault()
    }
    const click = (event: MouseEvent) => {
      const held = swallow.current
      if (!held || !(event.target instanceof Node) || !held.contains(event.target)) return
      swallow.current = null
      event.preventDefault()
      event.stopPropagation()
    }
    const focusIn = (event: FocusEvent) => {
      const control = event.target instanceof HTMLElement && event.target.matches(TIPPED) ? event.target : null
      if (control && !blocked(control)) dispatch({ type: 'focus', target: control, visible: control.matches(':focus-visible') })
    }
    const focusOut = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches(TIPPED)) dispatch({ type: 'blur', target: event.target })
    }
    // Esc closes the tip only; the key still reaches the dialog or tool around the control. Typing hides it too.
    const key = (event: KeyboardEvent) => {
      if (current().kind !== 'hidden' && !QUIET_KEYS.has(event.key)) dispatch({ type: 'dismiss' })
    }
    const scroll = () => {
      const shown = tipShown(current())
      if (shown && shown.cause !== 'focus') dispatch({ type: 'dismiss' })
    }
    const options = { capture: true, passive: true } as const
    document.addEventListener('pointerover', over, options)
    document.addEventListener('pointerout', out, options)
    document.addEventListener('pointermove', move, options)
    document.addEventListener('pointerdown', down, options)
    document.addEventListener('pointerup', up, options)
    document.addEventListener('pointercancel', up, options)
    document.addEventListener('contextmenu', menu, true)
    document.addEventListener('click', click, true)
    document.addEventListener('focusin', focusIn, true)
    document.addEventListener('focusout', focusOut, true)
    const stopKeys = keyRouter.add({ phase: 'early', order: KEY_ORDER.tooltip, handle: key })
    document.addEventListener('scroll', scroll, options)
    return () => {
      document.removeEventListener('pointerover', over, options)
      document.removeEventListener('pointerout', out, options)
      document.removeEventListener('pointermove', move, options)
      document.removeEventListener('pointerdown', down, options)
      document.removeEventListener('pointerup', up, options)
      document.removeEventListener('pointercancel', up, options)
      document.removeEventListener('contextmenu', menu, true)
      document.removeEventListener('click', click, true)
      document.removeEventListener('focusin', focusIn, true)
      document.removeEventListener('focusout', focusOut, true)
      stopKeys()
      document.removeEventListener('scroll', scroll, options)
    }
  }, [])

  const text = target?.dataset.tip ?? ''
  const tipKey = target?.dataset.tipKey ?? ''

  // Linked while it shows, so the sentence is read with the control (aria-describedby); taken out again without touching
  // whatever the control set meanwhile.
  useLayoutEffect(() => {
    if (!target) return
    const link = linkTip({
      describedBy: target.getAttribute('aria-describedby'), description: target.getAttribute('aria-description'),
      name: target.getAttribute('aria-label') ?? target.textContent ?? '',
    }, `${text}${tipKey ? ` ${t.app.tooltip.key} ${tipKey}` : ''}`)
    if (moreRef.current) moreRef.current.textContent = link.more ?? ''
    if (link.describedBy) target.setAttribute('aria-describedby', link.describedBy)
    return () => {
      const rest = unlinkTip(target.getAttribute('aria-describedby'))
      if (rest) target.setAttribute('aria-describedby', rest)
      else target.removeAttribute('aria-describedby')
    }
  }, [target, text, tipKey])

  // Follows its control every frame (scrolling bars, docking, a growing head); goes when the control goes or a popover opens.
  useLayoutEffect(() => {
    const tip = tipRef.current
    if (!target || !tip) return
    let frame = 0
    const place = () => {
      if (blocked(target)) { dispatch({ type: 'gone' }); return }
      if ((target.dataset.tip ?? '') !== text || (target.dataset.tipKey ?? '') !== tipKey) refresh()
      const anchor = target.getBoundingClientRect()
      const bar = target.closest(BAR), beside = target.closest(BESIDE)
      const at = placeTip(anchor, { width: tip.offsetWidth, height: tip.offsetHeight }, { width: window.innerWidth, height: window.innerHeight },
        { clear: (beside ?? bar)?.getBoundingClientRect(), beside: !!beside })
      tip.style.left = `${Math.round(at.left)}px`
      tip.style.top = `${Math.round(at.top)}px`
      tip.style.setProperty('--tip-arrow', `${Math.round(at.arrow)}px`)
      tip.dataset.side = at.side
      if (at.above) tip.dataset.above = ''
      else delete tip.dataset.above
      frame = requestAnimationFrame(place)
    }
    place()
    return () => cancelAnimationFrame(frame)
  }, [target, text, tipKey])

  return (
    <>
      <div ref={tipRef} id={TIP_ID} role="tooltip" className="app-tip" data-shown={target ? '' : undefined} data-cause={shown?.cause}>
        {text && <span className="app-tip-text">{text}</span>}
        {tipKey && <span className="app-tip-key"><span className="visually-hidden">{t.app.tooltip.key} </span><kbd>{tipKey}</kbd></span>}
      </div>
      <span ref={moreRef} id={TIP_MORE_ID} hidden />
    </>
  )
}
