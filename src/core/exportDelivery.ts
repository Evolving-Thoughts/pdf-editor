// The last step of every export (T39.7): the file leaves the dialog, downloaded or shared. Framework-free (ADR-004): the browser's
// download, share sheet and the encryption worker are ports. Both ways run after the same export clearance (exportFlow.ts,
// `requestStart`) and encrypt the same way; only the hand-over differs.
import { checkExportAbort } from './pdf/compressPdf'

export type Delivery = 'download' | 'share'

/** What one hand-over ended in. `dismissed`: the person closed the share sheet, no failure. `needs-gesture`: the browser refused
 *  to open the sheet because the click was too long ago (preparing took time); one more press shares the ready file. */
export type DeliveryOutcome = 'delivered' | 'dismissed' | 'needs-gesture'

export interface ExportFile { bytes: Uint8Array; name: string; type: string }

export interface DeliveryPorts {
  encrypt(bytes: Uint8Array, password: string, signal: AbortSignal): Promise<Uint8Array>
  download(file: ExportFile): void
  /** Opens the share sheet; rejects with AbortError when dismissed. Absent where the browser cannot share files. */
  share?: (file: ExportFile) => Promise<void>
}

const named = (problem: unknown, name: string) => typeof problem === 'object' && problem !== null && (problem as { name?: unknown }).name === name

export async function deliverExport(
  file: ExportFile,
  options: { password?: string; way: Delivery; signal: AbortSignal },
  ports: DeliveryPorts,
): Promise<DeliveryOutcome> {
  const { password, way, signal } = options
  checkExportAbort(signal)
  if (way === 'share' && !ports.share) throw new Error('Teilen ist in diesem Browser nicht möglich.')
  const bytes = password === undefined ? file.bytes : await ports.encrypt(file.bytes, password, signal)
  checkExportAbort(signal)
  const out = { ...file, bytes }
  if (way === 'download') {
    ports.download(out)
    return 'delivered'
  }
  try {
    await ports.share!(out)
  } catch (problem) {
    // A closed dialog aborts too: that is the dialog's cancel, not a dismissed sheet.
    checkExportAbort(signal)
    if (named(problem, 'AbortError')) return 'dismissed'
    if (named(problem, 'NotAllowedError')) return 'needs-gesture'
    throw problem
  }
  return 'delivered'
}

/** The part of `navigator` the share way needs; a test or another browser can stand in. */
export interface ShareNavigator {
  canShare?: (data: { files: File[] }) => boolean
  share?: (data: { files: File[]; title?: string }) => Promise<void>
}

/** Whether this browser can share a PDF file: only then the dialog offers „Teilen …“. */
export function canSharePdf(navigator: ShareNavigator | undefined): boolean {
  if (!navigator?.canShare || !navigator.share || typeof File === 'undefined') return false
  try {
    return navigator.canShare({ files: [new File([new Uint8Array([37, 80, 68, 70])], 'export.pdf', { type: 'application/pdf' })] })
  } catch {
    return false
  }
}

/** The share port for this browser, or undefined where files cannot be shared. */
export function sharePort(navigator: ShareNavigator | undefined): DeliveryPorts['share'] {
  if (!canSharePdf(navigator)) return undefined
  return file => navigator!.share!({ files: [new File([new Uint8Array(file.bytes)], file.name, { type: file.type })], title: file.name })
}
