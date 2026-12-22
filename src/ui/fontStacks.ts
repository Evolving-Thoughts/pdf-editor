import type { OverlayFont } from '../core/model'

export const FONT_CSS: Record<OverlayFont, string> = {
  helvetica: 'Helvetica, Arial, sans-serif',
  times: "'Times New Roman', Times, serif",
  courier: "'Courier New', Courier, monospace",
  'noto-sans': "'Noto Sans', sans-serif",
  'noto-serif': "'Noto Serif', serif",
  'carlito': "'Carlito', sans-serif",
  // Letters Lato and Caveat have not come from Noto Sans, as in the export (`furtherFontUrls`).
  'lato': "'Lato', 'Noto Sans', sans-serif",
  'eb-garamond': "'EB Garamond', serif",
  'roboto-mono': "'Roboto Mono', monospace",
  'caveat': "'Caveat', 'Noto Sans', cursive",
  // Browsers have no ZapfDingbats; the box stores Unicode symbols anyway,
  // so the editor renders them with system fonts. Export maps to the font.
  zapfdingbats: 'system-ui, sans-serif',
}

/** The fonts a textbox can be set in, in the order of the font menus. */
export const FONT_OPTIONS: Array<{ value: OverlayFont; label: string }> = [
  { value: 'helvetica', label: 'Helvetica' },
  { value: 'times', label: 'Times' },
  { value: 'courier', label: 'Courier' },
  { value: 'noto-sans', label: 'Noto Sans' },
  { value: 'noto-serif', label: 'Noto Serif' },
  { value: 'carlito', label: 'Carlito' },
  { value: 'lato', label: 'Lato' },
  { value: 'eb-garamond', label: 'EB Garamond' },
  { value: 'roboto-mono', label: 'Roboto Mono' },
  { value: 'caveat', label: 'Caveat' },
]
