/**
 * Words the PDF format itself writes into every file: they say nothing about its content. The cross-check leaves out only
 * a name that is exactly one of these (`/Resources` for the redacted „sources“); a program's own names stay searched.
 */
import { CFF_STANDARD_STRINGS } from './cffStandardStrings'

/** Keys and structural values of ISO 32000. */
const NAMES = new Set(`
Type Subtype Length Filter DecodeParms DP FlateDecode Fl DCTDecode DCT LZWDecode LZW ASCIIHexDecode AHx ASCII85Decode A85 RunLengthDecode RL
CCITTFaxDecode CCF JBIG2Decode JPXDecode Crypt Predictor Columns Colors EarlyChange ObjStm XRef First Last Index Size Prev Root Info ID Extends
Catalog Pages Page Kids Count Parent Resources MediaBox CropBox BleedBox TrimBox ArtBox Rotate UserUnit Contents Annots Annot Group Tabs
Font XObject ExtGState ColorSpace Pattern Shading Properties ProcSet PDF Text ImageB ImageC ImageI Image Form FormType BBox Matrix
Width Height BitsPerComponent ImageMask Mask SMask Decode Interpolate Intent Alternates Alternate SMaskInData Matte OPI Metadata PieceInfo LastModified
StructParent StructParents StructTreeRoot MarkInfo Marked ParentTree ParentTreeNextKey RoleMap ClassMap IDTree MCID MCR OBJR
Transparency Isolated Knockout Luminosity Alpha Normal Compatible Multiply Screen Overlay Darken Lighten ColorDodge ColorBurn HardLight SoftLight Difference Exclusion Hue Saturation Color
DeviceGray DeviceRGB DeviceCMYK CalGray CalRGB Lab ICCBased Indexed Separation DeviceN Range WhitePoint BlackPoint Gamma
PatternType PaintType TilingType XStep YStep ShadingType Coords Domain Extend Function Functions FunctionType Bounds Encode BitsPerSample BitsPerCoordinate BitsPerFlag VerticesPerRow Background AntiAlias
Type0 Type1 Type1C Type3 MMType1 TrueType CIDFontType0 CIDFontType2 CIDFontType0C OpenType BaseFont FirstChar LastChar Widths FontDescriptor FontName FontFamily FontStretch FontWeight Flags FontBBox ItalicAngle
Ascent Descent Leading CapHeight XHeight StemV StemH AvgWidth MaxWidth MissingWidth FontFile FontFile2 FontFile3 CharSet CIDSet FontMatrix CharProcs Encoding Differences BaseEncoding ToUnicode DescendantFonts
CIDSystemInfo CIDToGIDMap Registry Ordering Supplement Identity Identity-H Identity-V WinAnsiEncoding MacRomanEncoding MacExpertEncoding StandardEncoding PDFDocEncoding CMap CMapName CMapType UseCMap WMode Lang
UltraCondensed ExtraCondensed Condensed SemiCondensed SemiExpanded Expanded ExtraExpanded UltraExpanded Style Panose
AcroForm Fields NeedAppearances SigFlags CalcOrder Widget Appearance Border BorderStyle Highlight MaxLen Opt Rect Btn Off
Link Popup FreeText Line Square Circle Polygon PolyLine Underline Squiggly StrikeOut Stamp Caret Ink FileAttachment Watermark Solid Dashed Beveled Inset QuadPoints Dest
OCProperties OCGs OCG OCMD Order BaseState Unchanged Usage UsageApplication Event View Print Export Design Creator RBGroups Locked ListMode AllPages VisiblePages AllOn AnyOn AnyOff AllOff Visible ViewState PrintState ExportState
Names Dests Outlines Outline PageLabels PageLayout PageMode ViewerPreferences OpenAction Version Extensions SinglePage OneColumn TwoColumnLeft TwoColumnRight TwoPageLeft TwoPageRight UseNone UseOutlines UseThumbs FullScreen UseOC UseAttachments
Title Author Subject Keywords Producer CreationDate ModDate Trapped True False Unknown DisplayDocTitle
Default Perceptual RelativeColorimetric AbsoluteColorimetric ActualText Artifact Pagination Layout Span
`.trim().split(/\s+/))
const GLYPHS = new Set(CFF_STANDARD_STRINGS)

