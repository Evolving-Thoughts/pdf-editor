// Core module: export a PDF (pdf-lib). Overlays are written as real,
// selectable PDF text objects (see ADR-001 and the spec).
import { dropUsageRights } from './permissions'
import {
  BlendMode, LineCapStyle, LineJoinStyle, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFString, popGraphicsState, pushGraphicsState,
  beginText, endText, nextLine, rotateAndSkewTextRadiansAndTranslate, setFillingColor, setFontAndSize, setGraphicsState, setLineHeight, toRadians,
  clip, endPath, moveTo, lineTo, closePath, degrees, rgb, setLineJoin, StandardFonts, type Color, type PDFFont, type PDFImage, type PDFPage, type Rotation,
} from 'pdf-lib'
import { bundledFontUrl, furtherFontUrls, isBundledFont } from '../fonts'
import { standardFontOf } from '../standardFonts'
import { MessageError, msg } from '../../i18n'
import { resolvedOverlayClips } from '../overlayClipping'
import { COMMENT_PIN_SIZE } from '../comments'
import { TEXT_LINE_HEIGHT } from '../textLayout'
import { strokeToSvgPath } from '../drawing'
import { MARKER_OPACITY, shapeToSvgPath } from '../shapes'
import { writableText } from '../plainText'
import { embedTextFont, showRuns, type TextFont } from './textFont'
import { writeAddedField, takenFieldNames } from './addedFields'
import { isComment, isField, isImage, isShape, isStroke, type CommentOverlay, type Overlay, type OverlayFont, type ShapeOverlay, type Stroke, type Textbox } from '../model'

/** Characters without a glyph, in text order and once each. The preflight shows these before export. */
export const unsupportedCharacters = (font: TextFont, text: string): string[] => font.missing(writableText(text))

/**
 * Keeps only characters the embedded font has, so one bad box can never abort
 * the whole export: others become '?' in text fonts and are dropped in
 * ZapfDingbats (e.g. a letter typed into a symbol box). The export dialog
 * lists them first and asks before anything is replaced.
 */
function sanitizeFor(font: TextFont, text: string, fontKey: OverlayFont): string {
  const fallback = fontKey === 'zapfdingbats' ? '' : '?'
  const missing = new Set(unsupportedCharacters(font, text))
  let out = ''
  for (const char of writableText(text).replace(/\r\n?/g, '\n')) out += missing.has(char) ? fallback : char
  return out
}

function variantFor(overlay: Textbox): StandardFonts {
  const font = isBundledFont(overlay.font) ? null : standardFontOf(overlay)
  if (!font) throw new MessageError(msg('export.fontSeparate'))
  return font
}

/** The one place that picks an overlay's font, shared by export and preflight; with further fonts for letters it has not. */
export const embedOverlayFont = (doc: PDFDocument, overlay: Textbox, fonts: Map<string, PDFFont>): Promise<TextFont> =>
  embedTextFont(doc, isBundledFont(overlay.font) ? { url: bundledFontUrl(overlay) } : { standard: variantFor(overlay) }, furtherFontUrls(overlay), writableText(overlay.text), fonts)

interface TextPlace { x: number; y: number; size: number; lineHeight: number; rotate: Rotation; color?: Color; opacity?: number }
function drawText(page: PDFPage, text: string, font: TextFont, place: TextPlace) {
  if (font.fonts.length === 1) { page.drawText(text, { ...place, font: font.fonts[0] }); return }
  // pdf-lib draws in one font only: the same text object, changing the font within the line.
  const { x, y, size, lineHeight, rotate, color = rgb(0, 0, 0), opacity } = place
  const keys = new Map(font.fonts.map(one => [one, page.node.newFontDictionary(one.name, one.ref).asString().slice(1)]))
  const state = opacity === undefined ? [] : [setGraphicsState(page.node.newExtGState('GS', page.doc.context.obj({ Type: 'ExtGState', ca: opacity })))]
  page.pushOperators(pushGraphicsState(), ...state, beginText(), setFillingColor(color), setFontAndSize(keys.get(font.fonts[0])!, size), setLineHeight(lineHeight),
    rotateAndSkewTextRadiansAndTranslate(toRadians(rotate), 0, 0, x, y),
    ...text.split('\n').flatMap(line => [...showRuns(font, line, size, keys), nextLine()]), endText(), popGraphicsState())
}

