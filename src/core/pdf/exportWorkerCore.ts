// Worker side of an export job, separated from `self` so it can run in tests.
// Messages carry only what the user is meant to read: never document content or passwords.
import type { ExportJob, ExportJobMessage, JobResult } from './exportJob'
import { extractPages, runExport } from './exportPipeline'
import { preflightExport } from './preflight'
import { composeRedaction, finishRedaction } from './redactionPipeline'
import { encodeCompressedImage } from '../images/compressImage'
import { encryptPdf } from './unlockPdf'
import { MessageError, msg } from '../../i18n'
import { APP_PART_MISSING, missingAppPart } from './appPart'

const buffersOf = (result: JobResult): ArrayBuffer[] => {
  if ('assessments' in result) return []
  const views = result instanceof Uint8Array ? [result]
    : 'composite' in result ? [result.composite, result.removed]
      : 'kind' in result ? (result.kind === 'done' ? [result.bytes] : [])
        : [result.original, result.compression?.bytes, result.optimization?.bytes, result.target?.bytes]
  const buffers = new Set(views.flatMap(view => (view ? [view.buffer as ArrayBuffer] : [])))
  return [...buffers]
}

export async function executeJob(job: ExportJob, post: (message: ExportJobMessage, transfer?: ArrayBuffer[]) => void): Promise<void> {
  const { jobId } = job
  try {
    const result: JobResult = job.kind === 'redact-compose'
      ? await composeRedaction(job.snapshot)
      : job.kind === 'redact-finish'
        ? await finishRedaction(job.input)
        : job.kind === 'encrypt'
      ? await encryptPdf(job.bytes, job.password)
      : job.kind === 'preflight'
        ? await preflightExport(job.input)
        : job.kind === 'extract'
          ? await extractPages(job.document, job.ids)
          : await runExport(job.request, encodeCompressedImage, { onProgress: progress => post({ jobId, type: 'progress', progress }) })
    post({ jobId, type: 'done', result }, buffersOf(result))
  } catch (problem) {
    const fallback = job.kind === 'redact-compose' || job.kind === 'redact-finish' ? msg('export.redactionFailed') : msg('export.failed')
    const message = missingAppPart(problem) ? APP_PART_MISSING
      : problem instanceof MessageError ? problem.msg : problem instanceof Error && problem.message ? problem.message : fallback
    post({ jobId, type: 'error', message })
  }
}
