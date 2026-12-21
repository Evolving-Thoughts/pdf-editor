// Setzen (T33.2) from the screen: with the active tool at a spot, by Enter in the middle of what is visible, or what a gesture,
// a picture or a paste made. The rules for where and what live in `core/placing.ts` and `core/keyboardPlacement.ts`.
import { useCallback, useSyncExternalStore } from 'react'
import { seenPin } from '../core/commentPins'
import { drawnFillLines } from '../core/formFields/pageInput'
import { isPlaceableTool, placementLines, textSpot, textSpotNotice } from '../core/keyboardPlacement'
import type { NativeWidget } from '../core/forms'
import { isComment } from '../core/model'
import type { ActionResult } from '../core/objectActions'
import { pageSize, type DocumentPage } from '../core/pages'
import { toolAfterPlacing, type Made, type PlaceSettings, type PlaceSpot, type PlaceTool } from '../core/placing'
import type { LoadPageText, PageText } from '../core/textCache'
import type { GlyphBox } from '../core/textCover'
import { newTextStyle, surroundingStyle } from '../core/textboxes'
import { pageView, visibleArea, visibleCenter } from '../core/viewport'
import type { Workspace } from '../core/workspace'
import { errorText, say, t } from '../i18n'
import { touchPins } from './device'
import { selectedTextEnd, type HeldSelection } from './objectFocus'
import { pageSourceBytes, sourceDocument } from './sourceDocuments'
import { renderStampImage } from './stampImage'
import type { PageGeometry } from './usePageGeometry'
import type { EditorSelection } from './useSelection'
import type { ToolSettings } from './useToolSettings'

/** No page text to place a textbox by (other tools, or the text cannot be read). */
const NO_TEXT = { glyphs: [], lines: [] }

/** The drawn lines of a page one writes on, read once per page text (a changed document is a new text). */
const drawnLines = new WeakMap<PageText, Promise<GlyphBox[]>>()

export type Place = (tool: PlaceTool, what: { at: PlaceSpot; settings?: Partial<PlaceSettings> } | { made: Made }) => ActionResult

interface PlacingScreen {
  tools: ToolSettings
  geometry: Pick<PageGeometry, 'zoom' | 'pageElement' | 'scrollerBox' | 'visiblePageIndex'>
  settle: EditorSelection['settle']
  loadText: LoadPageText
  /** The bytes of the opened file, where the drawn lines of its pages are read. */
  original: ArrayBuffer | null | undefined
  /** The document's own form fields: a page with some sets no textbox on its drawn lines. */
  nativeWidgets: readonly NativeWidget[]
  setError: (problem: string) => void
  setNotice: (notice: string) => void
}