/** `pageIds` names the pages of `bytes` in file order, so overlays find their page. */
export async function exportPdf(bytes: Uint8Array, overlays: Overlay[], pageIds: readonly string[]): Promise<Uint8Array> {
  // No library entries: metadata is decided in T24 and must not come back by itself.
  const doc = await PDFDocument.load(bytes, { updateMetadata: false })
  dropUsageRights(doc)
  const fonts = new Map<string, PDFFont>()
  const images = new Map<string, PDFImage>()
  // Form fields of the foil become real fields (T39.4), named apart from the fields the document has already.
  let taken: Set<string> | undefined
  for (const overlay of overlays) {
    const page = doc.getPage(pageIds.indexOf(overlay.pageId))
    if (isComment(overlay)) {
      addCommentAnnotation(doc, page, overlay)
      continue
    }
    if (isField(overlay)) {
      taken ??= takenFieldNames(doc)
      await writeAddedField(doc, page, displayedPageSpace(page), overlay, fonts, taken)
      continue
    }
    const polygons = resolvedOverlayClips(overlay)
    if (polygons.length) {
      page.pushOperators(pushGraphicsState())
      const space = displayedPageSpace(page)
      for (const polygon of polygons) {
        const points = polygon.map(p => space.toPdf(p.x, p.y))
        page.pushOperators(moveTo(points[0].x, points[0].y), ...points.slice(1).map(p => lineTo(p.x, p.y)), closePath(), clip(), endPath())
      }
    }
    try {
      if (isStroke(overlay)) {
        drawStroke(page, overlay)
        continue
      }
      if (isImage(overlay)) {
        let embedded = images.get(overlay.dataUrl)
        if (!embedded) {
          embedded = overlay.dataUrl.startsWith('data:image/jpeg')
            ? await doc.embedJpg(overlay.dataUrl) : await doc.embedPng(overlay.dataUrl)
          images.set(overlay.dataUrl, embedded)
        }
        const space = displayedPageSpace(page)
        // Browser clockwise rotation is negative in the PDF's y-up coordinates.
        const rotation = overlay.rotation ?? 0
        const angle = -rotation * Math.PI / 180
        const centerX = overlay.x + overlay.width / 2
        const centerY = overlay.y + overlay.height / 2
        const origin = rotation === 0 ? space.toPdf(overlay.x, overlay.y) : space.toPdf(
          centerX - Math.cos(angle) * overlay.width / 2 + Math.sin(angle) * overlay.height / 2,
          centerY - Math.sin(angle) * overlay.width / 2 - Math.cos(angle) * overlay.height / 2,
        )
        page.drawImage(embedded, { ...origin, width: overlay.width / space.unit,
          height: overlay.height / space.unit, rotate: degrees(space.rotation - rotation) })
        continue
      }
      if (isShape(overlay)) {
        drawShape(page, overlay)
        continue
      }
      if (overlay.text.trim().length === 0) continue
      const font = await embedOverlayFont(doc, overlay, fonts)
      const text = sanitizeFor(font, overlay.text, overlay.font)
      if (text.length === 0) continue
      const space = displayedPageSpace(page)
      drawText(page, text, font, {
        ...space.toPdf(overlay.x, overlay.y),
        size: overlay.fontSize / space.unit,
        lineHeight: overlay.fontSize * TEXT_LINE_HEIGHT / space.unit,
        rotate: degrees(space.rotation - (overlay.rotation ?? 0)),
        ...(overlay.color ? { color: colorFromHex(overlay.color) } : {}),
        ...(overlay.opacity !== undefined && overlay.opacity < 1 ? { opacity: overlay.opacity } : {}),
      })
      if (overlay.underline && overlay.font !== 'zapfdingbats') {
        const underlineFont = font
        text.split('\n').forEach((line, index) => {
          if (!line) return
          const width = underlineFont.widthOfTextAtSize(line, overlay.fontSize)
          const localY = -index * overlay.fontSize * TEXT_LINE_HEIGHT - overlay.fontSize * 0.12
          const angle = -(overlay.rotation ?? 0) * Math.PI / 180
          const point = (x: number) => space.toPdf(overlay.x + Math.cos(angle) * x - Math.sin(angle) * localY,
            overlay.y + Math.sin(angle) * x + Math.cos(angle) * localY)
          page.drawLine({
            start: point(0),
            end: point(width),
            thickness: Math.max(0.5, overlay.fontSize * 0.05) / space.unit,
          })
        })
      }
    } finally { if (polygons.length) page.pushOperators(popGraphicsState()) }
  }
  // New fields drew their own appearance; the document's fields keep theirs (pdf-lib would redraw every field without one in
  // Helvetica, and fail on letters it cannot write, Gemini review 4).
  return doc.save({ updateFieldAppearances: false })
}

/**
 * Writes a comment as a standard PDF text annotation (sticky note): every
 * viewer shows the note icon and its text in a popup, nothing is burned into
 * the page content.
 */
