// Core module: jobs for a worker the app talks to itself (export, „Text ändern“, scanning). It owns what each of them needs:
// a deadline, cancelling through an AbortSignal, a crashed worker or an unreadable answer, answers that come too late, and
// which answer belongs to which job. PDF.js and tesseract.js speak to their own workers and are not driven through here.

export interface WorkerLike<Request, Reply> {
  onmessage: ((event: MessageEvent<Reply>) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  onmessageerror: ((event: MessageEvent) => void) | null
  postMessage(message: Request, transfer?: Transferable[]): void
  terminate(): void
}

/** What a message means for one job: its result, its failure, or nothing yet (progress, or another job's answer). */
export type Answer<T> = { value: T } | { error: unknown } | null

/** What a job ends with when the worker does not answer it. */
export interface WorkerFailures {
  aborted(): unknown
  timedOut(): unknown
  crashed(event: ErrorEvent): unknown
  unreadable(): unknown
  /** `postMessage` threw, e.g. for a request that cannot be cloned. */
  unsent(problem: unknown): unknown
}

export interface WorkerJob<Request, Reply, T> {
  /** The request, or how to make it once the deadline runs (a copy of large bytes counts towards it). A throw fails the job. */
  request: Request | (() => { request: Request; transfer?: Transferable[] })
  transfer?: Transferable[]
  /** Jobs that share a worker need answers that name their job, or one could take another's answer. */
  read(reply: Reply): Answer<T>
  signal?: AbortSignal
  timeoutMs?: number
}

interface Waiting<Reply> {
  read(reply: Reply): Answer<unknown>
  end(answer: { value: unknown } | { error: unknown }): void
}

/**
 * Jobs on one worker, started when the first job comes. A crash, an unreadable answer, a missed deadline or a request that
 * cannot be sent fails every job still waiting and ends the worker: it may be stuck, and the next job starts a new one.
 * An aborted job is dropped; its work can only be stopped by ending the worker, which happens once no other job waits on it.
 * With `idle`, a worker that answered everything is handed over (to end it or keep it in a pool) instead of staying.
 */
export class WorkerJobs<Request, Reply> {
  private worker: WorkerLike<Request, Reply> | null = null
  private readonly waiting = new Set<Waiting<Reply>>()
  private readonly spawn: () => WorkerLike<Request, Reply>
  private readonly failures: WorkerFailures
  private readonly idle?: (worker: WorkerLike<Request, Reply>) => void

  constructor(spawn: () => WorkerLike<Request, Reply>, failures: WorkerFailures, idle?: (worker: WorkerLike<Request, Reply>) => void) {
    this.spawn = spawn
    this.failures = failures
    this.idle = idle
  }

  run<T>(job: WorkerJob<Request, Reply, T>): Promise<T> {
    const { signal, timeoutMs } = job
    if (signal?.aborted) return Promise.reject(this.failures.aborted())
    let worker: WorkerLike<Request, Reply>
    // A worker that cannot be made (a bad script address) fails this job, never its caller's code.
    try { worker = this.worker ??= this.started() } catch (problem) { return Promise.reject(problem) }
    return new Promise<T>((resolve, reject) => {
      const entry: Waiting<Reply> = {
        read: job.read,
        end: answer => {
          this.waiting.delete(entry)
          clearTimeout(timer)
          signal?.removeEventListener('abort', abort)
          if ('value' in answer) resolve(answer.value as T)
          else reject(answer.error)
        },
      }
      const abort = () => {
        entry.end({ error: this.failures.aborted() })
        if (!this.waiting.size) this.dismiss()?.terminate()
      }
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => this.close(this.failures.timedOut()), timeoutMs)
      this.waiting.add(entry)
      signal?.addEventListener('abort', abort, { once: true })
      let made: { request: Request; transfer?: Transferable[] }
      try {
        made = typeof job.request === 'function' ? (job.request as () => typeof made)() : { request: job.request, transfer: job.transfer }
      } catch (problem) {
        entry.end({ error: problem })
        if (!this.waiting.size && this.idle) this.idle(this.dismiss()!)
        return
      }
      try {
        if (made.transfer) worker.postMessage(made.request, made.transfer)
        else worker.postMessage(made.request)
      } catch (problem) {
        this.close(this.failures.unsent(problem))
      }
    })
  }

  /** Fails every job still waiting with `reason` and ends the worker. */
  close(reason: unknown) {
    for (const entry of [...this.waiting]) entry.end({ error: reason })
    this.dismiss()?.terminate()
  }

  private started(): WorkerLike<Request, Reply> {
    const worker = this.spawn()
    worker.onmessage = ({ data }) => {
      for (const entry of this.waiting) {
        const answer = entry.read(data)
        if (!answer) continue
        entry.end(answer)
        if (!this.waiting.size && this.idle) this.idle(this.dismiss()!)
        return
      }
    }
    worker.onerror = event => this.close(this.failures.crashed(event))
    worker.onmessageerror = () => this.close(this.failures.unreadable())
    return worker
  }

  /** Lets go of the worker without ending it: no answer of it reaches a job any more. */
  private dismiss() {
    const worker = this.worker
    if (worker) worker.onmessage = worker.onerror = worker.onmessageerror = null
    this.worker = null
    return worker
  }
}

/** One job on a worker of its own. Afterwards the worker is ended; `idle` gets a worker that answered, e.g. for a pool. */
export function runWorkerJob<Request, Reply, T>(
  spawn: () => WorkerLike<Request, Reply>,
  job: WorkerJob<Request, Reply, T>,
  failures: WorkerFailures,
  idle: (worker: WorkerLike<Request, Reply>) => void = worker => worker.terminate(),
): Promise<T> {
  return new WorkerJobs(spawn, failures, idle).run(job)
}
