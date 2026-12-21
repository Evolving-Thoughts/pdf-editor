// The pages of the document, one slot each (drawn while near the view), with the foil's corner and everything on the page.
// It draws with App: it reads the workspace as App's render left it.
import { useMemo } from 'react'
import { documentComments } from '../core/comments'
import type { NativeWidget } from '../core/forms'
import { noteLine } from '../core/notePlace'
import { pageSize } from '../core/pages'
import type { LoadPageText } from '../core/textCache'
import type { Workspace } from '../core/workspace'
import { FoilGrip } from './FoilPanel'
import type { HeldSelection } from './objectFocus'
import { PageView } from './PageView'
import { barItem, commandForTool, placeHint as enterHint } from './tools'
import { useHelpWording } from './device'
import type { FieldSuggestionPort } from './useFieldSuggestions'
import type { useFoilPanel } from './useFoilPanel'
import type { PageGeometry } from './usePageGeometry'
import type { Place } from './usePlacing'
import type { EditorSelection } from './useSelection'
import type { ToolSettings } from './useToolSettings'
import { VirtualPage } from './VirtualPage'

interface Props {
  workspace: Workspace<HeldSelection>
  geometry: Pick<PageGeometry, 'pagesRef' | 'onPagesScroll' | 'zoom' | 'frameOf' | 'restingGhost'>
  selected: EditorSelection
  foil: ReturnType<typeof useFoilPanel>
  tools: ToolSettings
  forms: { nativeWidgets: NativeWidget[]; highlightFields: boolean; suggestions: FieldSuggestionPort }
  /** Absent while locked: the text selected on a page cannot become a redaction area or a Textmarker then. */
  selectionTo: { redact?: () => void; mark?: () => void }
  loadText: LoadPageText
  place: Place
  onImportImage: (file: File, pageIndex: number, point: { x: number; y: number }) => Promise<void>
  onError: (message: string) => void
}

export function PageList({ workspace, geometry, selected, foil, tools, forms, selectionTo, loadText, place, onImportImage, onError }: Props) {
  const { session, store, views, search, mode, pending } = workspace
  const { pdf, pagesStale: pageBusy } = session
  const { pagesRef, onPagesScroll, zoom, frameOf, restingGhost } = geometry
  const { tool, signature: readySignature } = mode.state
  const documentPages = store.state.pages, overlays = store.state.overlays
  const { searchOpen } = views
  const redactionBusy = session.running('redacting')
  const { lifted } = foil
  const wording = useHelpWording()
  const placeHint = mode.placing ? enterHint(barItem(commandForTool(tool)!), wording) : undefined
  const comments = useMemo(() => documentComments({ overlays, pages: documentPages }), [overlays, documentPages])
  const commentNumbers = useMemo(() => new Map(comments.map((comment, index) => [comment.id, index + 1])), [comments])
  /** How many notes with text each page has: their column or strip (T26.7). */
  const notesPerPage = useMemo(() => comments.reduce((count, comment) =>
    noteLine(comment.note) ? count.set(comment.pageId, (count.get(comment.pageId) ?? 0) + 1) : count, new Map<string, number>()), [comments])

  return (
    <div className="pages" ref={pagesRef} onScroll={onPagesScroll} data-rebuilding={redactionBusy || undefined} aria-busy={redactionBusy || undefined}>
    {pdf && !pageBusy &&
      (documentPages ?? Array.from({length:pdf.pageCount},(_,index)=>({id:String(index)}))).map((page,index) => {
        const frame = documentPages ? frameOf(pageSize(documentPages[index]), notesPerPage.get(page.id) ?? 0) : undefined
        const notes = frame?.notes
        return (
        <VirtualPage
          // Per opened document, not per draft id: a conflict copy moves the id, and the pages (and what is typed) stay.
          key={`${session.generation}-${page.id}`}
          index={index}
          size={documentPages ? pageSize(documentPages[index]) : undefined}
          zoom={zoom}
          below={notes?.kind === 'strip' ? notes.height : 0}
          keepMounted={selected.holds(page.id)}
        >
        {foil.onPage(index) && <FoilGrip lifted={lifted} onLift={foil.toggleLift} />}
        <PageView
          pdf={pdf}
          readOnly={lifted}
          lifted={lifted}
          original={foil.originalOf(page.id)}
          onFoil={foil.onPage(index)}
          labelMargin={frame?.labels}
          inkBounds={foil.inkBounds(index)}
          searchHits={searchOpen?search.state.hits.filter(hit=>hit.pageIndex===index):[]}
          activeSearchHit={searchOpen?search.activeHit:undefined}
          redactionFill={tools.redactionFill}
          nativeWidgets={forms.nativeWidgets}
          highlightFields={forms.highlightFields}
          onFormError={onError}
          pageIndex={index}
          pageId={page.id}
          zoom={zoom}
          tool={tool}
          strokeColor={tools.strokeColor}
          strokeWidth={tools.strokeWidth}
          eraserRadius={tools.eraserRadius}
          shapeStyle={tools.shapeStyle}
          markerStyle={tools.markerStyle}
          overlays={overlays}
          store={store}
          selection={selected.selection}
          onSelection={selected.setSelection}
          picking={selected.pickingPage === page.id}
          onPicking={selected.setPicking}
          onSelect={selected.selectSingle}
          onImageDrop={(file, pageIndex, point) => void onImportImage(file, pageIndex, point)}
          onPlace={place}
          readySignature={tool === 'signature' ? readySignature : null}
          restingGhost={restingGhost?.index === index ? restingGhost.point : undefined}
          textStyle={tools.textStyle}
          textSource={tools.textSource}
          onTextStyle={tools.takeTextStyle}
          commentNumbers={commentNumbers}
          notes={notes}
          placeHint={placeHint}
          onRedactSelection={selectionTo.redact}
          onMarkSelection={selectionTo.mark}
          loadText={loadText}
          areaText={pending.snapshot.area}
          fieldKind={tools.fieldKind}
          fieldSuggestions={forms.suggestions}
        />
        </VirtualPage>
      )})}
    </div>
  )
}
