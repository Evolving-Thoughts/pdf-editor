// „Drucken …“: the finished export goes to the browser's own print dialog, from a hidden frame showing the file.
import { checkExportAbort } from './compressPdf'
import { MessageError, msg } from '../../i18n'
import type { DeliveryPorts } from '../exportDelivery'

const LOAD_LIMIT_MS = 30_000

/** The frame of the last print. The print dialog reads it as long as it is open, and no browser says reliably when it closed:
 *  it goes with the next print or with the page. */
let last: { frame: HTMLIFrameElement; url: string } | null = null
function letGo() {
  if (!last) return
  last.frame.remove()
  URL.revokeObjectURL(last.url)
  last = null
}

/** The print port, or undefined where a page cannot print a PDF: without a built-in PDF viewer, and on phones and tablets,
 *  where the frame prints its first page at most. There „Teilen …“ leads to the system's printing. */
export function printPort(view: Window | undefined): DeliveryPorts['print'] {
  if (!view?.navigator.pdfViewerEnabled || view.matchMedia('(pointer: coarse)').matches) return undefined
  return async (file, signal) => {
    checkExportAbort(signal)
    letGo()
    const url = URL.createObjectURL(new Blob([new Uint8Array(file.bytes)], { type: file.type }))
    const frame = view.document.createElement('iframe')
    last = { frame, url }
    frame.className = 'print-frame'
    frame.title = file.name
    frame.setAttribute('aria-hidden', 'true')
    frame.tabIndex = -1
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = view.setTimeout(() => reject(new MessageError(msg('export.printFailed'))), LOAD_LIMIT_MS)
        const settle = (end: () => void) => () => { view.clearTimeout(timer); end() }
        frame.addEventListener('load', settle(resolve), { once: true })
        signal.addEventListener('abort', settle(() => reject(new DOMException('Export abgebrochen.', 'AbortError'))), { once: true })
        frame.src = url
        view.document.body.append(frame)
      })
      checkExportAbort(signal)
      frame.contentWindow!.print()
    } catch (problem) {
      letGo()
      checkExportAbort(signal)
      throw problem instanceof MessageError ? problem : new MessageError(msg('export.printFailed'))
    }
  }
}
