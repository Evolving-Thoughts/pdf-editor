// The last step of every export (T39.7): the file leaves the dialog, downloaded or shared. Framework-free (ADR-004): the browser's
// download, share sheet and the encryption worker are ports. Both ways run after the same export clearance (exportFlow.ts,
// `requestStart`) and encrypt the same way; only the hand-over differs.
import { checkExportAbort } from './pdf/compressPdf'

export type Delivery = 'download' | 'share' | 'print'

/** What one hand-over ended in. `dismissed`: the person closed the share sheet, no failure. `needs-gesture`: the browser refused
 *  to open the sheet because the click was too long ago (preparing took time); one more press shares the ready file. */
export type DeliveryOutcome = 'delivered' | 'dismissed' | 'needs-gesture'

export interface ExportFile { bytes: Uint8Array; name: string; type: string }

export interface DeliveryPorts {
  encrypt(bytes: Uint8Array, password: string, signal: AbortSignal): Promise<Uint8Array>
  download(file: ExportFile): void
  /** Opens the share sheet; rejects with AbortError when dismissed. Absent where the browser cannot share files. */
  share?: (file: ExportFile) => Promise<void>
  /** Opens the browser's print dialog. Absent where the browser cannot print a PDF from a page. */
  print?: (file: ExportFile, signal: AbortSignal) => Promise<void>
}

const named = (problem: unknown, name: string) => typeof problem === 'object' && problem !== null && (problem as { name?: unknown }).name === name

/**
 * The encrypted file of the last hand-over, kept by the export dialog (Codex review 9, Gemini review 3). Encrypting takes
 * time; on a phone it uses up the press, the share sheet is refused, and each new press would encrypt again. With the file
 * held, one more press shares it at once. It is only used for the same prepared file and password, and is let go once the
 * file is out, on „Zurück“ and when the dialog closes.
 */
export class DeliveryHold {
  private kept: { source: Uint8Array; password: string; bytes: Uint8Array } | null = null
  get(source: Uint8Array, password: string): Uint8Array | undefined {
    const kept = this.kept
    return kept && kept.source === source && kept.password === password ? kept.bytes : undefined
  }
  keep(source: Uint8Array, password: string, bytes: Uint8Array) { this.kept = { source, password, bytes } }
  release() { this.kept = null }
}

/**
 * The share sheet's answer, or the dialog's cancel, whichever comes first (Codex review 10, Gemini review 2). A phone locked
 * while the sheet is open may never answer; the export must not wait for it. A late answer is ignored.
 */
function untilCancelled<T>(answer: Promise<T>, signal: AbortSignal): Promise<T> {
  answer.catch(() => {})
  return new Promise<T>((resolve, reject) => {
    const cancel = () => reject(new DOMException('Export abgebrochen.', 'AbortError'))
    if (signal.aborted) { cancel(); return }
    signal.addEventListener('abort', cancel, { once: true })
    answer.then(
      value => { signal.removeEventListener('abort', cancel); resolve(value) },
      problem => { signal.removeEventListener('abort', cancel); reject(problem) },
    )
  })
}

export async function deliverExport(
  file: ExportFile,
  options: { password?: string; way: Delivery; signal: AbortSignal; hold?: DeliveryHold },
  ports: DeliveryPorts,
): Promise<DeliveryOutcome> {
  const { password, way, signal, hold } = options
  checkExportAbort(signal)
  if (way === 'share' && !ports.share) throw new Error('Teilen ist in diesem Browser nicht möglich.')
  if (way === 'print') {
    if (!ports.print) throw new Error('Drucken ist in diesem Browser nicht möglich.')
    // Paper has no password: the prepared file itself goes to the print dialog and no copy of it is stored.
    await ports.print(file, signal)
    checkExportAbort(signal)
    return 'delivered'
  }
  // Nothing is awaited before the share sheet when the file is ready: the browser must still see the press.
  let bytes = password === undefined ? file.bytes : hold?.get(file.bytes, password)
  if (bytes === undefined) {
    bytes = await ports.encrypt(file.bytes, password!, signal)
    checkExportAbort(signal)
    hold?.keep(file.bytes, password!, bytes)
  }
  const out = { ...file, bytes }
  if (way === 'download') {
    ports.download(out)
    hold?.release()
    return 'delivered'
  }
  try {
    await untilCancelled(ports.share!(out), signal)
  } catch (problem) {
    // A closed dialog aborts too: that is the dialog's cancel, not a dismissed sheet.
    checkExportAbort(signal)
    if (named(problem, 'AbortError')) return 'dismissed'
    if (named(problem, 'NotAllowedError')) return 'needs-gesture'
    throw problem
  }
  hold?.release()
  return 'delivered'
}

/** The part of `navigator` the share way needs; a test or another browser can stand in. */
interface ShareNavigator {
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
