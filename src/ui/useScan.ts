// Scannen (T39.10) from the screen: where the scanned pages go while the dialog is open, how they arrive (a new PDF, or pages
// inserted in one undo step), and the text recognition for exactly them once they are drawn, if wanted.
import { useEffect, useRef, useState } from 'react'
import type { DocumentPage } from '../core/pages'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { Workspace } from '../core/workspace'
import { MessageError, msg } from '../i18n'
import type { HeldSelection } from './objectFocus'
import type { ScanDelivery, ScanTarget } from './ScanDialog'

export function useScan(workspace: Workspace<HeldSelection>) {
  const { store, pagesSession } = workspace
  const [target, setTarget] = useState<ScanTarget | null>(null)
  /** The pages the recognition dialog offers first after a scan. */
  const [ocrRange, setOcrRange] = useState<string | null>(null)
  const afterScanRef = useRef<{ first: number; count: number; name?: string } | null>(null)

  /** Scanned pages: a new PDF, or inserted pages in one undo step; afterwards text recognition for exactly them, if wanted. */
  const deliver = async ({ file, how, count, recognize }: ScanDelivery, openFile: (file: File, madeHere: boolean) => Promise<boolean>) => {
    const range = (first: number) => count === 1 ? String(first + 1) : `${first + 1}-${first + count}`
    if (how === 'new') {
      // Kept the shown document, or the opening failed: the scanned pages stay in the dialog (Gemini review 1).
      if (!await openFile(file, true)) throw new MessageError(msg('scan.notOpened'))
      if (recognize) { setOcrRange(range(0)); afterScanRef.current = { first: 0, count, name: file.name } }
      return
    }
    const gap = target && target.kind !== 'new' ? target.gap : store.state.pages?.length ?? 0
    if (!await pagesSession.insert({ kind: 'file', file }, gap)) throw new MessageError(msg('scan.finishFailed'))
    if (recognize) { setOcrRange(range(gap)); afterScanRef.current = { first: gap, count } }
  }

  return { target, open: setTarget, close: () => setTarget(null), ocrRange, endOcrRange: () => setOcrRange(null), deliver, afterScanRef }
}

/** „Danach Text erkennen“ after a scan (T39.10): the recognition dialog opens once the scanned pages are drawn. */
export function useRecognitionAfterScan(scan: ReturnType<typeof useScan>, workspace: Workspace<HeldSelection>, shown: {
  pdf: PdfHandle | null; pagesShown: boolean; pages: readonly DocumentPage[] | undefined
}) {
  const { afterScanRef } = scan
  const { pdf, pagesShown, pages } = shown
  useEffect(() => {
    const wanted = afterScanRef.current
    if (!wanted || !pdf || !pagesShown || (wanted.name && pdf.fileName !== wanted.name) || (pages?.length ?? 0) < wanted.first + wanted.count) return
    afterScanRef.current = null
    workspace.views.openDialog('ocr', wanted.first)
  })
}
