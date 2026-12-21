import type { WatermarkOverlay } from '../core/model'
import { FONT_CSS } from './fontStacks'

/** A watermark on the page (T39.8): drawn over everything, never picked or moved here; its dialog changes it.
 *  SVG text stands on its baseline like the PDF's, and turns clockwise around its start like a textbox. */
export function WatermarkView({ mark, pageSize }: { mark: WatermarkOverlay; pageSize: { width: number; height: number } }) {
  const y = pageSize.height - mark.y
  return (
    <svg className="stroke-layer watermark-layer" viewBox={`0 0 ${pageSize.width} ${pageSize.height}`} aria-hidden="true" data-watermark={mark.id}>
      <text x={mark.x} y={y} transform={`rotate(${mark.rotation ?? 0} ${mark.x} ${y})`} fontFamily={FONT_CSS[mark.font]} fontWeight={mark.bold ? 'bold' : undefined}
        fontSize={mark.fontSize} fill={mark.color ?? '#000000'} fillOpacity={mark.opacity ?? 1} style={{ whiteSpace: 'pre' }}>{mark.text}</text>
    </svg>
  )
}
