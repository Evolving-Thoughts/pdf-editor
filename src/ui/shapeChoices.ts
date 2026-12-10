import type { Choice } from './StylePicker'
import { t } from '../i18n'

/** Contour colours of drawn shapes, in the shape bar and the group bar. */
export const stroke = (): Choice<string | null>[] => [
  { value: null, label: t.objects.shape.noStroke },
  { value: '#111111', label: t.objects.colors.black },
  { value: '#2455c7', label: t.objects.colors.blue },
  { value: '#c72b32', label: t.objects.colors.red },
]

/** Thin, medium, thick. */
export const weightWords = () => [t.objects.weights.thin, t.objects.weights.medium, t.objects.weights.thick]
/** Line widths of the shape tools; the marker draws wider. */
export const widths = (marker: boolean): Choice<number>[] =>
  (marker ? [12, 24, 36] : [1, 3, 6]).map((value, index) => ({ value, label: t.objects.weighted(weightWords()[index], value) }))
