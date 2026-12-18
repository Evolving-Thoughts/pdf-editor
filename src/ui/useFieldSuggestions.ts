// The field suggestions of the open document (T39.4) wired to what the app has: the page text of the shown PDF, the source
// documents for their drawn lines, and the page picture for a scanned page with recognized text. The search itself and its
// state live in core (formFields/suggestionSession.ts); a page asks for it when it is shown.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { PDFDocument } from 'pdf-lib'
import type { EditorStore } from '../core/editorStore'
import type { NativeWidget } from '../core/forms'
import { FieldSuggestions } from '../core/formFields/suggestionSession'
import { fieldsRefusal, type SignatureCheck } from '../core/formFields/fields'
import { suggestForDigitalPage, suggestForPicture } from '../core/formFields/pageInput'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { grayOf, shrink, type Gray } from '../core/scan/raster'
import { textOf } from '../core/textCache'
import { Latest } from './latest'

/** What a page needs: the session, and whether (and as what) it is searched now; null: no suggestions on this page. */
export interface FieldSuggestionPort {
  session: FieldSuggestions
  keyFor(pageId: string): string | null
}

/** About 150 dpi on A4: lines stay several pixels long, the search stays quick. */
const PICTURE_SIDE = 1800

const handles = new WeakMap<object, number>()
let lastHandle = 0
const handleKey = (pdf: PdfHandle) => {
  let key = handles.get(pdf)
  if (key === undefined) handles.set(pdf, (key = ++lastHandle))
  return key
}

async function grayOfBlob(blob: Blob): Promise<Gray> {
  const bitmap = await createImageBitmap(blob)
  try {
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
    const context = canvas.getContext('2d')!
    context.drawImage(bitmap, 0, 0)
    return grayOf(context.getImageData(0, 0, bitmap.width, bitmap.height))
  } finally { bitmap.close() }
}

const aborted = () => new DOMException('aborted', 'AbortError')

interface Inputs {
  store: EditorStore
  pdf: PdfHandle | null
  original: ArrayBuffer | null | undefined
  nativeWidgets: readonly NativeWidget[]
  /** The native fields of the document are known (or there are none): a page with its own fields gets no suggestions. */
  formsKnown: boolean
  /** A signed document (or one not yet known unsigned) is not changed by suggestions. */
  signature: SignatureCheck
}

export function useFieldSuggestions(inputs: Inputs): FieldSuggestionPort {
  const [latest] = useState(() => new Latest(inputs))
  useEffect(() => latest.set(inputs))
  const [sources] = useState(() => new WeakMap<object, Promise<PDFDocument>>())
  const [session] = useState(() => new FieldSuggestions(async (pageId, signal) => {
    const { store, pdf, original } = latest.value
    const pages = store.state.pages ?? [], index = pages.findIndex(page => page.id === pageId), page = pages[index]
    if (!page || !pdf) return []
    const text = await textOf(pdf).text(index)
    if (signal.aborted) throw aborted()
    if (page.ocr?.length) {
      const { image } = await pdf.renderForOcr(index + 1)
      if (signal.aborted) throw aborted()
      return suggestForPicture(page, shrink(await grayOfBlob(image), PICTURE_SIDE).gray, text, [])
    }
    if (!text.hasText) return []
    const bytes = page.sourceId === 'original' ? original : store.state.pageSources?.find(source => source.id === page.sourceId)?.bytes
    if (!bytes) return []
    let source = sources.get(bytes)
    if (!source) sources.set(bytes, (source = PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false })))
    const document = await source
    if (signal.aborted) throw aborted()
    return suggestForDigitalPage(page, document, text, [])
  }))
  // Another document: what was searched or put aside belongs to the one before.
  useEffect(() => () => session.reset(), [inputs.original, session])
  const { pdf, nativeWidgets, formsKnown, signature, store } = inputs
  // A signed or XFA file came in (inserted pages), or the new set of files is not yet checked: no suggestion stays (Gemini review 3).
  const refused = !!fieldsRefusal({ signature, xfa: (store.state.pages ?? []).some(page => page.hasXfa) })
  useEffect(() => { if (refused) session.drop() }, [refused, session])
  return {
    session,
    keyFor(pageId) {
      if (!pdf || !formsKnown) return null
      const pages = store.state.pages ?? [], index = pages.findIndex(page => page.id === pageId), page = pages[index]
      if (!page || fieldsRefusal({ signature, xfa: pages.some(other => other.hasXfa) }) || nativeWidgets.some(widget => widget.pageIndex === index)) return null
      return `${handleKey(pdf)}`
    },
  }
}

/** The suggestions of one page, kept up to date. */
export function usePageSuggestions(session: FieldSuggestions | undefined, pageId: string) {
  return useSyncExternalStore(
    listener => session?.subscribe(listener) ?? (() => {}),
    () => session?.page(pageId),
  )
}
