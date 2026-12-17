import { useCallback, useRef, useState } from 'react'
import { checkExportAbort } from '../core/pdf/compressPdf'
import { encryptInWorker, exportInWorker, preflightInWorker } from '../core/pdf/exportJob'
import type { ExportChoices, ExportProgress, ExportResult } from '../core/pdf/exportPipeline'
import { downloadFile } from '../core/pdf/downloadPdf'
import { deliverExport as deliver, sharePort, type Delivery } from '../core/exportDelivery'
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
  const prepareExport = useCallback(
    async (choices: ExportChoices, signal: AbortSignal, onProgress: (progress: ExportProgress) => void): Promise<ExportResult> => {
      if (!session.draft || !store.state.pages?.length || pageBusy || session.running('exporting'))
        throw new MessageError(msg('export.unavailable'))
      const task = session.begin('exporting')
      try {
        checkExportAbort(signal)
        const refused = exportGate({ redactionsPending: !!store.state.redactions?.length, checkedVersion: checkedVersionRef.current, version: store.getVersion() })
        if (refused) throw new MessageError(refused)
        const result = await exportInWorker({ ...session.snapshot(), ...choices }, { signal, onProgress })
        checkExportAbort(signal)
        // An outdated result is thrown away, whatever changed in the meantime.
        if (!task.sameState())
          throw new MessageError(msg('export.changedDuring'))
        return result
      } finally {
        task.finish()
      }
    }, [store, pageBusy, session],
  )
  // Asked once: whether the browser can share files does not change while the editor is open.
  const [share] = useState(() => sharePort(typeof navigator === 'undefined' ? undefined : navigator))
  /** The same hand-over for both ways: encrypted in the worker, then downloaded or shared (T39.7). */
  const deliverExport = useCallback(async (bytes: Uint8Array, name: string, password: string | undefined, way: Delivery, signal: AbortSignal) => {
    const task = session.begin('exporting')
    try {
      return await deliver({ bytes, name, type: 'application/pdf' }, { password, way, signal }, {
        encrypt: (input, secret, abort) => encryptInWorker(input, secret, { signal: abort }),
        download: file => downloadFile(file.bytes, file.name, file.type),
        share,
      })
    } finally {
      task.finish()
    }
  }, [session, share])

  return { checkExport, prepareExport, deliverExport, canShare: !!share }
}
