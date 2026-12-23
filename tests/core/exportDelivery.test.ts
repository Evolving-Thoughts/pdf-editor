import { describe, expect, test, vi } from 'vitest'
import { canSharePdf, deliverExport, DeliveryHold, sharePort, type DeliveryPorts } from '../../src/core/exportDelivery'
import { printPort } from '../../src/core/pdf/printPdf'
import { exportStep, requestStart, START, type ExportStep } from '../../src/core/exportFlow'
import { exportBlocked, exportClearance, exportGate } from '../../src/core/exportClearance'
import { msg } from '../../src/i18n'
import type { PreflightReport } from '../../src/core/pdf/preflight'

const file = { bytes: new Uint8Array([37, 80, 68, 70]), name: 'Vertrag-ausgefuellt.pdf', type: 'application/pdf' }
const ports = (share?: DeliveryPorts['share']) => {
  const calls: string[] = []
  const port: DeliveryPorts = {
    encrypt: vi.fn(async (bytes: Uint8Array) => { calls.push('encrypt'); return new Uint8Array([...bytes, 1]) }),
    download: vi.fn(() => { calls.push('download') }),
    ...(share ? { share: vi.fn(async (shared) => { calls.push('share'); return share(shared) }) } : {}),
  }
  return { port, calls }
}
const signal = () => new AbortController().signal

