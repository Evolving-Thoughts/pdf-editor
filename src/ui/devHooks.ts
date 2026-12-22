import type { EditorStore } from '../core/editorStore'
import type { EditorViews } from '../core/editorViews'
import type { PdfHandle } from '../core/pdf/loadPdf'
import { listDrafts, loadDraft } from '../core/persistence/drafts'
import type { VaultHandle } from '../core/vault/vaultDb'

type Load = (name: string, bytes: Uint8Array, signal?: AbortSignal) => Promise<PdfHandle>

/** Only in the dev server (smokes and clicking through, T35.5): `window.__failPageBuilds = n` lets the next n PDF loads fail (page rebuilds, but opening too: set it after opening), so a
 *  failed page rebuild can be shown. The production build leaves it out. */
export function withDevHooks(load: Load): Load {
  if (!import.meta.env.DEV) return load
  return (name, bytes, signal) => {
    const hooks = window as { __failPageBuilds?: number }
    if ((hooks.__failPageBuilds ?? 0) > 0) {
      hooks.__failPageBuilds! -= 1
      return Promise.reject(new Error('Testhaken: Seitenaufbau gescheitert'))
    }
    return load(name, bytes, signal)
  }
}

/** Only in the dev server (T39.1): `await window.__savedDrafts()` gives what „Zuletzt bearbeitet“ holds, opened with the key of
 *  this tab, newest first and without the PDF bytes; empty while the vault is not open. The stores themselves are sealed, so a
 *  smoke that checks what was saved asks here. */
export function exposeSavedDrafts(vault: { readonly handle: VaultHandle | null }): () => void {
  if (!import.meta.env.DEV) return () => undefined
  const hooks = window as { __savedDrafts?: () => Promise<unknown[]> }
  hooks.__savedDrafts = async () => {
    const handle = vault.handle
    if (!handle) return []
    const records = []
    for (const { id } of await listDrafts(handle)) {
      const record = await loadDraft(handle, id)
      if (record) records.push({ ...record, pdfBytes: record.pdfBytes.byteLength, pageSources: record.pageSources?.map(source => source.id) })
    }
    return records
  }
  return () => { delete hooks.__savedDrafts }
}

/** Only in the dev server: a component that throws while it draws, as long as `window.__throwIn({ main, overlays })` says so (the
 *  open main view, how many objects the document has). It is asked whenever the app draws. */
export function CrashHook({ views, store }: { views: EditorViews; store: EditorStore }) {
  const hooks = window as { __throwIn?: (shown: { main: string; overlays: number }) => boolean }
  if (hooks.__throwIn?.({ main: views.main, overlays: store.state.overlays.length })) throw new Error('Testhaken: Darstellung gescheitert')
  return null
}
