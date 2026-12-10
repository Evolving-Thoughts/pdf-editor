import type { PdfHandle } from '../core/pdf/loadPdf'

type Load = (name: string, bytes: Uint8Array) => Promise<PdfHandle>

/** Only in the dev server (smokes and clicking through, T35.5): `window.__failPageBuilds = n` lets the next n PDF loads fail (page rebuilds, but opening too: set it after opening), so a
 *  failed page rebuild can be shown. The production build leaves it out. */
export function withDevHooks(load: Load): Load {
  if (!import.meta.env.DEV) return load
  return (name, bytes) => {
    const hooks = window as { __failPageBuilds?: number }
    if ((hooks.__failPageBuilds ?? 0) > 0) {
      hooks.__failPageBuilds! -= 1
      return Promise.reject(new Error('Testhaken: Seitenaufbau gescheitert'))
    }
    return load(name, bytes)
  }
}
