import { chosenWord } from './usePageSelection'
import type { PinPreview } from './pinPreview'
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react'
import { addOverlay, removeOverlay, updateOverlay } from '../core/commands'
import { COMMENT_PIN_SIZE, createComment, moveComment } from '../core/comments'
import { besideComment, clearOfPins, type PinSpot, type SeenPin } from '../core/commentPins'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import type { CommentOverlay } from '../core/model'
import { commentNoteSide } from '../core/comments'
import type { GestureStep } from '../core/objectDrag'
import { FloatingBar } from './FloatingBar'
import { nextInTabOrder } from './focusOrder'
import { Icon } from './Icon'
import type { Tool } from './tools'
import { isLinked, linkTo, unlink, type NoteLink } from './noteLink'
import { useObjectDrag } from './useObjectDrag'
import { PageMoveButton } from './PageMoveButton'
import { pressOf } from './focusPlace'
import { besideText } from '../core/pageMargin'
import type { GlyphBox } from '../core/textCover'
import { textWidth } from './labelSize'
import { clickFocus, objectKind } from '../core/keyOwner'
import { pagePointToScreen, textRectToScreen } from '../core/viewport'
import { t } from '../i18n'

interface Props {
  comment: CommentOverlay
  /** 1-based number in reading order, shown on the pin and in the list. */
  number: number
  zoom: number
  pageSize: Bounds
  selected: boolean
  /** Part of a selected group (T26.16): marked, but without its own handles and bar. */
  grouped?: boolean
  tool: Tool
  store: EditorStore
  onSelect: Dispatch<SetStateAction<string | null>>
  /** The note stands in the column beside the page (T25.3); without one only the pin shows, the note on hover or when opened. */
  inMargin: boolean
  /** Where the pin is drawn (T26.6, page points from the top left): beside the words or another pin, while its point stays. */
  spot?: PinSpot
  /** The comments of the page: a pin set or dropped keeps off them. */
  pins: readonly CommentOverlay[]
  /** The pin as seen at this zoom, so „Neuer Kommentar daneben“ keeps the drawn pins apart. */
  seen: SeenPin
  link: NoteLink
  onLink: Dispatch<SetStateAction<NoteLink>>
  /** The page's words (page points from the top left): without the column the note on hover stands beside them (T26.8). */
  words?: readonly GlyphBox[]
  /** Where the pin is shown while dragged, for the notes beside the page (T27.7). */
  preview?: PinPreview
}

interface Point { x: number; y: number }

/** The widest note shown on hover beside the pin, in page points – the same box that decides whether a redaction drops the comment. */
const PREVIEW_MAX_WIDTH = 200
/** How far a press may wander, in screen pixels, and still be a click rather than a drag of the pin. */
const CLICK_SLOP = 4
const COMMENT = objectKind('data-comment-id')

