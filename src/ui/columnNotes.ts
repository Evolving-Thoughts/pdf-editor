import type { PinSpot } from '../core/commentPins'
import type { Bounds } from '../core/images/geometry'
import type { CommentOverlay } from '../core/model'
import { NOTE_GAP, NOTE_LINE, noteLine } from '../core/notePlace'
import { stackMargin } from '../core/pageMargin'
import { pagePointToScreen, textPointToScreen } from '../core/viewport'

/** The notes with text in the column: where each pin's line starts and where each note stands (screen pixels from the page's top left).
 * The labels of pending redactions keep clear of them (T26.8). */
export function columnNotes(comments: readonly CommentOverlay[], pins: ReadonlyMap<string, PinSpot>, zoom: number, pageSize: Bounds, pinPixels: number) {
  const shown = comments.filter(comment => noteLine(comment.note)).map(comment => {
    const spot = pins.get(comment.id)
    const { left, top } = spot ? textPointToScreen({ x: spot.left, y: spot.top }, zoom) : pagePointToScreen(comment, pageSize.height, zoom)
    return { comment, line: noteLine(comment.note), start: left + pinPixels + 2, middle: top + pinPixels / 2 }
  })
  const tops = stackMargin(shown.map(note => ({ id: note.comment.id, want: note.middle - NOTE_LINE / 2, height: NOTE_LINE })), { top: 0, bottom: pageSize.height * zoom }, NOTE_GAP)
  return { shown, tops }
}
