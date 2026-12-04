// The handwriting font for typed signatures: the bundled Caveat, the same file textboxes embed.
import { bundledFontUrl, loadBundledFont } from './fonts'
import { typedSignature, type GlyphFont, type Signature } from './signature'

let font: Promise<GlyphFont> | null = null

/** Loads Caveat once; a failed load can be tried again. */
export async function typedSignatureInCaveat(name: string, color: string): Promise<Signature> {
  font ??= Promise.all([import('@pdf-lib/fontkit'), loadBundledFont(bundledFontUrl({ font: 'caveat', bold: false, italic: false }))])
    .then(([{ default: fontkit }, bytes]) => fontkit.create(bytes) as unknown as GlyphFont)
    .catch(problem => { font = null; throw problem })
  return typedSignature(await font, name, color)
}
