import type { Dispatch, SetStateAction } from 'react'
import type { PinSpot } from '../core/commentPins'
import type { Bounds } from '../core/images/geometry'
import type { CommentOverlay } from '../core/model'
import { stackMargin, type PageMargin } from '../core/pageMargin'
import { isLinked, linkTo, unlink, type NoteLink } from './noteLink'

/** One line of a note in the column, two in a narrow one; the same for every note, so the stack is known before it is drawn. */
const NOTE_LINE = 24, NOTE_TWO_LINES = 40, NARROW = 150

/** First line of a note, as the pin's name and the column show it. */
const noteLine = (note: string) => note.trim().split('\n')[0]?.trim() ?? ''

/**
 * The notes of a page in the column right of it (T25.3): on the page only the pins, each note beside the page at its pin's
 * height with a fine line to the pin, stacked where they would meet. For screen readers the pins carry the notes.
 */
export function CommentMargin({ comments, numbers, zoom, pageSize, margin, selectedId, interactive, lifted, onSelect, pins, pinPixels, link, onLink }: {
  comments: readonly CommentOverlay[]
  numbers?: ReadonlyMap<string, number>
  zoom: number
  pageSize: Bounds
  margin: Extract<PageMargin, { kind: 'column' }>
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
}) {
  const NOTE_HEIGHT = margin.width < NARROW ? NOTE_TWO_LINES : NOTE_LINE
  const width = pageSize.width * zoom, height = pageSize.height * zoom
  const pin = pinPixels
  const shown = comments.filter(comment => noteLine(comment.note)).map(comment => {
    const spot = pins.get(comment.id)
    const left = (spot?.left ?? comment.x) * zoom, top = (spot ? spot.top : pageSize.height - comment.y) * zoom
    return { comment, line: noteLine(comment.note), start: left + pin + 2, middle: top + pin / 2 }
  })
  if (!shown.length) return null
  const tops = stackMargin(shown.map(note => ({ id: note.comment.id, want: note.middle - NOTE_LINE / 2, height: NOTE_HEIGHT })), { top: 0, bottom: height })
  const edge = width + 4
  return (
    <div className="comment-margin" aria-hidden="true" data-lines={NOTE_HEIGHT === NOTE_TWO_LINES ? 2 : undefined} data-lifted={lifted || undefined} style={{ width: margin.left + margin.width, height }}>
      <svg className="comment-leaders" width={margin.left} height={height}>
        {shown.map(note => {
          const end = tops.get(note.comment.id)! + NOTE_LINE / 2, id = note.comment.id
          return <path key={id} data-strong={isLinked(link, id) || id === selectedId || undefined}
            d={`M${Math.min(note.start, edge)} ${note.middle}H${edge}L${margin.left - 2} ${end}`} />
        })}
      </svg>
      {shown.map(note => {
        const id = note.comment.id
        return (
          <div key={id} className="margin-note" data-comment-id={id} data-selected={id === selectedId || undefined} data-linked={isLinked(link, id) || undefined} data-interactive={interactive || undefined}
            style={{ left: margin.left, top: tops.get(id), maxWidth: margin.width, height: NOTE_HEIGHT }}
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
