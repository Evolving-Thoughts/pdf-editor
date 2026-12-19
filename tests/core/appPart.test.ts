// Claude review 3, finding 4: a file of the app that does not load is said like when opening, for export and redaction too.
import { expect, test, vi } from 'vitest'
import { composeRedactionInWorker, exportInWorker, type ExportJob, type ExportJobMessage, type JobWorker } from '../../src/core/pdf/exportJob'
import { executeJob } from '../../src/core/pdf/exportWorkerCore'
import { exportClearance, failedCheck, FAILED_CHECK } from '../../src/core/exportClearance'
import type { ExportRequest } from '../../src/core/pdf/exportPipeline'
import { MessageError, msg, say } from '../../src/i18n'

vi.mock('../../src/core/pdf/unlockPdf', async original => ({
  ...await original<typeof import('../../src/core/pdf/unlockPdf')>(),
  encryptPdf: async () => { throw new TypeError('Failed to fetch dynamically imported module: http://127.0.0.1/assets/pdf-lib-abc.js') },
}))

class FakeWorker implements JobWorker {
  onmessage: JobWorker['onmessage'] = null
  onerror: JobWorker['onerror'] = null
  onmessageerror: JobWorker['onmessageerror'] = null
  posted: ExportJob[] = []
  postMessage(message: ExportJob) { this.posted.push(message) }
  terminate() {}
}
const request = { original: new Uint8Array([1]), state: { pages: [], overlays: [] }, size: { mode: 'none' } } satisfies ExportRequest
const MISSING = say(msg('pages.appPartMissing'), 'de')

test('a worker script that never loads (404) is a missing part of the app, for export and redaction alike', async () => {
  for (const start of [(spawn: () => JobWorker) => exportInWorker(request, { spawn }), (spawn: () => JobWorker) => composeRedactionInWorker({ original: new Uint8Array([1]), state: { pages: [], overlays: [] } }, { spawn })]) {
    const worker = new FakeWorker(), run = start(() => worker)
    worker.onerror?.(new Event('error') as ErrorEvent)
    await expect(run).rejects.toThrow(MISSING)
  }
})

test('a worker that crashes while running still says that the job failed', async () => {
  const worker = new FakeWorker(), run = exportInWorker(request, { spawn: () => worker })
  worker.onerror?.({ message: 'Uncaught Error: boom' } as ErrorEvent)
  await expect(run).rejects.toThrow(/fehlgeschlagen/)
})

test('a chunk the worker cannot fetch is reported as the missing part, not as the browser\'s sentence', async () => {
  const posted: ExportJobMessage[] = []
  await executeJob({ jobId: 'j', kind: 'encrypt', bytes: new Uint8Array([1]), password: 'x' }, message => { posted.push(message) })
  expect(posted).toEqual([{ jobId: 'j', type: 'error', message: msg('pages.appPartMissing') }])
})

test('a check that failed for a missing part says so in the export dialog; any other failure stays „not completed“', () => {
  const missing = exportClearance(failedCheck(new MessageError(msg('pages.appPartMissing'))), null, new Set())
  expect(missing.kind === 'checked' && missing.open.length).toBe(1)
  expect(failedCheck(new MessageError(msg('pages.appPartMissing'))).assessments[0].message).toEqual(msg('pages.appPartMissing'))
  expect(failedCheck(new Error('irgendwas'))).toBe(FAILED_CHECK)
})
