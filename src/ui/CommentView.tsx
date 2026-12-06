import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction } from 'react'
import { removeOverlay, updateOverlay } from '../core/commands'
import { COMMENT_PIN_SIZE, moveComment } from '../core/comments'
import type { EditorStore } from '../core/editorStore'
import type { Bounds } from '../core/images/geometry'
import type { CommentOverlay } from '../core/model'
import { commentNoteSide } from '../core/redactionImpact'
import type { GestureStep } from '../core/overlayGesture'
import { FloatingBar } from './FloatingBar'
import { nextInTabOrder } from './focusOrder'
import { Icon } from './Icon'
import type { Tool } from './tools'
import { useOverlayGesture } from './useOverlayGesture'

interface Props {
  comment: CommentOverlay
  /** 1-based number in reading order, shown on the pin and in the list. */
  number: number
  zoom: number
  pageSize: Bounds
  selected: boolean
  tool: Tool
  store: EditorStore
  onSelect: Dispatch<SetStateAction<string | null>>
  /** The note stands in the column beside the page (T25.3); without one only the pin shows, the note on hover or when opened. */
  inMargin: boolean
}

interface Point { x: number; y: number }

/** The widest note shown on hover beside the pin, in page points – the same box that decides whether a redaction drops the comment. */
const PREVIEW_MAX_WIDTH = 200
/** How far a press may wander, in screen pixels, and still be a click rather than a drag of the pin. */
const CLICK_SLOP = 4

/** A pin on the page; selecting it opens the note for editing. */
export function CommentView({ comment, number, zoom, pageSize, selected, tool, store, onSelect, inMargin }: Props) {
  const pinRef = useRef<HTMLButtonElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const [draft, setDraft] = useState<string | null>(null)
  const movable = tool === 'select' || tool === 'comment'
  const drag = useOverlayGesture(
    () => ({ zoom, version: store.getVersion(), tool, active: movable }),
    ({ data, dx, dy }: GestureStep<Point>) => moveComment(data, dx, dy, pageSize),
    (next) => {
      if (next.x !== comment.x || next.y !== comment.y) store.dispatch(updateOverlay(comment.id, { x: comment.x, y: comment.y }, next))
    },
  )
  const position = drag.shown ?? comment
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

  const size = COMMENT_PIN_SIZE * zoom
  // Without the column: the note's first line beside the pin on hover, so a comment reads as a note and not only as a number.
  const preview = comment.note.trim().split('\n')[0]?.trim() ?? ''
  return (
    <>
      <button
        ref={pinRef}
        type="button"
        className={`comment-pin${selected ? ' selected' : ''}`}
        data-comment-id={comment.id}
        aria-label={`Kommentar ${number}${comment.note ? `: ${comment.note.split('\n')[0]}` : ''}`}
        aria-expanded={selected}
        title={comment.note || 'Kommentar'}
        data-compact={!inMargin || undefined}
        style={{ left: position.x * zoom, top: (pageSize.height - position.y) * zoom, width: size, height: size, '--pin-font': `${11 * zoom}px` } as CSSProperties}
        onPointerDown={(event) => {
          event.stopPropagation()
          pressedAt.current = { x: event.clientX, y: event.clientY }
          if (movable && drag.begin(event, { x: comment.x, y: comment.y })) onSelect(comment.id)
          else onSelect(comment.id)
        }}
        {...drag.pointer}
        onFocus={(event) => {
          if (returning.current) return
          // Shift+Tab from what follows the pin comes back through the note, the mirror of Tab.
          const backwards = event.relatedTarget instanceof HTMLElement && event.relatedTarget === nextInTabOrder(event.currentTarget, barRef.current)
          onSelect(comment.id)
          if (backwards) requestAnimationFrame(() => [...barRef.current?.querySelectorAll<HTMLElement>('button') ?? []].at(-1)?.focus())
        }}
        onClick={(event) => {
          onSelect(comment.id)
          // The drag gesture keeps a press from focusing the pin: a click puts the focus in the note, a drag on the pin,
          // so what is typed next never reaches the tool shortcuts.
          const pressed = pressedAt.current
          pressedAt.current = null
          const dragged = event.detail !== 0 && pressed !== null && Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > CLICK_SLOP
          if (dragged) pinRef.current?.focus({ preventScroll: true })
          else requestAnimationFrame(typeInNote)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab' && !event.shiftKey && selected && textareaRef.current) {
            event.preventDefault()
            typeInNote()
          }
        }}
      >
        {number}
        {!selected && !inMargin && preview && <span className="comment-preview" aria-hidden="true" data-side={commentNoteSide(position.x, pageSize.width) === 'left' ? 'left' : undefined} style={{ fontSize: Math.max(12, 11 * zoom), maxWidth: `min(${Math.round(PREVIEW_MAX_WIDTH * Math.min(1, zoom))}px, 45vw)` }}>{preview}</span>}
      </button>
      {selected && (
        <FloatingBar anchor={pinRef} barRef={barRef} className="comment-popover" label={`Kommentar ${number}`} onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            backToPin()
          }
        }}>
          <textarea
            ref={textareaRef}
            aria-label="Kommentartext"
            placeholder="Notiz …"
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
          <div className="comment-actions">
            <button
              type="button"
              className="comment-delete"
              aria-label="Kommentar löschen"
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
              <Icon name="trash" size={16} className="tool-icon" />Löschen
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
              Fertig
            </button>
          </div>
        </FloatingBar>
      )}
    </>
  )
}