/** A pin on the page; selecting it opens the note for editing. */
export function CommentView({ comment, number, zoom, pageSize, selected, grouped = false, tool, store, onSelect, inMargin, spot, pins, seen, link, onLink, words = [], preview: pinPreview }: Props) {
  const pinRef = useRef<HTMLButtonElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const movable = tool === 'select' || tool === 'comment'
  // The pin as drawn; a drag starts there, so it never jumps back to its point first.
  const shownAt: Point = spot ? { x: spot.left, y: pageSize.height - spot.top } : comment
  const dragStart = useRef<Point | null>(null)
  const drag = useObjectDrag({
    id: comment.id,
    scene: () => ({ zoom, version: store.getVersion(), tool, active: movable }),
    next: ({ data, dx, dy }: GestureStep<Point>) => moveComment(data, dx, dy, pageSize),
    commit: (next) => {
      const start = dragStart.current
      dragStart.current = null
      if (start && next.x === start.x && next.y === start.y) return
      const placed = clearOfPins(next, pins.filter(other => other.id !== comment.id), pageSize, seen)
      if (placed.x !== comment.x || placed.y !== comment.y) store.dispatch(updateOverlay(comment.id, { x: comment.x, y: comment.y }, placed))
    },
    carry: () => ({ ids: [comment.id], layer: 'overlay' }),
  })
  const position = drag.shown ?? shownAt
  const dragDx = drag.shown ? drag.shown.x - shownAt.x : 0, dragDy = drag.shown ? drag.shown.y - shownAt.y : 0
  useEffect(() => {
    if (!pinPreview) return
    if (dragDx || dragDy) pinPreview.show([comment.id], { dx: dragDx, dy: dragDy })
    else pinPreview.hide([comment.id])
  }, [pinPreview, comment.id, dragDx, dragDy])
  useEffect(() => () => pinPreview?.hide([comment.id]), [pinPreview, comment.id])
  const beside = !drag.shown && spot?.kind === 'beside-text'
  const shownNote = draft ?? comment.note
  const typing = draft !== null && draft !== comment.note
  useEffect(() => { if (typing) store.typed.set(comment.id, draft ?? '') }, [typing, draft, comment.id, store])
  useEffect(() => { if (typing) return () => store.typed.clear(comment.id) }, [typing, comment.id, store])

  // A new, empty comment opens straight into typing.
  useEffect(() => {
    if (selected && comment.note === '') textareaRef.current?.focus({ preventScroll: true })
  }, [selected, comment.note])

  const latest = useRef({ draft, comment })
  useLayoutEffect(() => { latest.current = { draft, comment } })
  const commit = (leaving: boolean) => {
    const { draft: typed, comment: current } = latest.current
    latest.current = { draft: null, comment: current }
    setDraft(null)
    if (!store.state.overlays.some(overlay => overlay.id === current.id)) return
    const note = typed ?? current.note
    if (leaving && note.trim() === '') {
      // An empty note is no comment: leaving it removes the pin.
      store.dispatch(removeOverlay(current))
      onSelect(selectedId => selectedId === current.id ? null : selectedId)
      return
    }
    if (note !== current.note) store.dispatch(updateOverlay(current.id, { note: current.note }, { note }))
  }
  // Deselecting by clicking elsewhere removes the popover before its textarea
  // could blur: keep what was typed instead of losing it.
  const commitRef = useRef(commit)
  useLayoutEffect(() => { commitRef.current = commit })
  // Only a typed draft is saved here: StrictMode's trial cleanup of a fresh pin must not remove it.
  useEffect(() => {
    if (!selected) return
    return () => { if (latest.current.draft !== null) commitRef.current(false) }
  }, [selected])
  // Once deselected, an empty note is no comment: the pin goes away.
  const wasSelected = useRef(selected)
  useEffect(() => {
    const was = wasSelected.current
    wasSelected.current = selected
    if (!was || selected) return
    const current = store.state.overlays.find(overlay => overlay.id === comment.id)
    if (current && 'note' in current && current.note.trim() === '') store.dispatch(removeOverlay(current))
  }, [selected, comment.id, store])

  // Closing the note puts the focus back on its pin; that focus must not open the note again.
  const returning = useRef(false)
  const pressedAt = useRef<Point | null>(null)
  const pressedBy = useRef<string | null>(null)
  /** The last press was beside the pin and set a new one: the click and focus that follow it belong to that one. */
  const pressedBeside = useRef(false)
  const backToPin = () => {
    returning.current = true
    pinRef.current?.focus({ preventScroll: true })
    returning.current = false
    onSelect(current => current === comment.id ? null : current)
  }
  /** Tab past the end of the note goes on where Tab after the pin would go: the note belongs right after its pin. */
  const pastNote = () => {
    const pin = pinRef.current
    const next = pin && nextInTabOrder(pin, barRef.current)
    onSelect(current => current === comment.id ? null : current)
    if (next) next.focus()
    else pin?.focus()
  }

  /** Into the note from the keyboard: the caret at the end, ready to go on writing. */
  const typeInNote = () => {
    const field = textareaRef.current
    if (!field) return
    field.focus()
    field.setSelectionRange(field.value.length, field.value.length)
  }
  /** A tap on a pin with a note (T27.1): the caret at the start, so a tap meant for a new comment never adds to this one. */
  const editFromStart = () => {
    const field = textareaRef.current
    if (!field) return
    field.focus()
    field.setSelectionRange(0, 0)
    field.scrollTop = 0
  }

  const size = COMMENT_PIN_SIZE * zoom
  // Without the column: the note's first line beside the pin on hover, so a comment reads as a note and not only as a number.
  const preview = comment.note.trim().split('\n')[0]?.trim() ?? ''
  const previewSize = Math.max(12, 11 * zoom)
  const hovered = link.hover === comment.id && !drag.shown
  // Beside the lines, never over them (T26.8): placed when the pointer is on the pin, relative to the pin.
  const previewAt = useMemo(() => {
    if (!hovered || inMargin || !preview || selected) return null
    const pin = Math.max(seen.size * zoom, size), { left, top } = pagePointToScreen({ x: position.x, y: position.y }, pageSize.height, zoom)
    const anchor = { left, top, right: left + pin, bottom: top + pin }
    const maxWidth = Math.min(Math.round(PREVIEW_MAX_WIDTH * Math.min(1, zoom)), window.innerWidth * 0.45)
    const box = { width: Math.min(maxWidth, Math.ceil(textWidth(preview, previewSize)) + 18), height: Math.ceil(previewSize * 1.4) + 6 }
    const text = words.map(word => { const at = textRectToScreen(word, zoom); return { left: at.left - 1, top: at.top - 2, right: at.right + 1, bottom: at.bottom + 2 } })
    const spot = besideText(anchor, box, text, { width: pageSize.width * zoom, height: pageSize.height * zoom })
    return spot && { left: spot.left - left, top: spot.top - top, width: spot.right - spot.left }
  }, [hovered, inMargin, preview, selected, seen.size, zoom, size, position.x, position.y, pageSize, words, previewSize])
  return (
    <>
      <button
        ref={pinRef}
        type="button"
        className={`comment-pin${selected ? ' selected' : ''}`}
        data-comment-id={comment.id}
        aria-description={grouped ? chosenWord() : undefined}
        data-grouped={grouped || undefined}
        data-linked={isLinked(link, comment.id) || undefined}
        data-beside={beside || undefined}
        aria-label={t.objects.comment.pin(number, comment.note ? comment.note.split('\n')[0] : undefined)}
        aria-expanded={selected}
        title={comment.note || t.objects.comment.word}
        data-compact={!inMargin || undefined}
        style={{ ...pagePointToScreen(position, pageSize.height, zoom), width: size, height: size, '--pin-font': `${11 * zoom}px` } as CSSProperties}
        onPointerDown={(event) => {
          // A touch beside the pin as seen while commenting sets a new pin (core pressOwner): the page takes it.
          pressedBeside.current = pressOf(event, { tool }).kind === 'paper'
          if (pressedBeside.current) return
          pressedAt.current = { x: event.clientX, y: event.clientY }
          pressedBy.current = event.pointerType
          dragStart.current = { ...shownAt }
          if (movable && drag.begin(event, shownAt)) onSelect(comment.id)
          else onSelect(comment.id)
        }}
        {...drag.pointer}
        onPointerEnter={() => onLink(linkTo('hover', comment.id))}
        onPointerLeave={() => onLink(unlink('hover', comment.id))}
        onBlur={() => onLink(unlink('focus', comment.id))}
        onFocus={(event) => {
          onLink(linkTo('focus', comment.id))
          if (returning.current || pressedBeside.current) return
          // Shift+Tab from what follows the pin comes back through the note, the mirror of Tab.
          const backwards = event.relatedTarget instanceof HTMLElement && event.relatedTarget === nextInTabOrder(event.currentTarget, barRef.current)
          onSelect(comment.id)
          if (backwards) requestAnimationFrame(() => [...barRef.current?.querySelectorAll<HTMLElement>('button') ?? []].at(-1)?.focus())
        }}
        onClick={(event) => {
          if (pressedBeside.current) { pressedBeside.current = false; return }
          onSelect(comment.id)
          // The drag gesture keeps a press from focusing the pin: a click puts the focus in the note, a drag on the pin,
          // so what is typed next never reaches the tool shortcuts.
          const pressed = pressedAt.current
          pressedAt.current = null
          const dragged = event.detail !== 0 && pressed !== null && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_SLOP
          const tapped = pressedBy.current === 'touch' && comment.note.trim() !== ''
          pressedBy.current = null
          if (clickFocus(COMMENT, { part: 'text', dragged }) === 'object') pinRef.current?.focus({ preventScroll: true })
          else requestAnimationFrame(tapped ? editFromStart : typeInNote)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab' && !event.shiftKey && selected && textareaRef.current) {
            event.preventDefault()
            typeInNote()
          }
        }}
      >
        {number}
        {!selected && !inMargin && preview && <span className="comment-preview" aria-hidden="true" data-side={!previewAt && commentNoteSide(position.x, pageSize.width) === 'left' ? 'left' : undefined}
          data-placed={previewAt ? 'beside' : undefined}
          style={{ fontSize: previewSize, maxWidth: `min(${Math.round(PREVIEW_MAX_WIDTH * Math.min(1, zoom))}px, 45vw)`, ...(previewAt ? { left: previewAt.left, top: previewAt.top, right: 'auto', width: previewAt.width, boxSizing: 'border-box' } : {}) }}>{preview}</span>}
      </button>
      {beside && (() => {
        // The pin stands beside its point: a dot marks the point, a fine line leads to the pin.
        const middle = Math.max(size, 16) / 2
        const point = pagePointToScreen(comment, pageSize.height, zoom), pin = pagePointToScreen(position, pageSize.height, zoom)
        const from = { x: point.left, y: point.top }
        const to = { x: pin.left + middle, y: pin.top + middle }
        return <svg className="comment-anchor" aria-hidden="true" data-linked={isLinked(link, comment.id) || selected || undefined}>
          <line x1={from.x} y1={from.y} x2={to.x} y2={to.y} />
          <circle cx={from.x} cy={from.y} r={2} />
        </svg>
      })()}
      {selected && (
        <FloatingBar anchor={pinRef} barRef={barRef} className="comment-popover" label={t.objects.comment.named(number)} onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            backToPin()
          }
        }}>
          <p className="comment-head">{comment.note.trim() ? t.objects.comment.edit(number) : t.objects.comment.named(number)}</p>
          <textarea
            ref={textareaRef}
            aria-label={t.objects.comment.text}
            placeholder={t.objects.comment.placeholder}
            value={shownNote}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); backToPin() }
              if (event.key === 'Tab' && event.shiftKey) { event.preventDefault(); pinRef.current?.focus() }
            }}
            onBlur={(event) => {
              const staysInside = event.relatedTarget instanceof Node &&
                (barRef.current?.contains(event.relatedTarget) === true || pinRef.current?.contains(event.relatedTarget) === true)
              commit(!staysInside)
            }}
          />
          <button
            type="button"
            className="comment-beside"
            onClick={() => {
              // Right below the pin as drawn, touching no pin – this one's point included.
              const next = createComment(comment.pageId, besideComment(shownAt, pins, pageSize, seen), pageSize)
              store.dispatch(addOverlay(next))
              onSelect(next.id)
            }}
          >
            <Icon name="plus" size={16} className="tool-icon" />{t.objects.comment.beside}
          </button>
          <div className="comment-actions">
            <PageMoveButton ids={[comment.id]} layer="overlay" />
            <button
              type="button"
              className="comment-delete"
              aria-label={t.objects.comment.delete}
              onPointerDown={(event) => event.preventDefault()}
              onClick={(event) => {
                // From the keyboard the focus goes on to what follows the pin, not to the start of the page.
                const next = event.detail === 0 && pinRef.current ? nextInTabOrder(pinRef.current, barRef.current) : null
                setDraft(null)
                store.dispatch(removeOverlay(comment))
                onSelect(null)
                next?.focus()
              }}
            >
              <Icon name="trash" size={16} className="tool-icon" />{t.objects.comment.deleteShort}
            </button>
            <button
              type="button"
              onClick={(event) => {
                commit(true)
                // A pointer leaves the focus where it is; the keyboard returns to the pin.
                if (event.detail === 0 && store.state.overlays.some(overlay => overlay.id === comment.id)) backToPin()
                else onSelect(current => current === comment.id ? null : current)
              }}
              onKeyDown={(event) => {
                if (event.key === 'Tab' && !event.shiftKey) { event.preventDefault(); pastNote() }
              }}
            >
              {t.objects.comment.done}
            </button>
          </div>
        </FloatingBar>
      )}
    </>
  )
}
