import { Icon } from './Icon'
import type { Bounds } from '../core/images/geometry'
import { placeChips, type Band, type Chip, type PageMargin } from '../core/pageMargin'
import { pageRectOf, type ScreenRect } from '../core/rects'
import type { Redaction } from '../core/redactions'
import type { GlyphBox } from '../core/textCover'
import type { AreaText } from '../core/pendingRedactions'
import { textWidth } from './labelSize'
import { CUT_WARNING } from '../core/redactionImpact'
import { pageRectToScreen, textRectToScreen } from '../core/viewport'
import { say } from '../i18n'

/** Badge: 12 px text at weight 600, icon 14, gap 4, padding 6 each side, 1 px ring. */
const BADGE_HEIGHT = 22
const badgeWidth = (words: string) => Math.ceil(textWidth(words, 12, 600)) + 34

const screenBox = (area: Pick<Redaction, 'x' | 'y' | 'width' | 'height'>, zoom: number, pageHeight: number, out = 0): ScreenRect => {
  const box = pageRectToScreen(pageRectOf(area), pageHeight, zoom)
  return { left: box.left - out, top: box.top - out, right: box.right - out, bottom: box.bottom - out }
}

/**
 * „Schneidet ein Wort an“ (CUT_WARNING) at pending areas that cut text (T26.8): never on a line. In the column beside
 * the page when it is wide enough (clear of the notes there), else on free paper near the area, else a bar at the page edge.
 * For screen readers the area itself says it (`aria-describedby` in RedactionView).
 */
export function RedactionLabels({ marks, text, zoom, pageSize, margin, words, taken, moving, lifted }: {
  marks: readonly Redaction[]
  text: (id: string) => AreaText
  zoom: number
  pageSize: Bounds
  /** The free column right of the page, if any. */
  margin: PageMargin
  /** The page's words, in page points from the top left. */
  words: readonly GlyphBox[]
  /** Stretches of the column the notes stand in. */
  taken: readonly Band[]
  /** The area being moved: its label waits until it is set down. */
  moving: string | null
  lifted: boolean
}) {
  const labels = marks.flatMap(mark => {
    const under = text(mark.id)
    if (under.kind !== 'measured' || under.cover !== 'partial' || mark.id === moving) return []
    const label = say(CUT_WARNING)
    return [{ id: mark.id, label, reach: screenBox(under.snapped, zoom, pageSize.height, 1.5), width: badgeWidth(label) }]
  })
  if (!labels.length) return null
  const width = pageSize.width * zoom, height = pageSize.height * zoom
  const column = margin.kind === 'column' && labels.every(label => label.width <= margin.width) ? margin : { kind: 'none' as const }
  const obstacles: ScreenRect[] = [
    ...words.map(word => { const at = textRectToScreen(word, zoom); return { left: at.left - 1, top: at.top - 2, right: at.right + 1, bottom: at.bottom + 2 } }),
    ...marks.map(mark => screenBox(mark, zoom, pageSize.height, 1)),
    ...labels.map(label => label.reach),
  ]
  const chips: Chip[] = labels.map(label => ({ id: label.id, block: label.reach, line: label.reach, width: label.width, height: BADGE_HEIGHT }))
  const places = placeChips(chips, obstacles, { width, height }, column, taken)
  return (
    <div className="redaction-labels" aria-hidden="true" data-lifted={lifted || undefined}>
      {column.kind === 'column' && <svg className="redaction-label-leaders" width={column.left} height={height}>
        {labels.map(label => {
          const place = places.get(label.id)
          if (place?.kind !== 'margin') return null
          const from = label.reach.top + Math.min(8, (label.reach.bottom - label.reach.top) / 2)
          return <path key={label.id} d={`M${label.reach.right} ${from}H${width + 4}L${column.left - 2} ${place.top + BADGE_HEIGHT / 2}`} />
        })}
      </svg>}
      {labels.map(label => {
        const place = places.get(label.id)
        if (!place || place.kind === 'none') return null
        if (place.kind === 'mark') return <span key={label.id} className="redaction-cut-mark" data-redaction-id={label.id}
          style={{ left: place.box.left, top: place.box.top, width: place.box.right - place.box.left, height: place.box.bottom - place.box.top }} />
        const at = place.kind === 'margin' ? { left: column.kind === 'column' ? column.left : 0, top: place.top } : { left: place.box.left, top: place.box.top }
        return <span key={label.id} className="redaction-cut-badge" data-place={place.kind} data-redaction-id={label.id} style={{ ...at, height: BADGE_HEIGHT }}>
          <Icon name="warning" size={14} />{label.label}
        </span>
      })}
    </div>
  )
}