export const isPdfName = (name: string): boolean => NAMES.has(name)
/** Names that operators of a content stream need. Not the ordinary words of NAMES: a tag or property such as `/Design` is what a program wrote there. */
const CONTENT = new Set('Artifact Span MCID ActualText Lang Type Subtype Pagination BBox Pattern DeviceGray DeviceRGB DeviceCMYK Indexed FlateDecode DCTDecode LZWDecode RunLengthDecode CCITTFaxDecode ASCIIHexDecode ASCII85Decode DecodeParms Predictor Columns Colors'.split(' '))
export const isContentName = (name: string): boolean => CONTENT.has(name)
export const isGlyphName = (name: string): boolean => GLYPHS.has(name)

/** Widespread typefaces and what their makers append to them: `ABCDEF+TimesNewRomanPS-BoldMT`. */
const TYPEFACE = /^(?:[A-Z]{6}\+)?(?:Arial(?:Narrow|Black|Unicode)?|Helvetica(?:Neue)?|Times(?:NewRoman|LT)?|Courier(?:New)?|Calibri|Cambria|Verdana|Tahoma|Georgia|SegoeUI|OpenSans|Roboto|LiberationSans|LiberationSerif|LiberationMono|DejaVuSans|NotoSans|NotoSerif|MyriadPro|MinionPro|Symbol|ZapfDingbats)(?:[-,]?(?:Roman|Regular|Bold|Italic|Oblique|Light|Medium|Semibold|SemiBold|Black|Narrow|Condensed|Cn|Obl|Ital|It|PS|MT|LT|Std|Pro))*$/
/** Also as a family with spaces („Helvetica LT Std“). */
export const isTypeface = (name: string): boolean => TYPEFACE.test(name.replace(/ /g, ''))

const COLLECTIONS = new Set(['Adobe', 'Identity', 'UCS', 'Japan1', 'GB1', 'CNS1', 'Korea1', 'KR'])
/** The owner and name of a character collection, as /CIDSystemInfo names them. */
export const isCollection = (text: string): boolean => COLLECTIONS.has(text)

const CMAP = new Set(`CIDInit ProcSet findresource begin end dict def dup pop currentdict defineresource begincmap endcmap usecmap CIDSystemInfo Registry Ordering Supplement Adobe Identity Identity-H UCS Adobe-Identity-UCS
CMapName CMapType CMap WMode begincodespacerange endcodespacerange beginbfchar endbfchar beginbfrange endbfrange begincidchar endcidchar begincidrange endcidrange beginnotdefrange endnotdefrange`.trim().split(/\s+/))
/** A character map without its fixed frame. Comments and strings stay, but for the collection behind /Registry and /Ordering. */
export function withoutCMapFrame(content: string): string {
  let out = '', i = 0, before = ''
  while (i < content.length) {
    const start = i, c = content[i]
    if (c === '%') { while (i < content.length && content[i] !== '\r' && content[i] !== '\n') i++; out += content.slice(start, i) }
    else if (c === '(') {
      let depth = 0
      do { if (content[i] === '\\') i++; else if (content[i] === '(') depth++; else if (content[i] === ')') depth--; i++ } while (i < content.length && depth)
      const text = content.slice(start, i)
      out += (before === 'Registry' || before === 'Ordering') && isCollection(text.slice(1, -1)) ? '()' : text
      before = ''
    } else if (/[A-Za-z]/.test(c)) {
      while (i < content.length && /[\w-]/.test(content[i])) i++
      before = content.slice(start, i)
      if (!CMAP.has(before)) out += before
    } else { out += c; i++ }
  }
  return out
}

const decoded = (name: string) => name.replace(/#([\da-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
/**
 * The file's own bytes without the format's words. Only whole ones go, so it does not matter that brackets inside compressed
 * data make strings impossible to tell apart here; what a string or a value says is searched in the parsed objects.
 */
export function withoutFormatWords(file: string): string {
  return file
    .replace(/\/Differences\s*\[[^[\]]*\]/g, list => list.replace(/\/([^\s\0/[\]<>(){}%]+)/g, (all, name: string) => isGlyphName(decoded(name)) ? '/' : all))
    .replace(/\/(Registry|Ordering)\s*\((\w+)\)/g, (all, key: string, text: string) => isCollection(text) ? `/${key} ()` : all)
    .replace(/\/FontFamily\s*\(([\w -]+)\)/g, (all, text: string) => isTypeface(text) ? '/FontFamily ()' : all)
    .replace(/\/([^\s\0/[\]<>(){}%]+)/g, (all, name: string) => isPdfName(decoded(name)) || isTypeface(decoded(name)) ? '/' : all)
    .replace(/>>\s*stream(?=\r?\n)/g, '>>').replace(/endstream(?=\s+endobj)/g, '').replace(/trailer(?=\s*<<)/g, '').replace(/startxref(?=\s+\d)/g, '')
}
