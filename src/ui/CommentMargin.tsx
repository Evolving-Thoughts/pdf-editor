import { useSyncExternalStore, type Dispatch, type SetStateAction } from 'react'
import type { PinSpot } from '../core/commentPins'
import type { Bounds } from '../core/images/geometry'
import type { CommentOverlay } from '../core/model'
import { NOTE_LINE, STRIP_GAP, noteLine, type NotePlace } from '../core/notePlace'
import { columnNotes } from './columnNotes'
import { isLinked, linkTo, unlink, type NoteLink } from './noteLink'
import type { PinPreview } from './pinPreview'

const still = { subscribe: () => () => {}, getVersion: () => 0 }

/** The pins as the reader sees them while some are dragged: shifted by the preview (page points; spots count from the top). */
function previewed(comments: readonly CommentOverlay[], pins: ReadonlyMap<string, PinSpot>, preview?: PinPreview) {
  if (!preview || !comments.some(comment => preview.step(comment.id))) return { comments, pins }
  const moved = new Map(pins)
  const shown = comments.map(comment => {
    const step = preview.step(comment.id), spot = pins.get(comment.id)
    if (!step) return comment
    if (spot) moved.set(comment.id, { ...spot, left: spot.left + step.dx, top: spot.top - step.dy })
    return { ...comment, x: comment.x + step.dx, y: comment.y + step.dy }
  })
  return { comments: shown, pins: moved }
}

/**
 * The notes of a page in the column right of it (T25.3): on the page only the pins, each note beside the page at its pin's
 * height with a fine line to the pin, stacked where they would meet. For screen readers the pins carry the notes.
 */
export function CommentMargin({ comments: placed, numbers, zoom, pageSize, margin, selectedId, interactive, lifted, onSelect, pins: placedPins, pinPixels, link, onLink, preview }: {
  comments: readonly CommentOverlay[]
  numbers?: ReadonlyMap<string, number>
  zoom: number
  pageSize: Bounds
  margin: Extract<NotePlace, { kind: 'column' }>
  selectedId: string | null
  /** Clicking a note opens it like its pin (not while drawing or redacting). */
  interactive: boolean
  lifted: boolean
  onSelect: Dispatch<SetStateAction<string | null>>
  /** Where each pin is drawn (T26.6), in page points from the top left. */
  pins: ReadonlyMap<string, PinSpot>
  /** The pin's edge as seen. */
  pinPixels: number
  link: NoteLink
  onLink: Dispatch<SetStateAction<NoteLink>>
  preview?: PinPreview
}) {
  useSyncExternalStore(preview?.subscribe ?? still.subscribe, preview?.getVersion ?? still.getVersion)
  const { comments, pins } = previewed(placed, placedPins, preview)
  const width = pageSize.width * zoom, height = pageSize.height * zoom
  const { shown, tops } = columnNotes(comments, pins, zoom, pageSize, pinPixels)
  if (!shown.length) return null
  const edge = width + 4
  return (
    <div className="comment-margin" aria-hidden="true" data-lifted={lifted || undefined} style={{ width: margin.left + margin.width, height }}>
      <svg className="comment-leaders" width={margin.left} height={height}>
        {shown.map(note => {
          const end = tops.get(note.comment.id)! + NOTE_LINE / 2, id = note.comment.id
          return <path key={id} data-strong={isLinked(link, id) || id === selectedId || !!preview?.step(id) || undefined}
            d={`M${Math.min(note.start, edge)} ${note.middle}H${edge}L${margin.left - 2} ${end}`} />
        })}
      </svg>
      {shown.map(note => {
        const id = note.comment.id
        return (
          <div key={id} className="margin-note" data-comment-id={id} data-selected={id === selectedId || undefined} data-linked={isLinked(link, id) || undefined} data-interactive={interactive || undefined}
            data-moving={!!preview?.step(id) || undefined}
            style={{ left: margin.left, top: tops.get(id), maxWidth: margin.width, height: NOTE_LINE }}
            onPointerEnter={() => onLink(linkTo('hover', id))} onPointerLeave={() => onLink(unlink('hover', id))}
            onPointerDown={event => {
              if (!interactive) return
              // Opens the note at its pin; the pin keeps the keyboard focus order.
              event.preventDefault()
              event.stopPropagation()
              onSelect(id)
            }}>
            <span className="margin-note-number">{numbers?.get(id) ?? ''}</span>
            <span className="margin-note-text">{note.line}</span>
          </div>
        )
      })}
    </div>
  )
}

/**
 * The notes of a page in a strip under it (T26.7), where the column beside it has no room (768 with the panel, 1280 with the
 * panel, phones) or the page has more notes than the column holds: one row per note in pin order, number and first line.
 * A tap opens the pin; the pin and its row light up together. For screen readers and the keyboard the pins carry the notes.
 */
export function NoteStrip({ comments, numbers, height, selectedId, interactive, lifted, onOpen, link, onLink, preview }: {
  comments: readonly CommentOverlay[]
  numbers?: ReadonlyMap<string, number>
  /** The room under the page, gap included (`NotePlace` strip). */
  height: number
  selectedId: string | null
  interactive: boolean
  lifted: boolean
  onOpen: (id: string) => void
  link: NoteLink
  onLink: Dispatch<SetStateAction<NoteLink>>
  preview?: PinPreview
}) {
  // The strip lists by number, which changes only on the drop: while pins are dragged their rows light up with them.
  useSyncExternalStore(preview?.subscribe ?? still.subscribe, preview?.getVersion ?? still.getVersion)
  const rows = comments.map(comment => ({ id: comment.id, number: numbers?.get(comment.id) ?? 0, line: noteLine(comment.note) }))
    .filter(row => row.line).sort((a, b) => a.number - b.number)
  if (!rows.length) return null
  const row = (height - STRIP_GAP - 2) / rows.length
  return (
    <div className="note-strip" aria-hidden="true" data-lifted={lifted || undefined} style={{ marginTop: STRIP_GAP, height: height - STRIP_GAP }}>
      {rows.map(({ id, number, line }) => (
        <div key={id} className="note-strip-row" data-comment-id={id} data-selected={id === selectedId || undefined} data-linked={isLinked(link, id) || !!preview?.step(id) || undefined}
          data-moving={!!preview?.step(id) || undefined}
          data-interactive={interactive || undefined} style={{ height: row }}
          onPointerEnter={event => { if (event.pointerType === 'mouse') onLink(linkTo('hover', id)) }} onPointerLeave={() => onLink(unlink('hover', id))}
          onClick={() => { if (interactive) onOpen(id) }}>
          <span className="margin-note-number">{number || ''}</span>
          <span className="note-strip-text">{line}</span>
        </div>
      ))}
    </div>
  )
}
