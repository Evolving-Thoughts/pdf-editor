import type { Choice } from './StylePicker'

/** Contour colours of drawn shapes, in the shape bar and the group bar. */
export const STROKE: Choice<string | null>[] = [
  { value: null, label: 'Keine Kontur' },
  { value: '#111111', label: 'Schwarz' },
  { value: '#2455c7', label: 'Blau' },
  { value: '#c72b32', label: 'Rot' },
]

const WEIGHTS = ['Dünn', 'Mittel', 'Dick']
/** Line widths of the shape tools; the marker draws wider. */
export const widths = (marker: boolean): Choice<number>[] =>
  (marker ? [12, 24, 36] : [1, 3, 6]).map((value, index) => ({ value, label: `${WEIGHTS[index]} · ${value} pt` }))
