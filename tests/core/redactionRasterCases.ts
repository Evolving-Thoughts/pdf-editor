// Today's raster output of every case of Teil A, checked as it is (T26.1) and after the fonts are cleaned (T26.2b).
// Both checks share one output per case; the cases are split over two test files so they run side by side.
import { describe, expect, test } from 'vitest'
import { cleanFonts } from '../../src/core/redaction/fontClean'
import { verifyRedaction } from '../../src/core/redaction/verify'
import { fixture, fixtures, rasterOutput } from './redactionVerifyFixture'

export const IDS = ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7', 'R8', 'R9', 'R10', 'R11', 'R12', 'R13', 'R14', 'R15', 'R16', 'R17', 'R18', 'R19', 'R20', 'R21', 'R22', 'R23', 'R24', 'R25', 'R26', 'R27', 'R29', 'R30', 'R31', 'R32', 'R33', 'R34', 'R35']
/** Cases today's raster path refuses as a whole (nothing applied): a form shared with a retained page. */
export const RASTER_REFUSES = new Set(['R11'])
/** Fonts the cleaner refuses (R34): checked in redactionFontClean. */
const CLEAN_REFUSES = new Set(['R11', 'R34'])
/**
 * What today's raster output leaves before fonts are cleaned (T26.2b): only font
 * findings, the shared font keeps a character that now appears nowhere.
 */
const RASTER_LEFTOVERS: Record<string, string[]> = {
  R22: ['font'], R23: ['font'], R29: ['font'], R30: ['font'], R31: ['font'], R32: ['font'], R33: ['font'], R35: ['font'],
}
const HALF = Math.ceil(IDS.length / 2)
/** The two halves of IDS, one per test file. */
export const RASTER_PARTS = [IDS.slice(0, HALF), IDS.slice(HALF)] as const

export function rasterCases(ids: readonly string[]) {
  describe("today's raster output passes the check", () => {
    for (const id of ids.filter(id => !RASTER_REFUSES.has(id))) test(id, async () => {
      const f = await fixture(id), report = await verifyRedaction(await rasterOutput(f.bytes, f.areas), f.areas, f.canaries)
      expect(new Set(report.findings.map(f => f.kind))).toEqual(new Set(RASTER_LEFTOVERS[id] ?? []))
      expect(report.ok).toBe(!RASTER_LEFTOVERS[id])
      expect(report.inspected.images).toBeGreaterThan(0)
    })
  })
  describe("after every image fallback the shared fonts are cleaned too (today's raster output of every case)", () => {
    test.each(ids.filter(id => !CLEAN_REFUSES.has(id)))('%s', async id => {
      const f = await fixture(id), cleaned = await cleanFonts(await rasterOutput(f.bytes, f.areas))
      expect((await verifyRedaction(cleaned.bytes, f.areas, f.canaries)).findings).toEqual([])
    })
  })
}

export function rasterCasesCovered() {
  test('the two files together check every fixture, each once', async () => {
    expect((await fixtures()).length).toBe(34)
    expect([...RASTER_PARTS[0], ...RASTER_PARTS[1]]).toEqual((await fixtures()).map(f => f.id))
  })
}
