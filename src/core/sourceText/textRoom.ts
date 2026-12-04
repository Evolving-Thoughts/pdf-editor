/** How much more text a paragraph can take, as an honest estimate for the
 * person typing: free lines below the block (see `room` of the block model)
 * plus the rest of the current last line, in characters of this paragraph. */
export interface RoomInput {
  /** Free lines below the original block. */
  room: number
  before: number
  after: number
  /** A one-line block never wraps; it only grows to the right. */
  single: boolean
  /** Usable line width. */
  width: number
  /** Free width on the current last line. */
  lastFree: number
  /** Mean advance of the paragraph's characters. */
  charWidth: number
}
export interface Room { lines: number; chars: number }

export function roomLeft(input: RoomInput): Room {
  const free = input.room + input.before - input.after
  if (free < 0 || !(input.charWidth > 0)) return { lines: 0, chars: 0 }
  const lines = input.single ? 0 : free
  return { lines, chars: Math.floor((lines * input.width + Math.max(0, input.lastFree)) / input.charWidth) }
}

/** Larger counts are rounded down to fives: it is an estimate, not a promise. */
const about = (chars: number) => (chars < 20 ? chars : chars - (chars % 5))

export function roomMessage({ lines, chars }: Room) {
  if (!lines && !chars) return 'Kein Platz für weitere Zeilen oder Zeichen'
  if (!lines) return `Kein Platz für weitere Zeilen · ca. ${about(chars)} Zeichen in dieser Zeile`
  return `Noch etwa ${lines} ${lines === 1 ? 'Zeile' : 'Zeilen'} Platz · ca. ${about(chars)} Zeichen`
}
