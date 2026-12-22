import { useCallback, useRef, useState } from 'react'
import { checkExportAbort } from '../core/pdf/compressPdf'
import { encryptInWorker, exportInWorker, preflightInWorker } from '../core/pdf/exportJob'
import type { ExportChoices, ExportProgress, ExportResult } from '../core/pdf/exportPipeline'
import { downloadFile } from '../core/pdf/downloadPdf'
import { printPort } from '../core/pdf/printPdf'
import { deliverExport as deliver, sharePort, type Delivery, type DeliveryHold, type ExportFile } from '../core/exportDelivery'
import { pageImagesOf, type ImageNames, type PageImageOptions, type PageImagesProgress } from '../core/pageImages'
import { rasterizeExport } from '../core/pdf/loadPdf'
import type { DocumentSnapshot } from '../core/pdf/documentOutput'
import { exportGate } from '../core/exportClearance'
import type { DocumentSession } from '../core/documentSession'
import type { EditorStore } from '../core/editorStore'
import { MessageError, msg } from '../i18n'

/** The export dialog's three steps. Each runs in a worker and refuses an outdated state. */
export function useExportFlow(store: EditorStore, session: DocumentSession, pageBusy: boolean) {
  // The export must describe the same editing state as the check the user read.
  const checkedVersionRef = useRef<number | null>(null)

  const checkExport = useCallback(async (signal: AbortSignal) => {
    if (!session.draft || !store.state.pages?.length) throw new MessageError(msg('export.unavailable'))
    const version = store.getVersion()
    try {
      return await preflightInWorker(session.snapshot(), { signal })
    } finally {
      // A failed check is confirmed in the dialog, and that answer is about this state too.
      // A check of a closed dialog says nothing about the one open now.
      if (!signal.aborted) checkedVersionRef.current = version
    }
  }, [store, session])
  /** One export run behind the export clearance (T35.3, T39.7, T39.11): the same guards for a PDF and for page pictures. */
  const guarded = useCallback(async <T,>(signal: AbortSignal, work: (snapshot: DocumentSnapshot) => Promise<T>): Promise<T> => {
    if (!session.draft || !store.state.pages?.length || pageBusy || session.running('exporting'))
      throw new MessageError(msg('export.unavailable'))
    const task = session.begin('exporting')
    try {
      checkExportAbort(signal)
      const refused = exportGate({ redactionsPending: !!store.state.redactions?.length, checkedVersion: checkedVersionRef.current, version: store.getVersion() })
      if (refused) throw new MessageError(refused)
      const result = await work(session.snapshot())
      checkExportAbort(signal)
      // An outdated result is thrown away, whatever changed in the meantime.
      if (!task.sameState())
        throw new MessageError(msg('export.changedDuring'))
      return result
    } finally {
      task.finish()
    }
  }, [store, pageBusy, session])
  const prepareExport = useCallback(
    (choices: ExportChoices, signal: AbortSignal, onProgress: (progress: ExportProgress) => void): Promise<ExportResult> =>
      guarded(signal, snapshot => exportInWorker({ ...snapshot, ...choices }, { signal, onProgress })),
    [guarded],
  )
  /** Pages as pictures (T39.11): the export PDF from the worker, rendered here by PDF.js. */
  const prepareImages = useCallback(
    (options: PageImageOptions, names: ImageNames, signal: AbortSignal, onProgress: (progress: PageImagesProgress) => void): Promise<ExportFile> =>
      guarded(signal, snapshot => pageImagesOf(snapshot, options, {
        exportPdf: async (request, abort) => (await exportInWorker(request, { signal: abort })).original,
        rasterize: rasterizeExport,
      }, names, { signal, onProgress })),
    [guarded],
  )
  // Asked once: whether the browser can share files does not change while the editor is open.
  const [share] = useState(() => sharePort(typeof navigator === 'undefined' ? undefined : navigator))
  const [print] = useState(() => printPort(typeof window === 'undefined' ? undefined : window))
  /** The same hand-over for every way: encrypted in the worker, then downloaded or shared (T39.7); printed as it is. */
  const deliverExport = useCallback(async (file: ExportFile, password: string | undefined, way: Delivery, signal: AbortSignal, hold?: DeliveryHold) => {
    const task = session.begin('exporting')
    try {
      // A share sheet that never answers ends with the dialog's cancel, so the editor is never left locked (Codex 10).
      return await deliver(file, { password, way, signal, hold }, {
        encrypt: (input, secret, abort) => encryptInWorker(input, secret, { signal: abort }),
        download: file => downloadFile(file.bytes, file.name, file.type),
        share,
        print,
      })
    } finally {
      task.finish()
    }
  }, [session, share, print])

  return { checkExport, prepareExport, prepareImages, deliverExport, canShare: !!share, canPrint: !!print }
}
