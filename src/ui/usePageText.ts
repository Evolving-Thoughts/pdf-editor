import { useCallback, useEffect, useState } from 'react'
import type { DocumentPage } from '../core/pages'
import type { Redaction } from '../core/redactions'
import type { LoadPageText } from '../core/textCache'
import { markCoverage, snapMark, type Cover, type Cut } from '../core/textCover'

/** What lies under a pending area, as far as known. `cut` is set exactly when `cover` is partial; `snapped`: the area grown over the lines and words it cuts. */
export type AreaText =
  | { kind: 'checking' }
  | { kind: 'unreadable' }
  | { kind: 'measured'; cover: Cover; cut: Cut | null; snapped: Redaction }

/** Reads the text of every page with marks; a page whose text cannot be read leaves its marks unreadable, the others still count. */
export async function measureMarks(marks: readonly Redaction[], pages: readonly DocumentPage[], load: LoadPageText): Promise<Map<string, AreaText>> {
  const result = new Map<string, AreaText>()
  const pageIds = [...new Set(marks.map(mark => mark.pageId))]
  await Promise.all(pageIds.map(async pageId => {
    const index = pages.findIndex(page => page.id === pageId), own = marks.filter(mark => mark.pageId === pageId)
    try {
      if (index < 0) throw new Error('Seite fehlt')
      const { glyphs, size } = await load(index)
      for (const mark of own) {
        const { cover, cut } = markCoverage(mark, glyphs, size.height, own)
        result.set(mark.id, { kind: 'measured', cover, cut, snapped: snapMark(mark, glyphs, size) })
      }
    } catch {
      for (const mark of own) result.set(mark.id, { kind: 'unreadable' })
    }
  }))
  return result
}

const CHECKING: AreaText = { kind: 'checking' }

/** The text under each pending area; while the marks or the view are newer than the last measurement every area is `checking`. */
export function useAreaText(marks: readonly Redaction[], pages: readonly DocumentPage[] | undefined, load: LoadPageText): (id: string) => AreaText {
  const [measured, setMeasured] = useState<{ marks: readonly Redaction[]; load: LoadPageText; text: Map<string, AreaText> } | null>(null)
  useEffect(() => {
    if (!marks.length || !pages) return
    let cancelled = false
    void measureMarks(marks, pages, load).then(text => { if (!cancelled) setMeasured({ marks, load, text }) })
    return () => { cancelled = true }
  }, [marks, pages, load])
  const current = measured?.marks === marks && measured.load === load ? measured.text : null
  return useCallback((id: string) => current?.get(id) ?? CHECKING, [current])
}
