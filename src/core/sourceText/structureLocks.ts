/** What the structure tree says about a page's marked content: which MCIDs are locked and which element owns each. */
import { PDFArray, PDFDict, PDFName, PDFNumber, PDFRef } from 'pdf-lib'
import type { PDFDocument, PDFPage } from 'pdf-lib'

const n = PDFName.of

export function structureLocks(doc: PDFDocument, page: PDFPage) {
  // Structure elements with their own replacement text (ActualText/E/Alt)
  // lock exactly the marked-content sequences they own on this page.
  const tree = doc.catalog.lookup(n('StructTreeRoot')),
    seen = new Set<string>(),
    lockedMcids = new Set<number>(),
    // Owning structure element per MCID: lines of one paragraph often carry
    // their own marked-content sequences (LibreOffice) but one element.
    mcidOwner = new Map<number, number>()
  let structureNodes = 0,
    elements = 0,
    lockAllTagged = false
  const pageRef = page.ref.toString()
  const walk = (value: unknown, locked: boolean, pg: string | undefined, depth = 0, owner = 0): void => {
    if (value === undefined || value === null) return
    if (++structureNodes > 50000 || depth > 64) {
      lockAllTagged = true
      return
    }
    if (value instanceof PDFNumber) {
      if (pg === undefined || pg === pageRef) {
        if (locked) lockedMcids.add(value.asNumber())
        mcidOwner.set(value.asNumber(), owner)
      }
      return
    }
    if (value instanceof PDFRef) {
      if (seen.has(value.toString())) return
      seen.add(value.toString())
      walk(doc.context.lookup(value), locked, pg, depth + 1, owner)
      return
    }
    if (value instanceof PDFArray) {
      for (const child of value.asArray()) walk(child, locked, pg, depth + 1, owner)
      return
    }
    if (!(value instanceof PDFDict)) return
    const own = value.get(n('Pg'))
    const at = own instanceof PDFRef ? own.toString() : pg
    const lock =
      locked ||
      value.has(n('ActualText')) ||
      value.has(n('E')) ||
      (value.has(n('Alt')) && value.lookup(n('S'))?.toString() !== '/Figure')
    const type = value.lookup(n('Type'))?.toString()
    if (type === '/MCR') {
      const id = value.lookup(n('MCID'))
      if (id instanceof PDFNumber && !value.has(n('Stm')) && (at === undefined || at === pageRef)) {
        if (lock) lockedMcids.add(id.asNumber())
        mcidOwner.set(id.asNumber(), owner)
      }
      return
    }
    if (type === '/OBJR') return
    walk(value.get(n('K')), lock, at, depth + 1, ++elements)
  }
  if (tree instanceof PDFDict) walk(tree.get(n('K')), false, undefined)
  return { lockedMcids, mcidOwner, lockAllTagged }
}
