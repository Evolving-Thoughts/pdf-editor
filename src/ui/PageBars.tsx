// What stands over the pages of the document: the drawing and shape bars, the banners of a ready signature, of the form fields
// and of the lifted foil, and the hint about fields the app cannot fill. It draws with App, as the page list does.
import { shortFieldName } from '../core/fieldName'
import type { RefObject } from 'react'
import { clearDrawing } from '../core/commands'
import { isMarker, isShape, isSignature, isStroke } from '../core/model'
import { pageSize } from '../core/pages'
import type { Workspace } from '../core/workspace'
import { t } from '../i18n'
import { FieldBanner } from './FieldView'
import { LiftBanner } from './FoilPanel'
import { DrawingToolbar } from './DrawingToolbar'
import type { HeldSelection } from './objectFocus'
import { ShapeToolbar, type ShapeBarSubject } from './ShapeToolbar'
import { SignaturePreview } from './SignatureDialog'
import { isShapeTool } from './tools'
import type { FieldSuggestionPort } from './useFieldSuggestions'
import type { useFoilPanel } from './useFoilPanel'
import type { EditorSelection } from './useSelection'
import type { ToolSettings } from './useToolSettings'

interface Props {
  workspace: Workspace<HeldSelection>
  /** The bars dock and move inside it. */
  workspaceRef: RefObject<HTMLDivElement | null>
  tools: ToolSettings
  selected: Pick<EditorSelection, 'chosenShapes'>
  forms: { suggestions: FieldSuggestionPort; unsupported: readonly string[]; xfa: boolean }
  foil: Pick<ReturnType<typeof useFoilPanel>, 'lifted' | 'liftState' | 'landFromBanner'>
  /** The page the reader is on: the field banner speaks of it. */
  currentPage: number
}

export function PageBars({ workspace, workspaceRef, tools, selected, forms, foil, currentPage }: Props) {
  const { session, store, mode } = workspace
  const { pdf, pagesStale: pageBusy } = session
  const { tool, signature: readySignature } = mode.state
  const documentPages = store.state.pages, overlays = store.state.overlays
  const { lifted } = foil
  const { chosenShapes } = selected
  const selectedShape = chosenShapes[0]
  const shapePage = selectedShape ? documentPages?.find(page => page.id === selectedShape.pageId) : undefined
  // The shape bar is there as soon as a shape tool is chosen (T24.3), so it docks before the first shape is drawn.
  const shapeBarSubject: ShapeBarSubject | null =
    (tool === 'select' || isShapeTool(tool)) && selectedShape && isShape(selectedShape) && !isSignature(selectedShape) && shapePage
      ? { kind: 'shape', shape: selectedShape, pageSize: pageSize(shapePage), others: chosenShapes.slice(1) }
      : isShapeTool(tool) ? { kind: 'next', tool, style: tool === 'marker' ? tools.markerStyle : tools.shapeStyle } : null

  return <>
    {pdf && !pageBusy && (
      <DrawingToolbar workspaceRef={workspaceRef} tool={tool} color={tools.strokeColor} width={tools.strokeWidth}
        eraserRadius={tools.eraserRadius} onColor={tools.setStrokeColor} onWidth={tools.setStrokeWidth} onEraserRadius={tools.setEraserRadius}
        canClear={overlays.some(o => isStroke(o) || isMarker(o))}
        onClear={() => { if (store.state.overlays.some(o => isStroke(o) || isMarker(o))) store.dispatch(clearDrawing(store.state.overlays)) }} />
    )}
    {pdf && !pageBusy && shapeBarSubject && <ShapeToolbar
      workspaceRef={workspaceRef} subject={shapeBarSubject}
      onStyle={(kind, next) => { if (kind === 'marker') tools.setMarkerStyle(next); else tools.setShapeStyle(next) }} />}
    {!!forms.unsupported.length && <p className="hint" role="status">{forms.xfa ? t.app.main.xfaFields : t.app.main.unsupportedFields([...new Set(forms.unsupported.map(shortFieldName))].join(', '))}</p>}
    {tool === 'signature' && readySignature && !lifted && <div className="lift-banner signature-ready">
      <SignaturePreview signature={readySignature} height={24} />
      <span><span className="on-pointer">{t.app.main.signatureClick}</span><span className="on-touch">{t.app.main.signatureTap}</span>
        <small>{t.app.main.signatureEnter}</small></span>
      <button type="button" onClick={() => mode.settle('select')}>{t.common.cancel}</button>
    </div>}
    {pdf && !pageBusy && !lifted && documentPages && tool !== 'signature' && <FieldBanner session={forms.suggestions.session} store={store} tool={tool}
      pageId={documentPages[currentPage]?.id} pageIndex={currentPage} pageHeight={documentPages[currentPage] ? pageSize(documentPages[currentPage]).height : 0}
      kind={tools.fieldKind} onKind={tools.setFieldKind} />}
    {lifted && <LiftBanner state={foil.liftState} onLand={foil.landFromBanner} />}
  </>
}
