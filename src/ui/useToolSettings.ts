// What the tools set next: ink, shapes, the symbol, the next textbox, the form field kind and the fill of a redaction area.
// Ink and shapes are kept for the visit; the textbox and the fill belong to the document shown (T34.1).
import { useCallback, useState } from 'react'
import type { DocumentSession } from '../core/documentSession'
import type { FieldKind } from '../core/model'
import type { Redaction } from '../core/redactions'
import type { ShapeStyle } from '../core/shapes'
import { DEFAULT_TEXT_STYLE, SURROUNDING, type TextSource, type TextStyle } from '../core/textboxes'
import { SIGNATURE_INK } from './tools'
import { useDocumentState } from './useDocumentState'

export function useToolSettings(session: DocumentSession) {
  const [redactionFill, setRedactionFill] = useDocumentState<Redaction['fill']>(session, 'black')
  const [symbol, setSymbol] = useState('✓')
  const [strokeColor, setStrokeColor] = useState(SIGNATURE_INK.color)
  const [strokeWidth, setStrokeWidth] = useState(SIGNATURE_INK.width)
  const [shapeStyle, setShapeStyle] = useState<ShapeStyle>({ fill: null, strokeColor: '#2455c7', strokeWidth: 3 })
  const [markerStyle, setMarkerStyle] = useState<ShapeStyle>({ fill: null, strokeColor: '#ffe34d', strokeWidth: 24 })
  const [eraserRadius, setEraserRadius] = useState(8)
  // The next textbox takes over the settings last chosen in this document.
  const [textStyle, setTextStyle] = useDocumentState<TextStyle>(session, DEFAULT_TEXT_STYLE)
  // Its size (T25.5) and font (T26.14) follow the text around it until chosen by hand.
  const [textSource, setTextSource] = useDocumentState<TextSource>(session, SURROUNDING)
  const takeTextStyle = useCallback((style: TextStyle, chosen: { size: boolean; font: boolean }) => {
    setTextStyle(style)
    if (chosen.size || chosen.font) setTextSource(source => ({ size: chosen.size ? 'chosen' : source.size, font: chosen.font ? 'chosen' : source.font }))
  }, [setTextSource, setTextStyle])
  const [fieldKind, setFieldKind] = useState<FieldKind>('text')
  return {
    redactionFill, setRedactionFill, symbol, setSymbol, strokeColor, setStrokeColor, strokeWidth, setStrokeWidth, shapeStyle, setShapeStyle,
    markerStyle, setMarkerStyle, eraserRadius, setEraserRadius, textStyle, textSource, takeTextStyle, fieldKind, setFieldKind,
  }
}

export type ToolSettings = ReturnType<typeof useToolSettings>
