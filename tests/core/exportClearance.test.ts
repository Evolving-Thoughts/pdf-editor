import { describe, expect, it } from 'vitest'
import { exportBlocked, exportClearance, FAILED_CHECK, type ClearancePoint } from '../../src/core/exportClearance'
import type { PreflightReport, TextIssue } from '../../src/core/pdf/preflight'
import type { RedactionCheck } from '../../src/core/redactionImpact'
import { msg } from '../../src/i18n'

const clean: PreflightReport = { rebuilt: true, textIssues: [], xmpDropped: false, assessments: [{ kind: 'attachments', state: 'none', decision: 'ok', message: msg('export.check.none', 'attachments') }] }
const issue: TextIssue = { overlayId: 'box', pageIndex: 0, characters: ['€'], font: 'Courier', excerpt: '5 €' }
const rejected: PreflightReport = { ...clean, assessments: [{ kind: 'xfa', state: 'present', decision: 'reject', message: msg('export.check.signature') }] }
const cutCheck: RedactionCheck = { pages: 1, cut: [{ pageIndex: 0, areas: 2 }], unknown: [] }
const noCut: RedactionCheck = { pages: 1, cut: [], unknown: [] }

describe('Export-Freigabe over all combinations (T33.6)', () => {
  it('while the check runs nothing goes out', () => {
    expect(exportClearance(null, cutCheck, new Set())).toEqual({ kind: 'checking' })
    expect(exportBlocked(exportClearance(null, null, new Set()))).toBe(true)
  })
  it('a refused file stays refused, whatever is confirmed', () => {
    const all = new Set<ClearancePoint>(['text', 'cut', 'residue', 'structure:xfa'])
    expect(exportClearance(rejected, cutCheck, all)).toEqual({ kind: 'rejected', reason: msg('export.check.signature') })
    expect(exportBlocked(exportClearance(rejected, null, all))).toBe(true)
  })

  /** Every combination of: check failed, text problems, cut areas, cross-check residue – each confirmed or not. */
  const findings = [
    { point: 'structure:signature' as const, report: (r: PreflightReport) => ({ ...r, assessments: [...r.assessments, ...FAILED_CHECK.assessments] }) },
    { point: 'text' as const, report: (r: PreflightReport) => ({ ...r, textIssues: [issue] }) },
    { point: 'cut' as const, report: (r: PreflightReport) => r },
    { point: 'residue' as const, report: (r: PreflightReport) => ({ ...r, redaction: { checked: [0, 1], skipped: [], residue: [1], raster: [] } }) },
  ]
  for (let present = 0; present < 16; present++) for (let confirmedMask = 0; confirmedMask < 16; confirmedMask++) {
    if ((confirmedMask & ~present) !== 0) continue
    const found = findings.filter((_, i) => present & (1 << i)), confirmed = findings.filter((_, i) => confirmedMask & (1 << i))
    const label = `found ${found.map(f => f.point).join(', ') || 'nothing'}; confirmed ${confirmed.map(f => f.point).join(', ') || 'nothing'}`
    it(label, () => {
      const report = found.reduce((r, f) => f.report(r), clean)
      const redaction = found.some(f => f.point === 'cut') ? cutCheck : noCut
      const clearance = exportClearance(report, redaction, new Set(confirmed.map(f => f.point)))
      if (clearance.kind !== 'checked') throw new Error(clearance.kind)
      expect(clearance.asked).toEqual(found.map(f => f.point))
      expect(clearance.open).toEqual(found.filter(f => !confirmed.includes(f)).map(f => f.point))
      expect(exportBlocked(clearance)).toBe(found.length > confirmed.length)
      expect(clearance.clean).toBe(!found.some(f => f.point === 'structure:signature' || f.point === 'text'))
      expect(!!clearance.cut).toBe(found.some(f => f.point === 'cut'))
      expect(!!clearance.residue).toBe(found.some(f => f.point === 'residue'))
    })
  }
  it('a confirmation of a point that is not asked changes nothing', () => {
    const clearance = exportClearance(clean, null, new Set<ClearancePoint>(['cut', 'text']))
    expect(clearance).toMatchObject({ kind: 'checked', asked: [], open: [], clean: true })
    expect(exportBlocked(clearance)).toBe(false)
  })
  it('a failed check asks to be confirmed, it is never clean', () => {
    const clearance = exportClearance(FAILED_CHECK, null, new Set())
    expect(clearance).toMatchObject({ kind: 'checked', asked: ['structure:signature'], clean: false })
    expect(exportBlocked(clearance)).toBe(true)
  })
})
