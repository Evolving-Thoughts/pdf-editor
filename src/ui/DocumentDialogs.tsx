// The dialogs about the document shown: the export, its information, page labels, the watermark, finding sensitive data and
// text recognition. Which of the last five is open the views decide (`views.dialog`).
import type { FoilItem } from '../core/foil'
import { foilSummary, openDraftsNote } from '../core/foil'
import type { WordKeep } from '../core/initials'
import { exportChange } from '../core/exportName'
import { isSecure } from '../core/pdf/documentOutput'
import { setMetadataCommand } from '../core/pdf/metadata'
import { redactedPagesSummary, redactionCheck } from '../core/redactionImpact'
import type { RedactionTarget } from '../core/textRedaction'
import type { Workspace } from '../core/workspace'
import { t, type Text } from '../i18n'
import { DocumentInfoDialog } from './DocumentInfoDialog'
import { ExportDialog } from './ExportDialog'
import type { HeldSelection } from './objectFocus'
import { OcrDialog } from './OcrDialog'
import { PageLabelsDialog } from './PageLabelsDialog'
import { SensitiveDialog } from './SensitiveDialog'
import type { useExportDialog } from './useExportDialog'
import { WatermarkDialog } from './WatermarkDialog'

interface Props {
  workspace: Workspace<HeldSelection>
  exporting: ReturnType<typeof useExportDialog>
  /** The edits on the foil, summed up before the export. */
  foil: readonly FoilItem[]
  /** Text found to redact: marked as pending areas unless locked (`lock` says why). */
  redact: { lock: Text | null; add: (targets: RedactionTarget[]) => number; wordKeep: WordKeep; onWordKeep: (keep: WordKeep) => void }
  /** Pages a scan asked to recognize, until the dialog closes. */
  ocr: { range: string | null; end: () => void }
  setNotice: (notice: string) => void
}

export function DocumentDialogs({ workspace, exporting, foil, redact, ocr, setNotice }: Props) {
  const { session, store, views, pending, sourceText } = workspace
  const { pdf, original: originalBytes } = session
  const documentPages = store.state.pages
  const documentDialog = views.dialog
  const openDrafts = views.main === 'sourceText' ? sourceText.foilItems().length : Object.keys(session.draft?.sourceDrafts ?? {}).length
  return <>
    {exporting.open && <ExportDialog originalName={session.draft?.name ?? pdf?.fileName ?? t.app.main.exportFallback} change={exportChange(store.state, store.canUndo, session.draft?.asOpened)} summary={[redactedPagesSummary(documentPages ?? []), foilSummary(foil)].filter(Boolean).join(' · ')} notExported={openDraftsNote(openDrafts)} confidential={isSecure(store.state)} redaction={redactionCheck(documentPages ?? [])} onRepairRedaction={pending.canRepair ? exporting.repairRedaction : undefined} onCancel={exporting.cancel} onCheck={exporting.checkExport} onJump={exporting.jumpToIssue} onPrepare={exporting.prepareExport} onImages={exporting.prepareImages} pageCount={documentPages?.length ?? 0} onDeliver={exporting.deliverExport} canShare={exporting.canShare} canPrint={exporting.canPrint}/> }
    {documentDialog === 'info' && originalBytes && <DocumentInfoDialog original={originalBytes} redacted={isSecure(store.state)} edit={store.state.metadata} onApply={edit => store.dispatch(setMetadataCommand(store.state.metadata, edit))} onClose={() => views.closeDialog()} />}
    {documentDialog === 'labels' && pdf && <PageLabelsDialog pdf={pdf} store={store} onClose={() => views.closeDialog()} />}
    {documentDialog === 'watermark' && pdf && <WatermarkDialog pdf={pdf} store={store} startPage={views.viewedPage} onClose={() => views.closeDialog()} />}
    {documentDialog === 'sensitive' && pdf && documentPages && <SensitiveDialog pdf={pdf} pages={documentPages} wordKeep={redact.wordKeep} onWordKeep={redact.onWordKeep} lock={redact.lock}
      onMark={targets => { const added = redact.add(targets); setNotice(added ? t.app.main.marked(added) : t.app.main.alreadyMarked); return added }} onClose={() => views.closeDialog()} />}
    {documentDialog === 'ocr' && pdf && <OcrDialog pdf={pdf} store={store} initialPage={views.viewedPage} initialRange={ocr.range ?? undefined} onClose={() => { ocr.end(); views.closeDialog() }} />}
  </>
}