export function usePlacing(workspace: Workspace<HeldSelection>, { tools, geometry, settle, loadText, original, nativeWidgets, setError, setNotice }: PlacingScreen) {
  const { store, mode, objects } = workspace
  const { tool, stamp, signature: readySignature } = useSyncExternalStore(mode.subscribe, () => mode.state)
  const { textStyle, textSource, symbol, shapeStyle, markerStyle, redactionFill, fieldKind } = tools
  const { zoom, pageElement, scrollerBox, visiblePageIndex } = geometry

  /** Setzen (T33.2): with the active tool at a spot, or what a gesture, a picture or a paste made, as one named step. The tool
   *  hands over as it should (E1); what was set is chosen and takes the focus. */
  const place = useCallback<Place>((tool, what) => {
    let result: ActionResult
    if ('made' in what) result = objects.place(tool, what.made)
    else {
      const pins = store.state.overlays.filter(isComment).filter(comment => comment.pageId === what.at.pageId)
      try {
        const armed = tool === 'stamp' && stamp ? { picture: renderStampImage(stamp.lines, stamp.design.color), text: stamp.design.text } : undefined
        result = objects.placeAt(tool, what.at, {
          textStyle, symbol, shapeStyle, markerStyle, redactionFill, pins, seen: seenPin(zoom, touchPins()),
          stamp: armed, signature: readySignature ?? undefined, fieldKind, ...what.settings,
        })
      } catch (problem) {
        if (tool !== 'stamp') throw problem
        setError(errorText(problem, t.app.main.stampNotPlaced))
        return { done: false, after: { kind: 'same' } }
      }
    }
    if (!result.done) return result
    const next = toolAfterPlacing(tool)
    if (next) mode.settle(next.tool, { keep: next.keep })
    settle(result)
    if (tool === 'signature') setNotice(t.app.main.signaturePlaced)
    else if (tool === 'symbol' && 'at' in what && what.at.via === 'key') setNotice(t.app.main.symbolPlaced)
    return result
  }, [fieldKind, markerStyle, mode, objects, readySignature, redactionFill, settle, setError, setNotice, shapeStyle, stamp, store, symbol, textStyle, zoom])

  /** Enter with a tool that sets something: the object lands in the middle of what is visible of the page, selected and focused.
   * A textbox goes after a selected text or onto a fill line in sight first, and says where it stands (T28.1). */
  const drawnLinesOf = useCallback((page: DocumentPage, text: PageText) => {
    let lines = drawnLines.get(text)
    if (!lines) {
      const bytes = pageSourceBytes(page, original, store.state.pageSources)
      drawnLines.set(text, (lines = bytes ? sourceDocument(bytes).then(source => drawnFillLines(page, source, text)) : Promise.resolve([])))
      lines.catch(() => { if (drawnLines.get(text) === lines) drawnLines.delete(text) })
    }
    return lines
  }, [original, store])

  const placeByKey = useCallback(async (target: HTMLElement | null) => {
    const pages = store.state.pages
    const own = target?.closest<HTMLElement>('.pages .page[data-page-index]')
    const index = own ? Number(own.dataset.pageIndex) : visiblePageIndex()
    const page = pages?.[index]
    if (!page) return
    const size = pageSize(page)
    // Read the page's text first, then measure: the view may still move while the text arrives.
    const text = tool === 'text' ? await loadText(index).catch(() => null) : null
    const { glyphs } = text ?? NO_TEXT
    // Fill lines are „____“ in the text and lines drawn to write on; a drawing this reader cannot read adds none.
    const nativeFields = nativeWidgets.some(widget => widget.pageIndex === index)
    const lines = text ? placementLines(text.lines, nativeFields ? [] : await drawnLinesOf(page, text).catch(() => []), nativeFields) : NO_TEXT.lines
    if (store.state.pages?.[index]?.id !== page.id) return
    const element = pageElement(index), rect = element?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const seen = !!rect && !!view && visibleArea(rect, view) > 0
    const center = seen ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 }
    if (tool === 'signature' || tool === 'stamp') {
      place(tool, { at: { pageId: page.id, page: size, point: center, via: 'key' } })
      return
    }
    if (!isPlaceableTool(tool)) return
    const held = mode.takeHeldSelection()
    const spot = tool === 'text' ? textSpot({
      middle: center, pageSize: size, glyphs, lines,
      view: seen ? pageView(rect, view, zoom) : { left: 0, top: 0, right: size.width, bottom: size.height },
      selection: (element && rect ? selectedTextEnd(element, rect, zoom) : null) ?? (held?.pageIndex === index ? held.end : null),
    }) : null
    const point = spot?.point ?? center
    // Like a click (T26.14): a new textbox takes the size and font of the text around the spot it lands on.
    const style = newTextStyle(textStyle, textSource, surroundingStyle(glyphs, { x: point.x, y: size.height - point.y }))
    const { done } = place(tool, { at: { pageId: page.id, page: size, point, via: 'key' }, settings: { textStyle: style } })
    if (done && spot) { window.getSelection()?.removeAllRanges(); setNotice(say(textSpotNotice(spot.at, index + 1))) }
  }, [drawnLinesOf, loadText, mode, nativeWidgets, pageElement, place, scrollerBox, setNotice, store, textSource, textStyle, tool, visiblePageIndex, zoom])

  return { place, placeByKey }
}
