import { chosenWord } from './usePageSelection'
import { keepFocusOnPage } from './objectFocus'
import './fonts.css'
import { fontSupportsItalic } from '../core/fonts'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type ReactNode, type SetStateAction } from 'react'
import { nudgeOverlay, updateOverlay, removeOverlay } from '../core/commands'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import type { OverlayFont, Textbox } from '../core/model'
import { arrowTurn, pointerAngle } from '../core/overlayGesture'
import { moveTextbox } from '../core/objectGeometry'
import { rotateTextbox, textStyleOf, type TextStyle } from '../core/textboxes'
import type { GlyphBox } from '../core/textCover'
import { handlePlaces, type HandleSide } from '../core/touchTargets'
import { pageInk } from './pageInk'
import { FloatingBar } from './FloatingBar'
import { useNarrowPhone } from './device'
import { Icon } from './Icon'
import { RotationIcon } from './ImageView'
import { useObjectDrag } from './useObjectDrag'
import { usePageObjects } from './carryDrag'
import { PageMoveButton } from './PageMoveButton'
import { TEXT_LINE_HEIGHT as LINE_HEIGHT } from '../core/textLayout'
import { FONT_CSS, FONT_OPTIONS } from './fontStacks'
import type { Tool } from './tools'
import { keyRouter, KEY_ORDER } from './keyRouter'
import { clickFocus, objectKind } from '../core/keyOwner'
import { pagePointToScreen, textRectToScreen } from '../core/viewport'
import { t } from '../i18n'

interface FontCss {
  fontFamily: string
  fontWeight?: 'bold'
  fontStyle?: 'italic'
}


const SIZE_PRESETS = [8, 10, 12, 14, 18, 24, 36]
const MIN_FONT_SIZE = 4
const MAX_FONT_SIZE = 200

function clampFontSize(raw: string): number | null {
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed <= 0) return null
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(parsed * 10) / 10))
}

// Text measurement for the textarea autosize: field-sizing is not reliable
// enough across browsers, so we size the box explicitly from the content.
let measureCtx: CanvasRenderingContext2D | null = null
/** Whether the box is laid out with its own font face or still with a fallback while the face loads. */
type TextboxFontState = 'loading' | 'ready'

function measureText(text: string, css: FontCss, px: number): { width: number; lines: number } {
  const lines = text.split('\n')
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')
  if (!measureCtx) return { width: text.length * px * 0.6, lines: Math.max(1, lines.length) }
  measureCtx.font = `${css.fontStyle ?? 'normal'} ${css.fontWeight ?? 'normal'} ${px}px ${css.fontFamily}`
  let width = 0
  for (const line of lines) width = Math.max(width, measureCtx.measureText(line || ' ').width)
  return { width, lines: Math.max(1, lines.length) }
}

interface FontSizePickerProps {
  value: number
  onCommit: (size: number) => void
  /** Opened while typing in the box (with text in it): the caret goes back there once the picker closes (T26.10). */
  typing?: () => boolean
  resume?: () => void
}