function addCommentAnnotation(doc: PDFDocument, page: PDFPage, comment: CommentOverlay): void {
  const note = comment.note.replace(/\r\n?/g, '\n').trim()
  if (!note) return
  const space = displayedPageSpace(page)
  const corners = [space.toPdf(comment.x, comment.y), space.toPdf(comment.x + COMMENT_PIN_SIZE, comment.y - COMMENT_PIN_SIZE)]
  const rect = [
    Math.min(corners[0].x, corners[1].x), Math.min(corners[0].y, corners[1].y),
    Math.max(corners[0].x, corners[1].x), Math.max(corners[0].y, corners[1].y),
  ]
  const date = new Date(Number.isFinite(comment.createdAt) ? comment.createdAt : Date.now())
  const annotation = doc.context.obj({
    Type: 'Annot',
    Subtype: 'Text',
    Rect: rect,
    Contents: PDFHexString.fromText(note),
    NM: PDFHexString.fromText(comment.id),
    M: PDFString.fromDate(date),
    Name: 'Comment',
    Open: false,
    // Print + NoZoom + NoRotate: the icon keeps its size and stays upright.
    F: 4 | 8 | 16,
    C: [1, 0.82, 0.2],
  })
  page.node.addAnnot(doc.context.register(annotation))
}

function colorFromHex(hex: string): Color {
  const match = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!match) return rgb(0, 0, 0)
  const value = Number.parseInt(match[1], 16)
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255)
}

function displayedPageSpace(page: PDFPage) {
  // PDF.js shows the MediaBox/CropBox intersection after page rotation and
  // UserUnit scaling. Stored stroke points use that displayed bottom-left
  // origin; convert back before writing PDF operators.
  const media = page.getMediaBox()
  const crop = page.getCropBox()
  const left = Math.max(media.x, crop.x)
  const bottom = Math.max(media.y, crop.y)
  const right = Math.min(media.x + media.width, crop.x + crop.width)
  const top = Math.min(media.y + media.height, crop.y + crop.height)
  const box = right > left && top > bottom
    ? { x: left, y: bottom, width: right - left, height: top - bottom }
    : media
  const unitValue = page.node.get(PDFName.of('UserUnit'))
  const rawUnit = unitValue instanceof PDFNumber ? unitValue.asNumber() : 1
  const unit = rawUnit > 0 ? rawUnit : 1
  const rotation = ((page.getRotation().angle % 360) + 360) % 360
  const toPdf = (displayX: number, displayY: number) => {
    const x = displayX / unit
    const y = displayY / unit
    if (rotation === 90) return { x: box.x + box.width - y, y: box.y + x }
    if (rotation === 180) return { x: box.x + box.width - x, y: box.y + box.height - y }
    if (rotation === 270) return { x: box.x + y, y: box.y + box.height - x }
    return { x: box.x + x, y: box.y + y }
  }
  return { unit, rotation, toPdf }
}

function drawStroke(page: PDFPage, stroke: Stroke): void {
  if (stroke.points.length === 0) return
  const { unit, toPdf } = displayedPageSpace(page)
  const points = stroke.points.map((point) => toPdf(point.x, point.y))
  page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round))
  page.drawSvgPath(strokeToSvgPath(points, page.getHeight()), {
    x: 0,
    y: page.getHeight(),
    borderColor: colorFromHex(stroke.color),
    borderWidth: stroke.width / unit,
    borderLineCap: LineCapStyle.Round,
  })
  page.pushOperators(popGraphicsState())
}

function drawShape(page: PDFPage, shape: ShapeOverlay): void {
  const path = shapeToSvgPath(shape)
  if (!path || (!shape.fill && !shape.strokeColor)) return
  const space = displayedPageSpace(page)
  const angle = shape.rotation * Math.PI / 180
  const cx = shape.x + shape.width / 2, cy = shape.y + shape.height / 2
  const origin = space.toPdf(cx - Math.cos(angle) * shape.width / 2 + Math.sin(angle) * shape.height / 2,
    cy + Math.sin(angle) * shape.width / 2 + Math.cos(angle) * shape.height / 2)
  // Match SVG round joins without leaking stroke state to later elements.
  page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round))
  page.drawSvgPath(path, { ...origin, scale: 1 / space.unit, rotate: degrees(space.rotation - shape.rotation),
    color: shape.fill ? colorFromHex(shape.fill) : undefined,
    borderColor: shape.strokeColor ? colorFromHex(shape.strokeColor) : undefined,
    borderWidth: shape.strokeColor ? shape.strokeWidth / space.unit : 0,
    borderLineCap: LineCapStyle.Round,
    ...(shape.shape === 'marker' ? { borderOpacity: MARKER_OPACITY, blendMode: BlendMode.Multiply } : {}),
  })
  page.pushOperators(popGraphicsState())
}
