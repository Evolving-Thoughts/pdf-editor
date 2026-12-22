import type { OverlayFont, Textbox } from './model'
import { MessageError, msg } from '../i18n'
import noto_sans_plain from '@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'
import noto_sans_bold from '@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url'
import noto_sans_italic from '@fontsource/noto-sans/files/noto-sans-latin-400-italic.woff?url'
import noto_sans_boldItalic from '@fontsource/noto-sans/files/noto-sans-latin-700-italic.woff?url'
import noto_serif_plain from '@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff?url'
import noto_serif_bold from '@fontsource/noto-serif/files/noto-serif-latin-700-normal.woff?url'
import noto_serif_italic from '@fontsource/noto-serif/files/noto-serif-latin-400-italic.woff?url'
import noto_serif_boldItalic from '@fontsource/noto-serif/files/noto-serif-latin-700-italic.woff?url'
import carlito_plain from '@fontsource/carlito/files/carlito-latin-400-normal.woff?url'
import carlito_bold from '@fontsource/carlito/files/carlito-latin-700-normal.woff?url'
import carlito_italic from '@fontsource/carlito/files/carlito-latin-400-italic.woff?url'
import carlito_boldItalic from '@fontsource/carlito/files/carlito-latin-700-italic.woff?url'
import lato_plain from '@fontsource/lato/files/lato-latin-400-normal.woff?url'
import lato_bold from '@fontsource/lato/files/lato-latin-700-normal.woff?url'
import lato_italic from '@fontsource/lato/files/lato-latin-400-italic.woff?url'
import lato_boldItalic from '@fontsource/lato/files/lato-latin-700-italic.woff?url'
import eb_garamond_plain from '@fontsource/eb-garamond/files/eb-garamond-latin-400-normal.woff?url'
import eb_garamond_bold from '@fontsource/eb-garamond/files/eb-garamond-latin-700-normal.woff?url'
import eb_garamond_italic from '@fontsource/eb-garamond/files/eb-garamond-latin-400-italic.woff?url'
import eb_garamond_boldItalic from '@fontsource/eb-garamond/files/eb-garamond-latin-700-italic.woff?url'
import roboto_mono_plain from '@fontsource/roboto-mono/files/roboto-mono-latin-400-normal.woff?url'
import roboto_mono_bold from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff?url'
import roboto_mono_italic from '@fontsource/roboto-mono/files/roboto-mono-latin-400-italic.woff?url'
import roboto_mono_boldItalic from '@fontsource/roboto-mono/files/roboto-mono-latin-700-italic.woff?url'
import caveat_plain from '@fontsource/caveat/files/caveat-latin-400-normal.woff?url'
import caveat_bold from '@fontsource/caveat/files/caveat-latin-700-normal.woff?url'
import noto_sans_plain_ext from '@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url'
import noto_sans_bold_ext from '@fontsource/noto-sans/files/noto-sans-latin-ext-700-normal.woff?url'
import noto_sans_italic_ext from '@fontsource/noto-sans/files/noto-sans-latin-ext-400-italic.woff?url'
import noto_sans_boldItalic_ext from '@fontsource/noto-sans/files/noto-sans-latin-ext-700-italic.woff?url'
import noto_serif_plain_ext from '@fontsource/noto-serif/files/noto-serif-latin-ext-400-normal.woff?url'
import noto_serif_bold_ext from '@fontsource/noto-serif/files/noto-serif-latin-ext-700-normal.woff?url'
import noto_serif_italic_ext from '@fontsource/noto-serif/files/noto-serif-latin-ext-400-italic.woff?url'
import noto_serif_boldItalic_ext from '@fontsource/noto-serif/files/noto-serif-latin-ext-700-italic.woff?url'
import carlito_plain_ext from '@fontsource/carlito/files/carlito-latin-ext-400-normal.woff?url'
import carlito_bold_ext from '@fontsource/carlito/files/carlito-latin-ext-700-normal.woff?url'
import carlito_italic_ext from '@fontsource/carlito/files/carlito-latin-ext-400-italic.woff?url'
import carlito_boldItalic_ext from '@fontsource/carlito/files/carlito-latin-ext-700-italic.woff?url'
import lato_plain_ext from '@fontsource/lato/files/lato-latin-ext-400-normal.woff?url'
import lato_bold_ext from '@fontsource/lato/files/lato-latin-ext-700-normal.woff?url'
import lato_italic_ext from '@fontsource/lato/files/lato-latin-ext-400-italic.woff?url'
import lato_boldItalic_ext from '@fontsource/lato/files/lato-latin-ext-700-italic.woff?url'
import eb_garamond_plain_ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-normal.woff?url'
import eb_garamond_bold_ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-700-normal.woff?url'
import eb_garamond_italic_ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-400-italic.woff?url'
import eb_garamond_boldItalic_ext from '@fontsource/eb-garamond/files/eb-garamond-latin-ext-700-italic.woff?url'
import roboto_mono_plain_ext from '@fontsource/roboto-mono/files/roboto-mono-latin-ext-400-normal.woff?url'
import roboto_mono_bold_ext from '@fontsource/roboto-mono/files/roboto-mono-latin-ext-700-normal.woff?url'
import roboto_mono_italic_ext from '@fontsource/roboto-mono/files/roboto-mono-latin-ext-400-italic.woff?url'
import roboto_mono_boldItalic_ext from '@fontsource/roboto-mono/files/roboto-mono-latin-ext-700-italic.woff?url'
import caveat_plain_ext from '@fontsource/caveat/files/caveat-latin-ext-400-normal.woff?url'
import caveat_bold_ext from '@fontsource/caveat/files/caveat-latin-ext-700-normal.woff?url'