describe('T39.7: sharing passes the same export clearance as the download', () => {
  const result = { name: 'a.pdf', original: new Uint8Array(4) }
  const report = (confirm: boolean): PreflightReport => ({
    rebuilt: false, textIssues: [], xmpDropped: false,
    assessments: [{ kind: 'signature', state: 'present', decision: confirm ? 'confirm' : 'ok', message: msg('export.check.signature') }],
  })

  test('every way gets the same answer from the one gate: blocked, refused, working and done never start', () => {
    const states: ExportStep[] = [START, { kind: 'prepared', result, problem: null }, exportStep(START, { type: 'prepare', way: 'share' }),
      { kind: 'saving', from: null, progress: '', way: 'download' }, { kind: 'done', name: 'a.pdf', way: 'share' }]
    for (const step of states) for (const blocked of [true, false]) for (const refusal of [null, 'Bitte ein Export-Passwort eingeben.']) {
      const download = requestStart(step, { blocked, refusal, way: 'download' })
      for (const way of ['share', 'print'] as const) {
        const other = requestStart(step, { blocked, refusal, way })
        expect(other && 'start' in other ? { ...other, way: 'download' } : other).toEqual(download)
      }
    }
    // While the check waits or a point is open, nothing starts, also not sharing.
    const open = exportClearance(report(true), null, new Set())
    expect(exportBlocked(open)).toBe(true)
    expect(requestStart(START, { blocked: exportBlocked(open), refusal: null, way: 'share' })).toBeNull()
    expect(requestStart(START, { blocked: exportBlocked(exportClearance(null, null, new Set())), refusal: null, way: 'share' })).toBeNull()
    const confirmed = exportClearance(report(true), null, new Set(['structure:signature']))
    expect(requestStart(START, { blocked: exportBlocked(confirmed), refusal: null, way: 'share' })).toEqual({ start: 'prepare', way: 'share' })
    // A missing password stops sharing as it stops the download.
    expect(requestStart(START, { blocked: false, refusal: 'Bitte ein Export-Passwort eingeben.', way: 'share' })).toEqual({ refuse: 'Bitte ein Export-Passwort eingeben.' })
  })

  test('pending redactions never get out by sharing: the gate before any export work refuses them', () => {
    expect(exportGate({ redactionsPending: true, checkedVersion: 3, version: 3 })).toEqual(msg('export.redactionsPending'))
    expect(exportGate({ redactionsPending: false, checkedVersion: 2, version: 3 })).toEqual(msg('export.changedSinceCheck'))
    expect(exportGate({ redactionsPending: false, checkedVersion: 3, version: 3 })).toBeNull()
  })

  test('a share encrypts exactly like a download, then hands the file to the share sheet', async () => {
    const shared = ports(async () => {})
    expect(await deliverExport(file, { password: 'geheim', way: 'share', signal: signal() }, shared.port)).toBe('delivered')
    expect(shared.calls).toEqual(['encrypt', 'share'])
    expect(shared.port.encrypt).toHaveBeenCalledWith(file.bytes, 'geheim', expect.anything())
    expect(vi.mocked(shared.port.share!).mock.calls[0][0]).toEqual({ ...file, bytes: new Uint8Array([37, 80, 68, 70, 1]) })
    const downloaded = ports()
    expect(await deliverExport(file, { password: 'geheim', way: 'download', signal: signal() }, downloaded.port)).toBe('delivered')
    expect(downloaded.calls).toEqual(['encrypt', 'download'])
  })

  test('closing the share sheet is no failure; a refused sheet asks for one more press; other problems fail', async () => {
    const dismissed = ports(async () => { throw new DOMException('Share canceled', 'AbortError') })
    expect(await deliverExport(file, { way: 'share', signal: signal() }, dismissed.port)).toBe('dismissed')
    const late = ports(async () => { throw new DOMException('Must be handling a user gesture', 'NotAllowedError') })
    expect(await deliverExport(file, { way: 'share', signal: signal() }, late.port)).toBe('needs-gesture')
    const broken = ports(async () => { throw new TypeError('Permission denied') })
    await expect(deliverExport(file, { way: 'share', signal: signal() }, broken.port)).rejects.toThrow('Permission denied')
    // Closing the export dialog during the sheet is the dialog's cancel, not a dismissed sheet.
    const controller = new AbortController()
    const closing = ports(async () => { controller.abort(); throw new DOMException('aborted', 'AbortError') })
    await expect(deliverExport(file, { way: 'share', signal: controller.signal }, closing.port)).rejects.toMatchObject({ name: 'AbortError' })
    await expect(deliverExport(file, { way: 'share', signal: signal() }, ports().port)).rejects.toThrow()
  })

  test('a held file stays ready in the dialog: dismissed or refused, it can be downloaded or shared again', () => {
    const saving: ExportStep = { kind: 'saving', from: null, progress: '', way: 'share' }
    expect(exportStep(saving, { type: 'held', result, notice: null })).toEqual({ kind: 'prepared', result, problem: null })
    expect(exportStep(saving, { type: 'held', result, notice: 'Noch einmal tippen' })).toEqual({ kind: 'prepared', result, problem: null, notice: 'Noch einmal tippen' })
    expect(exportStep(saving, { type: 'saved', name: 'a.pdf' })).toEqual({ kind: 'done', name: 'a.pdf', way: 'share' })
    expect(exportStep(START, { type: 'held', result, notice: null })).toBe(START)
  })

  test('printing hands over the prepared file as it is, without a password, and nothing is downloaded', async () => {
    const { port, calls } = ports(), print = vi.fn(async () => {})
    expect(await deliverExport(file, { password: 'geheim', way: 'print', signal: signal() }, { ...port, print })).toBe('delivered')
    expect(print).toHaveBeenCalledWith(file, expect.anything())
    expect(calls).toEqual([])
    await expect(deliverExport(file, { way: 'print', signal: signal() }, port)).rejects.toThrow()
  })

  test('„Drucken …“ only with a built-in PDF viewer and not on a phone', () => {
    const view = (pdfViewerEnabled: boolean, coarse: boolean) => ({ navigator: { pdfViewerEnabled }, matchMedia: () => ({ matches: coarse }) }) as unknown as Window
    expect(printPort(undefined)).toBeUndefined()
    expect(printPort(view(false, false))).toBeUndefined()
    expect(printPort(view(true, true))).toBeUndefined()
    expect(printPort(view(true, false))).toBeTypeOf('function')
  })

  test('„Teilen …“ only where the browser can share a PDF file', () => {
    expect(canSharePdf(undefined)).toBe(false)
    expect(canSharePdf({ share: async () => {} })).toBe(false)
    expect(canSharePdf({ canShare: () => false, share: async () => {} })).toBe(false)
    expect(canSharePdf({ canShare: () => { throw new TypeError('no files') }, share: async () => {} })).toBe(false)
    const share = vi.fn(async () => {})
    const port = sharePort({ canShare: ({ files }) => files[0].type === 'application/pdf', share })
    expect(port).toBeTypeOf('function')
    void port!(file)
    const [[data]] = share.mock.calls as unknown as [[{ files: File[]; title: string }]]
    expect(data.files[0]).toBeInstanceOf(File)
    expect(data.files[0]).toMatchObject({ name: 'Vertrag-ausgefuellt.pdf', type: 'application/pdf', size: 4 })
  })

  test('a refused share sheet: one more press shares the encrypted file at once, without encrypting again (Codex 9, Gemini 3)', async () => {
    let refuse = true
    const shared = ports(async () => { if (refuse) throw new DOMException('Must be handling a user gesture', 'NotAllowedError') })
    const hold = new DeliveryHold()
    expect(await deliverExport(file, { password: 'geheim', way: 'share', signal: signal(), hold }, shared.port)).toBe('needs-gesture')
    expect(shared.calls).toEqual(['encrypt', 'share'])
    refuse = false
    // The share sheet opens in the same task as the press: nothing is awaited before it, so the browser still sees the press.
    const again = deliverExport(file, { password: 'geheim', way: 'share', signal: signal(), hold }, shared.port)
    expect(shared.calls).toEqual(['encrypt', 'share', 'share'])
    expect(await again).toBe('delivered')
    const [, [second]] = vi.mocked(shared.port.share!).mock.calls
    expect(second.bytes).toEqual(new Uint8Array([37, 80, 68, 70, 1]))
  })

  test('the held file is only used for the same file and password, and is let go once delivered', async () => {
    const shared = ports(async () => { throw new DOMException('Share canceled', 'AbortError') })
    const hold = new DeliveryHold()
    await deliverExport(file, { password: 'geheim', way: 'share', signal: signal(), hold }, shared.port)
    await deliverExport(file, { password: 'anderes', way: 'share', signal: signal(), hold }, shared.port)
    await deliverExport({ ...file, bytes: file.bytes.slice() }, { password: 'anderes', way: 'share', signal: signal(), hold }, shared.port)
    expect(shared.calls.filter(call => call === 'encrypt')).toHaveLength(3)
    const downloaded = ports()
    expect(await deliverExport(file, { password: 'geheim', way: 'download', signal: signal(), hold }, downloaded.port)).toBe('delivered')
    expect(hold.get(file.bytes, 'geheim')).toBeUndefined()
  })

  test('a share sheet that never answers (phone locked) does not hold the export: cancelling ends it, a late answer changes nothing (Codex 10, Gemini 2)', async () => {
    let answer: (() => void) | undefined
    const stuck = ports(() => new Promise<void>(resolve => { answer = resolve }))
    const controller = new AbortController()
    const delivery = deliverExport(file, { way: 'share', signal: controller.signal }, stuck.port)
    await vi.waitFor(() => expect(stuck.calls).toEqual(['share']))
    controller.abort()
    await expect(delivery).rejects.toMatchObject({ name: 'AbortError' })
    answer!()
    // A sheet that fails late after the cancel is no unhandled problem either.
    const late = ports(() => Promise.reject(new TypeError('late')))
    const other = new AbortController()
    const second = deliverExport(file, { way: 'share', signal: other.signal }, late.port)
    other.abort()
    await expect(second).rejects.toMatchObject({ name: 'AbortError' })
  })
})