/** Button that opens a small popover: free input on top, preset list below. */
function FontSizePicker({ value, onCommit, typing, resume }: FontSizePickerProps) {
  const [open, setOpen] = useState(false)
  const resumeAfter = useRef(false)
  const shut = useCallback(() => {
    setOpen(false)
    if (resumeAfter.current) requestAnimationFrame(() => resume?.())
    resumeAfter.current = false
  }, [resume])
  const [draft, setDraft] = useState(String(value))
  const wrapRef = useRef<HTMLSpanElement>(null)
  const cancelled = useRef(false)

  const close = useCallback(
    (commit: boolean) => {
      if (commit && !cancelled.current) {
        const size = clampFontSize(draft)
        if (size !== null && size !== value) onCommit(size)
      }
      cancelled.current = false
      shut()
    },
    [draft, value, onCommit, shut],
  )

  // Commit-and-close when clicking anywhere outside the picker.
  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (!wrapRef.current?.contains(event.target as Node)) close(true)
    }
    window.addEventListener('pointerdown', onPointerDown)
    return () => window.removeEventListener('pointerdown', onPointerDown)
  }, [open, close])

  const pickPreset = (size: number) => {
    shut()
    if (size !== value) onCommit(size)
  }

  return (
    <span className="font-size-picker" ref={wrapRef}>
      <button
        type="button"
        aria-label={t.objects.textbox.fontSize(value)}
        aria-expanded={open}
        onClick={() => {
          if (open) close(true)
          else {
            resumeAfter.current = typing?.() ?? false
            setDraft(String(value))
            setOpen(true)
          }
        }}
      >
        {value}<Icon name="chevron-down" size={14} />
      </button>
      {open && (
        <span className="font-size-popover">
          <input
            type="text"
            inputMode="decimal"
            autoFocus
            aria-label={t.objects.textbox.enterFontSize}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => {
              if (event.key === 'Enter') close(true)
              if (event.key === 'Escape') {
                cancelled.current = true
                close(false)
              }
            }}
            onBlur={() => close(true)}
          />
          {SIZE_PRESETS.map((size) => (
            <button
              key={size}
              type="button"
              className={size === value ? 'current' : ''}
              // pointerdown (not click) + preventDefault: commit before the
              // input's blur can fire, so no double commit with a stale value.
              onPointerDown={(event) => {
                event.preventDefault()
                pickPreset(size)
              }}
            >
              {size}
            </button>
          ))}
        </span>
      )}
    </span>
  )
}

const CHOICE = 'button:not(:disabled)'
/**
 * „Mehr“ of the text bar on the narrowest phones (T28.5): Kursiv, Unterstrichen and „Drehung zurücksetzen“ wait here, so the row
 * fits 320 px. A tap leaves the caret in the field (the bar keeps the focus); opened from the keyboard, the list takes it.
 */
function TextMore({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const byKey = useRef(false)
  const wrap = useRef<HTMLSpanElement>(null), trigger = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    if (byKey.current) list.current?.querySelector<HTMLElement>(CHOICE)?.focus()
    const outside = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    window.addEventListener('pointerdown', outside)
    const stopKeys = keyRouter.add({ phase: 'late', order: KEY_ORDER.panelEscape, handle: event => { if (event.key === 'Escape') setOpen(false) } })
    return () => {
      window.removeEventListener('pointerdown', outside)
      stopKeys()
    }
  }, [open])
  // „Drehung zurücksetzen“ leaves the list once used: the focus stays in the list instead of falling to the page.
  useEffect(() => {
    if (open && byKey.current && document.activeElement === document.body) list.current?.querySelector<HTMLElement>(CHOICE)?.focus()
  })
  return (
    <span className="text-more" ref={wrap}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={t.objects.textbox.more}
        data-tip={t.objects.textbox.moreTip}
        onClick={(event) => { byKey.current = event.detail === 0; setOpen(!open) }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' && !open) { event.preventDefault(); byKey.current = true; setOpen(true) }
        }}
      ><Icon name="more" size={18} /></button>
      {open && (
        <div
          ref={list}
          role="group"
          aria-label={t.objects.textbox.more}
          className="text-more-list"
          onBlur={(event) => {
            const next = event.relatedTarget
            if (next instanceof Node && !wrap.current?.contains(next)) setOpen(false)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); return }
            if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
            const items = [...list.current?.querySelectorAll<HTMLElement>(CHOICE) ?? []]
            const index = items.indexOf(document.activeElement as HTMLElement)
            event.preventDefault()
            items[(index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus()
          }}
        >{children}</div>
      )}
    </span>
  )
}

