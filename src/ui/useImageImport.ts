// Bild einfügen (T36): a picture picked, dropped or pasted goes onto its page in turn with the other arrivals.
import { useCallback, useMemo } from 'react'
import { imageLanding, InOrder, whenLanded } from '../core/images/arrivals'
import { initialImageGeometry } from '../core/images/geometry'
import { importImage } from '../core/images/importImage'
import { createId } from '../core/model'
import type { ActionResult } from '../core/objectActions'
import { pageSize } from '../core/pages'
import type { Made, PlaceTool } from '../core/placing'
import { visibleCenter } from '../core/viewport'
import type { Workspace } from '../core/workspace'
import { errorText, say, t } from '../i18n'
import type { HeldSelection } from './objectFocus'

export interface ImageImportScreen {
  workspace: Workspace<HeldSelection>
  zoom: number
  pageElement(index: number): HTMLElement | null
  scrollerBox(): HTMLElement | null
  visiblePageIndex(): number
  place(tool: PlaceTool, what: { made: Made }): ActionResult
  setError(text: string | null): void
  addProblem(text: string): void
}

export function useImageImport(inputs: ImageImportScreen) {
  const { workspace, zoom, pageElement, scrollerBox, visiblePageIndex, place, setError, addProblem } = inputs
  const { store, session, mode, lift } = workspace
  /** An export, a redaction or a page rebuild runs (one that a pasted PDF before it started, say): pictures and PDFs that
   *  arrive meanwhile wait for its end (T36). */
  const working = useCallback(() => !session.free, [session])
  /** Pictures and pasted PDFs arrive one after another, so two quick ones are both set, in order. */
  const arrivalOrder = useMemo(() => new InOrder(), [])
  /** A picture picked, dropped or pasted: read in turn with the others, then decided anew with the state of that moment (a
   *  lifted foil is laid back, a lock is said, a document or page gone away meanwhile drops it in silence). `among`: one of
   *  several pasted files; its problem is added to the others' and names it. */
  const onImportImage = useCallback((file: File, targetPage?: number, dropPoint?: { x: number; y: number }, among = false): Promise<void> => {
    const pageIndex = targetPage ?? visiblePageIndex()
    const page = store.state.pages?.[pageIndex]
    if (!session.pdf || !page) return Promise.resolve()
    // The document, not its view: applying a redaction and redrawing pages swap the view of the same document.
    const { sameDocument } = session.watch()
    // Where it goes is taken at the press: the page with the largest visible area, the middle of what is seen of it.
    const size = pageSize(page)
    const rect = pageElement(pageIndex)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const center = dropPoint ?? (rect && view ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 })
    if (!among) setError(null)
    const problem = (text: string) => among ? addProblem(`${file.name}: ${text}`) : setError(text)
    return arrivalOrder.run(async () => {
      try {
        const source = await importImage(file)
        // Read during an export or a redaction it waits for the end and is decided then (T36).
        const way = await whenLanded(() => imageLanding({ sameDocument: sameDocument(), working: working(), pageThere: !!store.state.pages?.some(candidate => candidate.id === page.id) }, mode.objectArrival()), () => session.whenFree())
        if (way.kind === 'refused') problem(say(way.reason))
        if (way.kind !== 'set') return
        if (way.landed) lift.land()
        const image = { ...source, ...initialImageGeometry(source.pixelWidth, source.pixelHeight, size, center), kind: 'image' as const, id: createId(), pageId: page.id }
        place('image', { made: { kind: 'overlay', overlays: [image] } })
      } catch (failure) {
        if (sameDocument()) problem(errorText(failure, t.app.main.imageNotLoaded))
      }
    })
  }, [addProblem, arrivalOrder, lift, mode, pageElement, place, scrollerBox, session, setError, store, visiblePageIndex, working, zoom])
  return { onImportImage, arrivalOrder, working }
}
