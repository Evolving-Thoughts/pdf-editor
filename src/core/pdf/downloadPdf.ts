/** How long a downloaded file stays readable. iOS Safari reads it only after the person confirms its download sheet
 *  (Gemini review 4), so a second was too short. */
export const DOWNLOAD_HOLD_MS = 60_000

const held = new Map<string, ReturnType<typeof setTimeout>>()
let listening = false

function release(url: string) {
  const timer = held.get(url)
  if (timer === undefined) return
  clearTimeout(timer)
  held.delete(url)
  URL.revokeObjectURL(url)
}

export function downloadPdf(bytes: Uint8Array, name: string) {
  downloadFile(bytes, name, 'application/pdf')
}

export function downloadFile(bytes: Uint8Array, name: string, type: string) {
  // No second copy of a large file (pictures as ZIP) unless the bytes sit in shared memory.
  const part = bytes.buffer instanceof ArrayBuffer ? bytes as Uint8Array<ArrayBuffer> : new Uint8Array(bytes)
  const url = URL.createObjectURL(new Blob([part], { type }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.rel = 'noopener'
  a.style.display = 'none'
  // Some browsers ignore a click on a link that is not in the page.
  document.body.append(a)
  a.click()
  a.remove()
  held.set(url, setTimeout(() => release(url), DOWNLOAD_HOLD_MS))
  if (!listening) {
    listening = true
    window.addEventListener('pagehide', () => { for (const url of [...held.keys()]) release(url) })
  }
}
