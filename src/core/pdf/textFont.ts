// Core module: one text in several embedded fonts. The fonts are cut by script (Latin, Latin Extended), and the PDF standard
// fonts end at Western Europe, so „Łukasz“ takes its „Ł“ from another font file than the rest.
import { PDFHexString, setFontAndSize, showText, type PDFDocument, type PDFFont, type PDFOperator, type StandardFonts } from 'pdf-lib'
import { loadBundledFont } from '../fonts'

const characterSets = new WeakMap<PDFFont, Set<number>>()
const charactersOf = (font: PDFFont) => {
  let set = characterSets.get(font)
  if (!set) characterSets.set(font, (set = new Set(font.getCharacterSet())))
  return set
}
const has = (font: PDFFont, char: string) => charactersOf(font).has(char.codePointAt(0)!)
// Line breaks and tabs are layout, not glyphs.
const isLayout = (char: string) => char === '\n' || char === '\r'

/** What the drawing needs of a font: the chosen one first, then those that fill its gaps. */
export class TextFont {
  readonly fonts: readonly PDFFont[]
  constructor(fonts: readonly PDFFont[]) { this.fonts = fonts }
  /** The chosen font, as messages name it. */
  get name() { return this.fonts[0].name }

  /** Characters without a glyph, in text order and once each. */
  missing(text: string): string[] {
    return [...new Set([...text].filter(char => !isLayout(char) && !this.fonts.some(font => has(font, char))))]
  }
  runs(text: string): { font: PDFFont; text: string }[] {
    const runs: { font: PDFFont; text: string }[] = []
    for (const char of text) {
      const font = this.fonts.find(font => has(font, char)) ?? this.fonts[0], last = runs.at(-1)
      if (last?.font === font) last.text += char
      else runs.push({ font, text: char })
    }
    return runs
  }
  widthOfTextAtSize(text: string, size: number) {
    return this.runs(text).reduce((width, run) => width + run.font.widthOfTextAtSize(run.text, size), 0)
  }
}

const furtherSets = new Map<string, Promise<Set<number>>>()
/** The characters of a font file, so that a font that would not help is not embedded. */
function charactersIn(url: string): Promise<Set<number>> {
  let pending = furtherSets.get(url)
  if (!pending) {
    pending = Promise.all([import('@pdf-lib/fontkit'), loadBundledFont(url)])
      .then(([{ default: fontkit }, bytes]) => new Set(fontkit.create(bytes).characterSet))
      .catch(problem => { furtherSets.delete(url); throw problem })
    furtherSets.set(url, pending)
  }
  return pending
}

/** Embeds the font, and of `further` the files that have what it lacks of `text`. `embedded`: the document's fonts by name or file. */
export async function embedTextFont(doc: PDFDocument, main: { standard: StandardFonts } | { url: string }, further: readonly string[], text: string, embedded: Map<string, PDFFont>): Promise<TextFont> {
  const embed = async (key: string, url?: string) => {
    let font = embedded.get(key)
    if (!font) {
      if (url) doc.registerFontkit((await import('@pdf-lib/fontkit')).default)
      font = url ? await doc.embedFont(await loadBundledFont(url), { subset: true }) : await doc.embedFont(key)
      embedded.set(key, font)
    }
    return font
  }
  const fonts = ['url' in main ? await embed(main.url, main.url) : await embed(main.standard)]
  for (const url of further) {
    const missing = new TextFont(fonts).missing(text)
    if (!missing.length) break
    const characters = await charactersIn(url)
    if (missing.some(char => characters.has(char.codePointAt(0)!))) fonts.push(await embed(url, url))
  }
  return new TextFont(fonts)
}

/** Shows the runs one after another; the next line starts in the first font again. `keys`: the fonts' names in the resources. */
export function showRuns(font: TextFont, text: string, size: number, keys: ReadonlyMap<PDFFont, string>): PDFOperator[] {
  const main = font.fonts[0], runs = font.runs(text)
  const operators = runs.flatMap(run => [...(runs.length === 1 && run.font === main ? [] : [setFontAndSize(keys.get(run.font)!, size)]), showText(run.font.encodeText(run.text))])
  return runs.length && runs.at(-1)!.font !== main ? [...operators, setFontAndSize(keys.get(main)!, size)] : operators
}

/** Stands in for a `PDFFont` in pdf-lib's field layout, which measures and encodes one line at a time in one font. */
export function layoutFont(font: TextFont) {
  const main = font.fonts[0], lines = new Map<PDFHexString, string>()
  const stand = Object.create(main, {
    widthOfTextAtSize: { value: (text: string, size: number) => font.widthOfTextAtSize(text, size) },
    encodeText: { value: (text: string) => { const mark = PDFHexString.of(''); lines.set(mark, text); return mark } },
  }) as PDFFont
  /** Puts the real glyphs, each run in its font, where the layout marked a line. */
  const write = (operators: PDFOperator[], keys: ReadonlyMap<PDFFont, string>) => {
    let size = 0
    return operators.flatMap(operator => {
      const { name, args = [] } = operator as unknown as { name: string; args?: unknown[] }
      if (name === 'Tf') size = Number(String(args[1]))
      const text = lines.get(args[0] as PDFHexString)
      return text === undefined ? [operator] : showRuns(font, text, size, keys)
    })
  }
  return { font: stand, write }
}
