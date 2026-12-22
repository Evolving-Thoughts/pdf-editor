// The forms of the document shown: the fields the PDF brings (read once per set of pages), whether its signature allows new
// fields (T39.4), and the suggestions for fields drawn on the page.
import { useEffect } from 'react'
import { fieldsRefusal, type SignatureCheck } from '../core/formFields/fields'
import type { NativeWidget } from '../core/forms'
import type { DocumentPage } from '../core/pages'
import { inspectNativeForms, needsNativeFormInspection } from '../core/pdf/acroForm'
import { checkedSignature, outputSignature, sourcesKey } from '../core/pdf/signedSources'
import type { Workspace } from '../core/workspace'
import { errorText, t, type Msg } from '../i18n'
import type { Latest } from './latest'
import type { HeldSelection } from './objectFocus'
import { useDocumentState } from './useDocumentState'
import { useFieldSuggestions } from './useFieldSuggestions'

/** `refused`: read by the editor mode when a tool starts, set after each render. */
export function useDocumentForms(workspace: Workspace<HeldSelection>, refused: Latest<Msg | null>, setError: (problem: string) => void) {
  const { store, session } = workspace
  const { pdf, original: originalBytes } = session
  const documentPages = store.state.pages, documentSources = store.state.pageSources
  // The answer holds the files it checked: pages from another file make it pending until they are checked too.
  const [signatureHeld, setSignatureHeld] = useDocumentState<{ key: string; answer: Exclude<SignatureCheck, 'pending'> } | null>(session, null)
  const signature = checkedSignature(signatureHeld, documentPages ?? [])
  // Signed, not yet known unsigned, or XFA: no new form fields (T39.4), for the tool and the suggestions alike.
  const fieldsRefused = fieldsRefusal({ signature, xfa: !!documentPages?.some(page => page.hasXfa) })
  useEffect(() => refused.set(fieldsRefused))
  const [formInfo, setFormInfo] = useDocumentState<{ pages: DocumentPage[]; widgets: NativeWidget[]; unsupported: string[] } | null>(session, null)
  /** Read for the pages as they are now; until then (or after they change) none. */
  const known = formInfo?.pages === documentPages ? formInfo : null
  const nativeWidgets = known?.widgets ?? []
  useEffect(() => {
    if (!originalBytes || !documentPages || !documentPages.some(needsNativeFormInspection)) return
    let cancelled = false
    void inspectNativeForms(new Uint8Array(originalBytes), documentSources ?? [], documentPages).then(result => {
      if (!cancelled) setFormInfo({ pages: documentPages, ...result })
    }).catch(problem => { if (!cancelled) setError(errorText(problem, t.app.main.formsUnreadable)) })
    return () => { cancelled = true }
  }, [originalBytes, documentPages, documentSources, setError, setFormInfo])
  useEffect(() => {
    if (!originalBytes || !documentPages?.length) return
    // An answer for the document before a switch does not count for the next one.
    let cancelled = false
    const generation = session.generation
    // Every file of the document counts, as in the export (outputSignature); asked again when pages come or go.
    const key = sourcesKey(documentPages)
    void outputSignature(originalBytes, documentSources ?? [], documentPages).then(answer => {
      if (!cancelled && session.generation === generation) setSignatureHeld({ key, answer })
    })
    return () => { cancelled = true }
  }, [originalBytes, documentSources, documentPages, session, setSignatureHeld])
  const suggestions = useFieldSuggestions({ store, pdf: pdf ?? null, original: originalBytes, nativeWidgets, signature,
    formsKnown: !documentPages?.some(needsNativeFormInspection) || !!known })
  return {
    /** The document's own fields are part of an XFA form, which the app leaves as it is. */
    xfa: !!documentPages?.some(page => page.hasXfa),
    signature, fieldsRefused, nativeWidgets, suggestions,
    /** The fields for the foil list, once read. */
    fields: known?.widgets,
    /** Kinds of fields the app cannot fill, named once they are read. */
    unsupported: known?.unsupported ?? [],
  }
}