const assets = {
  'noto-sans': { plain: noto_sans_plain, bold: noto_sans_bold, italic: noto_sans_italic, boldItalic: noto_sans_boldItalic },
  'noto-serif': { plain: noto_serif_plain, bold: noto_serif_bold, italic: noto_serif_italic, boldItalic: noto_serif_boldItalic },
  'carlito': { plain: carlito_plain, bold: carlito_bold, italic: carlito_italic, boldItalic: carlito_boldItalic },
  'lato': { plain: lato_plain, bold: lato_bold, italic: lato_italic, boldItalic: lato_boldItalic },
  'eb-garamond': { plain: eb_garamond_plain, bold: eb_garamond_bold, italic: eb_garamond_italic, boldItalic: eb_garamond_boldItalic },
  'roboto-mono': { plain: roboto_mono_plain, bold: roboto_mono_bold, italic: roboto_mono_italic, boldItalic: roboto_mono_boldItalic },
  'caveat': { plain: caveat_plain, bold: caveat_bold, italic: caveat_plain, boldItalic: caveat_bold },
}
export type BundledFont = keyof typeof assets
/** Latin Extended („Ł“, „ő“, „ž“) of the same families, as Fontsource ships it apart: loaded only when a text needs it. */
const latinExt: Record<BundledFont, Record<'plain' | 'bold' | 'italic' | 'boldItalic', string>> = {
  'noto-sans': { plain: noto_sans_plain_ext, bold: noto_sans_bold_ext, italic: noto_sans_italic_ext, boldItalic: noto_sans_boldItalic_ext },
  'noto-serif': { plain: noto_serif_plain_ext, bold: noto_serif_bold_ext, italic: noto_serif_italic_ext, boldItalic: noto_serif_boldItalic_ext },
  'carlito': { plain: carlito_plain_ext, bold: carlito_bold_ext, italic: carlito_italic_ext, boldItalic: carlito_boldItalic_ext },
  'lato': { plain: lato_plain_ext, bold: lato_bold_ext, italic: lato_italic_ext, boldItalic: lato_boldItalic_ext },
  'eb-garamond': { plain: eb_garamond_plain_ext, bold: eb_garamond_bold_ext, italic: eb_garamond_italic_ext, boldItalic: eb_garamond_boldItalic_ext },
  'roboto-mono': { plain: roboto_mono_plain_ext, bold: roboto_mono_bold_ext, italic: roboto_mono_italic_ext, boldItalic: roboto_mono_boldItalic_ext },
  'caveat': { plain: caveat_plain_ext, bold: caveat_bold_ext, italic: caveat_plain_ext, boldItalic: caveat_bold_ext },
}
/** Who writes the letters a family has not: the PDF standard fonts end at Western Europe, Lato and Caveat a little later. */
const STAND_IN: Partial<Record<OverlayFont, BundledFont>> = { helvetica: 'noto-sans', times: 'noto-serif', courier: 'roboto-mono', lato: 'noto-sans', caveat: 'noto-sans' }
export const BUNDLED_FONTS = Object.keys(assets) as BundledFont[]
export function isBundledFont(font: OverlayFont): font is BundledFont {
  return Object.hasOwn(assets, font)
}
/** Caveat has no native italic; never synthesize a style that the PDF cannot reproduce. */
export function fontSupportsItalic(font: OverlayFont) { return font !== 'caveat' }
type FontStyle = Pick<Textbox, 'font' | 'bold' | 'italic'>
const variantOf = ({ bold, italic }: Omit<FontStyle, 'font'>) => bold ? (italic ? 'boldItalic' : 'bold') : (italic ? 'italic' : 'plain')
export function bundledFontUrl(box: FontStyle) {
  if (!isBundledFont(box.font)) throw new MessageError(msg('export.fontNotBundled'))
  return assets[box.font][variantOf({ bold: box.bold, italic: box.italic && fontSupportsItalic(box.font) })]
}
/** Further font files for letters the font itself has not, in the order to try them. */
export function furtherFontUrls(box: FontStyle): string[] {
  const variant = variantOf(box), standIn = STAND_IN[box.font]
  return [...(isBundledFont(box.font) ? [latinExt[box.font][variant]] : []), ...(standIn ? [assets[standIn][variant], latinExt[standIn][variant]] : [])]
}
const bytes = new Map<string, Promise<Uint8Array>>()
export function loadBundledFont(url: string): Promise<Uint8Array> {
  let pending = bytes.get(url)
  if (!pending) {
    pending = fetch(url).then(async response => {
      if (!response.ok) throw new MessageError(msg('export.fontLoad'))
      return new Uint8Array(await response.arrayBuffer())
    }).catch(error => { bytes.delete(url); throw error })
    bytes.set(url, pending)
  }
  return pending
}
