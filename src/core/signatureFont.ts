// The handwriting font for typed signatures: the bundled Caveat, split by script as Fontsource ships it.
// Latin is the same file textboxes embed; the other parts load only when a name needs them.
import { bundledFontUrl, loadBundledFont } from './fonts'
import { fontParts, missingCharacters, typedSignature, type GlyphFont, type Signature } from './signature'
import latinExt from '@fontsource/caveat/files/caveat-latin-ext-400-normal.woff?url'
import cyrillic from '@fontsource/caveat/files/caveat-cyrillic-400-normal.woff?url'
import cyrillicExt from '@fontsource/caveat/files/caveat-cyrillic-ext-400-normal.woff?url'

const PARTS = [bundledFontUrl({ font: 'caveat', bold: false, italic: false }), latinExt, cyrillic, cyrillicExt]
const loaded: (Promise<GlyphFont> | undefined)[] = []

/** Loads one part once; a failed load can be tried again. */
function part(index: number): Promise<GlyphFont> {
  return loaded[index] ??= Promise.all([import('@pdf-lib/fontkit'), loadBundledFont(PARTS[index])])
    .then(([{ default: fontkit }, bytes]) => fontkit.create(bytes) as unknown as GlyphFont)
    .catch(problem => { loaded[index] = undefined; throw problem })
}

/** The name in Caveat, loading further parts in order until every character has a glyph or none is left. */
export async function typedSignatureInCaveat(name: string, color: string): Promise<Signature> {
  const fonts = [await part(0)]
  while (fonts.length < PARTS.length && missingCharacters(fonts, name.normalize('NFC')).length) fonts.push(await part(fonts.length))
  return typedSignature(fontParts(fonts), name, color)
}
