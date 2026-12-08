import { findGlyphSources, inspectPageSource, previewPageSource } from './mixedPdf'
import { previewPageSources } from './mixedBatch'
import type { SourceSelection } from './sourceTypes'
import type { EditWay } from './mixedPdf'
import { postedFailure } from './refusal'
import { MessageError, msg } from '../../i18n'
interface Message { action: 'inspect' | 'preview' | 'glyphs'; chars?: string[]; bytes: ArrayBuffer; selection?: SourceSelection; replacement?: string; edits?: { selection: SourceSelection; replacement: string; way?: EditWay }[]; pageIndex?: number }
self.onmessage = async (event: MessageEvent<Message>) => {
  try {
    const { action, bytes, selection, replacement, edits, pageIndex, chars } = event.data
    if (action === 'inspect') self.postMessage({ value: await inspectPageSource(new Uint8Array(bytes), pageIndex ?? 0) })
    else if (action === 'glyphs') {
      if (!selection || !Array.isArray(chars)) throw new MessageError(msg('sourceText.worker.badSearch'))
      self.postMessage({ value: await findGlyphSources(new Uint8Array(bytes), selection, chars) })
    }
    else {
      let result: Uint8Array
      if (edits) {
        if (!Array.isArray(edits) || edits.some(e => !e?.selection || typeof e.replacement !== 'string' || (e.way !== undefined && (typeof e.way !== 'object' || e.way === null)))) throw new MessageError(msg('sourceText.worker.badRequest'))
        result = await previewPageSources(new Uint8Array(bytes), edits)
      } else {
        if (!selection || typeof replacement !== 'string') throw new MessageError(msg('sourceText.worker.badRequest'))
        result = await previewPageSource(new Uint8Array(bytes), selection, replacement)
      }
      const out = result.buffer.byteLength === result.byteLength ? result.buffer as ArrayBuffer : result.slice().buffer
      self.postMessage({ value: out }, { transfer: [out] })
    }
  } catch (error) { self.postMessage(postedFailure(error)) }
}