interface TextboxViewProps {
  box: Textbox
  zoom: number
  pageSize: Bounds
  selected: boolean
  /** Part of a selected group (T26.16): marked, but without its own handles and bar. */
  grouped?: boolean
  tool: Tool
  store: EditorStore
  onSelect: Dispatch<SetStateAction<string | null>>
  /** Called with the box's settings after the user changes them: the next textbox takes them over; `chosen`: whether size or font were changed. */
  onStyle?: (style: TextStyle, chosen: { size: boolean; font: boolean }) => void
  /** The page's glyphs (page units, origin top-left) while selected: the handles keep off them. */
  text?: readonly GlyphBox[] | null
}

type HandleSides = { grip: HandleSide; rotate: HandleSide; besideTop: number }
const BESIDE: HandleSides = { grip: 'beside', rotate: 'beside', besideTop: 0 }
const TEXTBOX = objectKind('data-textbox-id')

/** Visible handle and its gap to the box, in screen pixels (app.css .textbox-grip). */
const HANDLE = { size: 22, gap: 6 }

interface Placement { x: number; y: number; rotation: number }
interface Gesture { before: Placement; rotating: boolean; center: { x: number; y: number }; startAngle: number }

export function TextboxView({ box, zoom, pageSize, selected, grouped = false, tool, store, onSelect, onStyle, text }: TextboxViewProps) {
  const [draft, setDraft] = useState(box.text)
  const [focused, setFocused] = useState(false)
  const beforeEdit = useRef(box.text)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const baselineLineRef = useRef<HTMLSpanElement>(null)
  const baselineMarkerRef = useRef<HTMLSpanElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  /** Where the box turns and where its baseline lies, relative to its top left corner (set with its layout). */
  const frameRef = useRef({ x: 0, y: 0 })
  const barRef = useRef<HTMLDivElement>(null)
  const placement: Placement = { x: box.x, y: box.y, rotation: box.rotation ?? 0 }
  const objects = usePageObjects()
  // The foil panel names the box with what is being typed, before it is committed as one command.
  const typing = focused && box.font !== 'zapfdingbats' && draft !== box.text
  useEffect(() => { if (typing) store.typed.set(box.id, draft) }, [typing, draft, box.id, store])
  useEffect(() => { if (typing) return () => store.typed.clear(box.id) }, [typing, box.id, store])
  const drag = useObjectDrag<Gesture, Placement>({
    id: box.id,
    // Moving works with every tool, also while typing: the box stays editable while it is chosen.
    scene: () => ({ zoom, version: store.getVersion(), tool, active: selected || tool === 'select' }),
    next: ({ data, dx, dy, sample }) => data.rotating
      ? { ...data.before, rotation: rotateTextbox(data.before.rotation + pointerAngle(data.center, sample) - data.startAngle, sample.shiftKey) }
      : { ...data.before, ...moveTextbox(data.before, dx, dy, pageSize) },
    commit: (next, { data, dx, dy }) => {
      if (!data.rotating) { objects.move([box.id], { dx, dy }); return }
      if (next.x === box.x && next.y === box.y && next.rotation === (box.rotation ?? 0)) return
      // Only a real turn writes a rotation; a plain move keeps an absent one absent.
      const rotation = next.rotation === (box.rotation ?? 0) ? box.rotation : next.rotation
      store.dispatch(updateOverlay(box.id, { x: box.x, y: box.y, rotation: box.rotation }, { x: next.x, y: next.y, rotation }))
    },
    carry: data => data.rotating ? null : [box.id],
  })
  const position = drag.shown ?? placement
  /** The baseline origin on screen: the textbox turns around this point. */
  const origin = () => {
    const page = anchorRef.current?.closest('.page')?.getBoundingClientRect()
    const at = pagePointToScreen(box, pageSize.height, zoom)
    return page ? { x: page.left + at.left, y: page.top + at.top } : { x: 0, y: 0 }
  }
  const beginGesture = (event: React.PointerEvent<HTMLElement>, rotating: boolean) => {
    const center = origin()
    if (drag.begin(event, { before: placement, rotating, center, startAngle: pointerAngle(center, event) })) onSelect(box.id)
  }
  const changeStyle = (before: Partial<Textbox>, after: Partial<Textbox>) => {
    store.dispatch(updateOverlay(box.id, before, after))
    const style = textStyleOf({ ...box, ...after })
    if (style) onStyle?.(style, { size: 'fontSize' in after, font: 'font' in after })
  }

  const displayText = focused ? draft : box.text
  const isSymbol = box.font === 'zapfdingbats'
  const narrow = useNarrowPhone()
  // In „Mehr“ (narrow phones) the choices carry their word beside the sign.
  const word = (text: string) => narrow && <span className="text-more-word">{text}</span>
  const italic = (
    <button
      type="button"
      className="style-toggle"
      aria-label={t.objects.textbox.italic}
      aria-pressed={box.italic && fontSupportsItalic(box.font)}
      disabled={!fontSupportsItalic(box.font)}
      data-tip={fontSupportsItalic(box.font) ? t.objects.textbox.italic : t.objects.textbox.noItalic}
      onClick={() => changeStyle({ italic: box.italic }, { italic: !box.italic })}
    >
      <i>I</i>{word(t.objects.textbox.italic)}
    </button>
  )
  const underline = (
    <button
      type="button"
      className="style-toggle"
      aria-label={t.objects.textbox.underline}
      aria-pressed={box.underline}
      data-tip={t.objects.textbox.underline}
      onClick={() => changeStyle({ underline: box.underline }, { underline: !box.underline })}
    >
      <u>U</u>{word(t.objects.textbox.underline)}
    </button>
  )
  const turnBack = (box.rotation ?? 0) !== 0 && (
    <button
      type="button"
      aria-label={t.objects.textbox.resetRotation}
      data-tip={t.objects.textbox.rotated(Math.round(box.rotation ?? 0))}
      onClick={() => store.dispatch(updateOverlay(box.id, { rotation: box.rotation }, { rotation: 0 }))}
    >
      {Math.round(box.rotation ?? 0)}°{word(t.objects.textbox.resetRotation)}
    </button>
  )

  const fontCss: FontCss = {
    fontFamily: FONT_CSS[box.font],
    fontWeight: box.bold ? 'bold' : undefined,
    fontStyle: box.italic && fontSupportsItalic(box.font) ? 'italic' : undefined,
  }

  // Width and baseline are measured again once the face is there; until then they come from a fallback font.
  const fontKey = `${box.italic && fontSupportsItalic(box.font) ? 'italic' : 'normal'} ${box.bold ? 700 : 400} 16px ${FONT_CSS[box.font]}`
  const [measuredFont, setMeasuredFont] = useState<string | null>(null)
  const fontState: TextboxFontState = measuredFont === fontKey ? 'ready' : 'loading'
  useEffect(() => {
    let cancelled = false
    const settle = () => { if (!cancelled) setMeasuredFont(fontKey) }
    void document.fonts.load(fontKey).then(settle, (error: unknown) => { console.warn(error); settle() })
    return () => { cancelled = true }
  }, [fontKey])

  // Autosize the textarea to its content (also when the font size grows
  // beyond the current box): width fits the longest line, height the lines.
  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el) return
    const px = box.fontSize * zoom
    const { width, lines } = measureText(
      displayText,
      {
        fontFamily: FONT_CSS[box.font],
        fontWeight: box.bold ? 'bold' : undefined,
        fontStyle: box.italic && fontSupportsItalic(box.font) ? 'italic' : undefined,
      },
      px,
    )
    el.style.width = `${Math.max(40, Math.ceil(width) + 10 + Math.ceil(px * 0.2))}px`
    el.style.height = `${Math.ceil(lines * px * LINE_HEIGHT) + 6}px`
    // CSS padding/border must not move glyphs away from the stored PDF origin.
    // Canvas font bounds are not the CSS line-box baseline: their metrics and
    // leading are rounded differently. Measure a zero-height inline baseline
    // marker in the same inherited font/line-height as the textarea instead.
    const line = baselineLineRef.current
    const marker = baselineMarkerRef.current
    if (!line || !marker) return
    if (anchorRef.current) anchorRef.current.style.transform = 'none'
    const baseline = marker.getBoundingClientRect().top - line.getBoundingClientRect().top
    const chrome = getComputedStyle(el)
    const insetX = parseFloat(chrome.paddingLeft) + parseFloat(chrome.borderLeftWidth)
    const insetY = parseFloat(chrome.paddingTop) + parseFloat(chrome.borderTopWidth)
    frameRef.current = { x: insetX, y: baseline + insetY }
    if (anchorRef.current) {
      const at = pagePointToScreen({ x: position.x, y: position.y }, pageSize.height, zoom)
      anchorRef.current.style.left = `${at.left - insetX}px`
      anchorRef.current.style.top = `${at.top - baseline - insetY}px`
      anchorRef.current.style.transformOrigin = `${insetX}px ${baseline + insetY}px`
      anchorRef.current.style.transform = `rotate(${position.rotation}deg)`
    }
  }, [measuredFont, displayText, box.font, box.bold, box.italic, box.fontSize, position.x, position.y, position.rotation, pageSize.height, zoom])

  // A press on the box (not into its text) leaves the focus on its grip, so the arrow keys move what is chosen (T28.1).
  const gripRef = useRef<HTMLButtonElement>(null)
  const focusGrip = useRef(false)
  useEffect(() => {
    if (!selected) { focusGrip.current = false; return }
    if (!focusGrip.current || !gripRef.current) return
    focusGrip.current = false
    gripRef.current.focus({ preventScroll: true })
  })

  // Focus the textarea when a new (still empty) box gets selected.
  useEffect(() => {
    if (selected && box.text === '' && textareaRef.current && document.activeElement !== textareaRef.current) {
      textareaRef.current.focus()
    }
  }, [selected, box.text])

  const commitText = (removeIfEmpty: boolean) => {
    if (isSymbol) return
    // Empty check before the no-change return: a freshly created box is
    // auto-focused with empty text, so draft === beforeEdit ('' === '')
    // would early-return and leave an invisible orphan box on the page.
    if (draft.trim().length === 0) {
      // …but only when focus truly leaves the box: blurring into the
      // minibar (e.g. to set the font size first) must keep the empty box.
      if (removeIfEmpty) {
        store.dispatch(removeOverlay(box))
        // A new textbox may already own the selection when its autofocus blurs us.
        // Cleanup can only clear our own selection, never the newer one.
        onSelect(current => current === box.id ? null : current)
      }
      return
    }
    if (draft === beforeEdit.current) return
    store.dispatch(updateOverlay(box.id, { text: beforeEdit.current }, { text: draft }))
  }

  const rotation = position.rotation
  const glyphs = useMemo(() => text?.map(g => textRectToScreen(g, zoom)) ?? null, [text, zoom])
  const [sides, setSides] = useState<HandleSides>(BESIDE)
  const ink = useRef<{ zoom: number; at: ReturnType<typeof pageInk> } | null>(null)
  // After every layout (the box grows while typing); while dragged the handles stay where the finger holds them.
  // eslint-disable-next-line react-hooks/exhaustive-deps -- every render on purpose; setSides only stores a changed side
  useLayoutEffect(() => {
    if (drag.shown) return
    const el = anchorRef.current
    let next = BESIDE
    if (selected && glyphs && el) {
      const origin = { x: el.offsetLeft + frameRef.current.x, y: el.offsetTop + frameRef.current.y }
      if (!ink.current || ink.current.zoom !== zoom) ink.current = { zoom, at: pageInk(el.closest('.page')?.querySelector('canvas') ?? null) }
      next = handlePlaces({ left: el.offsetLeft, top: el.offsetTop, right: el.offsetLeft + el.offsetWidth, bottom: el.offsetTop + el.offsetHeight }, glyphs, HANDLE,
        { baseline: origin.y, rotation, origin, ink: ink.current.at })
    }
    setSides(current => (current.grip === next.grip && current.rotate === next.rotate && current.besideTop === next.besideTop ? current : next))
  })
  const turnBy = (degrees: number) => {
    const next = rotateTextbox((box.rotation ?? 0) + degrees)
    if (next !== (box.rotation ?? 0)) store.dispatch(nudgeOverlay(box.id, { rotation: box.rotation }, { rotation: next }, 'rotate'))
  }

  const { left, top: baselineTop } = pagePointToScreen(position, pageSize.height, zoom)
  const top = baselineTop - box.fontSize * zoom

  return (
    <div
      ref={anchorRef}
      className={`textbox${selected ? ' selected' : ''}`}
      data-textbox-id={box.id}
      data-grouped={grouped || undefined}
      data-font-state={fontState}
      style={{ left, top, ...fontCss, fontSize: box.fontSize * zoom }}
      onPointerDown={() => onSelect(box.id)}
    >
      <span
        ref={baselineLineRef}
        aria-hidden="true"
        style={{
          position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
          whiteSpace: 'pre', lineHeight: LINE_HEIGHT,
        }}
      >
        Mg<span
          ref={baselineMarkerRef}
          style={{ display: 'inline-block', width: 0, height: 0, verticalAlign: 'baseline' }}
        />
      </span>
      {selected && (
        <FloatingBar anchor={anchorRef} barRef={barRef} className="minibar" label={t.objects.textbox.settings} dock keepsFocus>
          {!isSymbol && (
            <select
              aria-label={t.objects.textbox.font}
              value={box.font}
              onChange={(event) => {
                const font = event.target.value as OverlayFont
                changeStyle({ font: box.font, italic: box.italic }, { font, italic: box.italic && fontSupportsItalic(font) })
                // Continue typing at the existing caret after committing the font choice.
                textareaRef.current?.focus({ preventScroll: true })
              }}
            >
              {FONT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          )}
          {isSymbol && <span className="symbol-kind">{t.objects.symbol.label}</span>}
          {!isSymbol && (
            <button
              type="button"
              className="style-toggle"
              aria-label={t.objects.textbox.bold}
              aria-pressed={box.bold}
              data-tip={t.objects.textbox.bold}
              onClick={() => changeStyle({ bold: box.bold }, { bold: !box.bold })}
            >
              <b>B</b>
            </button>
          )}
          {!isSymbol && !narrow && <>{italic}{underline}</>}
          <FontSizePicker
            value={box.fontSize}
            typing={() => document.activeElement === textareaRef.current && draft !== ''}
            resume={() => textareaRef.current?.focus({ preventScroll: true })}
            onCommit={(size) => {
              if (size !== box.fontSize) changeStyle({ fontSize: box.fontSize }, { fontSize: size })
            }}
          />
          {!narrow && turnBack}
          {narrow && (
            <TextMore>
              {!isSymbol && <>{italic}{underline}</>}
              {turnBack}
              <PageMoveButton ids={[box.id]} className="text-more-carry" labelled />
            </TextMore>
          )}
          {!narrow && <PageMoveButton ids={[box.id]} />}
          <button
            type="button"
            aria-label={t.objects.textbox.delete}
            onClick={() => {
              objects.remove([box.id])
              onSelect(null)
            }}
          ><Icon name="trash" size={18} /></button>
        </FloatingBar>
      )}
      <textarea
        ref={textareaRef}
        // text-decoration does not propagate into the textarea's text (it is
        // a replaced element), so underline must be set on the element itself.
        style={{ lineHeight: LINE_HEIGHT, textDecoration: box.underline ? 'underline' : undefined }}
        value={displayText}
        rows={1}
        placeholder={isSymbol ? undefined : t.objects.textbox.placeholder}
        aria-label={isSymbol ? t.objects.symbol.label : t.objects.textbox.content}
        aria-description={grouped ? chosenWord() : undefined}
        readOnly={isSymbol}
        tabIndex={isSymbol ? -1 : undefined}
        onFocus={(event) => {
          if (isSymbol) {
            event.currentTarget.blur()
            return
          }
          beforeEdit.current = box.text
          setDraft(box.text)
          setFocused(true)
        }}
        onChange={(event) => {
          if (!isSymbol) setDraft(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape') return
          // Esc ends the typing; the box stays chosen with the focus on its grip, where the arrow keys move it (T28.1).
          // An empty box goes away, and the focus stays on its page.
          const page = event.currentTarget.closest('.pages .page')
          const frame = grouped ? page?.querySelector<HTMLElement>('.group-frame:not([hidden])') : null
          if (draft.trim() && (gripRef.current ?? frame)) (gripRef.current ?? frame)!.focus({ preventScroll: true })
          else { event.currentTarget.blur(); keepFocusOnPage(page) }
        }}
        onBlur={(event) => {
          setFocused(false)
          // The settings bar lives in a portal, outside the textbox element.
          const staysInside =
            event.relatedTarget instanceof Node &&
            (event.currentTarget.closest('.textbox')?.contains(event.relatedTarget) === true ||
              barRef.current?.contains(event.relatedTarget) === true)
          commitText(!staysInside)
        }}
      />
      {tool === 'select' && !focused && (
        <div
          className="drag-surface"
          title={t.objects.textbox.dragSurface}
          onPointerDown={(event) => {
            // The drag surface is no text: the focus goes to the box's grip (keyOwner.clickFocus).
            if (clickFocus(TEXTBOX, { part: 'dragSurface', dragged: false }) === 'object') {
              if (gripRef.current) gripRef.current.focus({ preventScroll: true })
              else focusGrip.current = true
            }
            beginGesture(event, false)
          }}
          {...drag.pointer}
          onDoubleClick={() => {
            if (!isSymbol) textareaRef.current?.focus()
          }}
        />
      )}
      {selected && (
        <>
          {/* Moving works with every tool, also while typing: no switch to the selection tool. */}
          <button
            ref={gripRef}
            type="button"
            className="textbox-grip"
            data-bar-clear
            data-side={sides.grip}
            style={{ '--beside-top': `${sides.besideTop}px` } as CSSProperties}
            aria-label={t.objects.textbox.move}
            aria-description={isSymbol ? t.objects.textbox.moveSymbolKeys : t.objects.textbox.moveKeys}
            data-tip={t.objects.textbox.moveTip}
            onPointerDown={(event) => { event.currentTarget.focus({ preventScroll: true }); beginGesture(event, false) }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || isSymbol) return
              event.preventDefault()
              event.stopPropagation()
              textareaRef.current?.focus({ preventScroll: true })
            }}
            {...drag.pointer}
          >
            <Icon name="move" size={16} />
          </button>
          <button
            type="button"
            className="textbox-rotate"
            data-bar-clear
            aria-label={t.objects.textbox.rotate}
            data-side={sides.rotate}
            style={{ '--beside-top': `${sides.besideTop}px` } as CSSProperties}
            data-tip={t.objects.textbox.rotateTip(Math.round(rotation))}
            onPointerDown={(event) => beginGesture(event, true)}
            {...drag.pointer}
            onKeyDown={(event) => {
              const turn = arrowTurn(event)
              if (turn === null) return
              event.preventDefault()
              event.stopPropagation()
              turnBy(turn)
            }}
          >
            <RotationIcon clockwise />
          </button>
        </>
      )}
    </div>
  )
}
