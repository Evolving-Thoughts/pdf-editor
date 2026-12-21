import { useEffect, useRef } from 'react'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { DocumentPage } from '../core/pages'
import type { Redaction } from '../core/redactions'
import { fitZoom, redactionPreview, sharedFill } from '../core/redactionPreview'
import { boxStyle, pageRectOf } from '../core/rects'
import { pageRectToScreen } from '../core/viewport'
import { t } from '../i18n'
import { usePhoneLayout } from './device'

const BOX = { width: 132, height: 168 }, PHONE_BOX = { width: 64, height: 84 }

/** The first page with areas, small, with the areas in the fill they get; drawn from the open document like the page rail,
 *  only while `shown`. Without a document to draw from the paper stays blank and the areas still show. */
export function RedactionMiniature({ pdf, pages, marks, shown }: { pdf: PdfHandle | null; pages: readonly DocumentPage[]; marks: readonly Redaction[]; shown: boolean }) {
  const phone = usePhoneLayout()
  const canvas = useRef<HTMLCanvasElement>(null)
  const preview = redactionPreview(marks, pages)
  const zoom = preview ? fitZoom(preview.size, phone ? PHONE_BOX : BOX) : 1
  const index = preview?.index ?? -1
  useEffect(() => {
    const element = canvas.current
    if (!shown || !pdf || index < 0 || !element || index >= pdf.pageCount) return
    const controller = new AbortController()
    pdf.renderPage(index + 1, element, zoom, controller.signal).catch(() => { /* The paper stays blank; the areas still show. */ })
    return () => controller.abort()
  }, [shown, pdf, index, zoom])
  if (!preview) return null
  const texts = t.exporting.redaction.preview
  const width = preview.size.width * zoom, height = preview.size.height * zoom
  return <figure className="redaction-miniature">
    <div className="redaction-miniature-paper" role="img" aria-label={texts.alt(preview.index + 1, preview.marks.length, sharedFill(preview.marks) ?? 'black')} style={{ width, height }}>
      {shown && pdf && <canvas ref={canvas} aria-hidden="true" />}
      {preview.marks.map(mark => <span key={mark.id} className="redaction-miniature-area" data-fill={mark.fill} aria-hidden="true"
        style={boxStyle(pageRectToScreen(pageRectOf(mark), preview.size.height, zoom))} />)}
    </div>
    <figcaption>{texts.page(preview.index + 1)}{preview.more > 0 && <><br />{texts.more(preview.more)}</>}</figcaption>
  </figure>
}
