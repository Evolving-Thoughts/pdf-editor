import { afterEach, expect, test, vi } from 'vitest'
import { runWorkerJob, WorkerJobs, type Answer, type WorkerFailures, type WorkerLike } from '../../src/core/workerJob'

afterEach(() => vi.useRealTimers())

interface Ask { id: number; text: string }
type Reply = { id: number; kind: 'progress' } | { id: number; kind: 'done'; text: string } | { id: number; kind: 'error'; message: string }

class FakeWorker implements WorkerLike<Ask, Reply> {
  onmessage: WorkerLike<Ask, Reply>['onmessage'] = null
  onerror: WorkerLike<Ask, Reply>['onerror'] = null
  onmessageerror: WorkerLike<Ask, Reply>['onmessageerror'] = null
  posted: { message: Ask; transfer?: Transferable[] }[] = []
  terminated = 0
  postMessage(message: Ask, transfer?: Transferable[]) { this.posted.push({ message, transfer }) }
  terminate() { this.terminated += 1 }
  answer(reply: Reply) { this.onmessage?.({ data: reply } as MessageEvent<Reply>) }
  done(id: number) { this.answer({ id, kind: 'done', text: `answer ${id}` }) }
}

const failures: WorkerFailures = {
  aborted: () => new DOMException('stopped', 'AbortError'),
  timedOut: () => new Error('too slow'),
  crashed: () => new Error('crashed'),
  unreadable: () => new Error('unreadable'),
  unsent: problem => problem,
}
const reader = (id: number) => (reply: Reply): Answer<string> => {
  if (reply.id !== id || reply.kind === 'progress') return null
  return reply.kind === 'done' ? { value: reply.text } : { error: new Error(reply.message) }
}
const job = (id: number, more: { signal?: AbortSignal; timeoutMs?: number; transfer?: Transferable[] } = {}) => ({ request: { id, text: `ask ${id}` }, read: reader(id), ...more })

test('an answer settles its job; a single job ends its worker afterwards', async () => {
  const worker = new FakeWorker()
  const run = runWorkerJob(() => worker, job(1), failures)
  worker.done(1)
  await expect(run).resolves.toBe('answer 1')
  expect(worker.terminated).toBe(1)
  expect(worker.onmessage).toBe(null)
})

test('an error answer rejects with what the worker said', async () => {
  const worker = new FakeWorker()
  const run = runWorkerJob(() => worker, job(1), failures)
  worker.answer({ id: 1, kind: 'error', message: 'bad page' })
  await expect(run).rejects.toThrow('bad page')
  expect(worker.terminated).toBe(1)
})

test('a job aborted before its start spawns no worker', async () => {
  const controller = new AbortController(), spawn = vi.fn(() => new FakeWorker())
  controller.abort()
  await expect(runWorkerJob(spawn, job(1, { signal: controller.signal }), failures)).rejects.toMatchObject({ name: 'AbortError' })
  expect(spawn).not.toHaveBeenCalled()
})

test('aborting a running job ends its worker at once; a late answer changes nothing', async () => {
  const worker = new FakeWorker(), controller = new AbortController(), idle = vi.fn()
  const run = runWorkerJob(() => worker, job(1, { signal: controller.signal }), failures, idle)
  controller.abort()
  expect(worker.terminated).toBe(1)
  await expect(run).rejects.toMatchObject({ name: 'AbortError' })
  worker.done(1)
  expect(idle).not.toHaveBeenCalled()
  expect(worker.onmessage).toBe(null)
})

test('a worker that cannot be made fails the job instead of throwing', async () => {
  const problem = new Error('no script')
  const run = runWorkerJob(() => { throw problem }, job(1), failures)
  await expect(run).rejects.toBe(problem)
})

test('a missed deadline ends the job and the worker and leaves no timer or listener', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker(), controller = new AbortController()
  const signal = controller.signal, remove = vi.spyOn(signal, 'removeEventListener')
  const run = runWorkerJob(() => worker, job(1, { timeoutMs: 1000, signal }), failures)
  const said = expect(run).rejects.toThrow('too slow')
  await vi.advanceTimersByTimeAsync(1000)
  await said
  expect(worker.terminated).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
  expect(remove).toHaveBeenCalledWith('abort', expect.any(Function))
  worker.done(1)
  controller.abort()
  expect(worker.terminated).toBe(1)
})

test('an answer in time clears the deadline', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker()
  const run = runWorkerJob(() => worker, job(1, { timeoutMs: 1000 }), failures)
  worker.done(1)
  await expect(run).resolves.toBe('answer 1')
  expect(vi.getTimerCount()).toBe(0)
})

test('a crashed worker or an unreadable answer ends the job with its own error', async () => {
  const crashing = new FakeWorker(), crashed = vi.fn(() => new Error('crashed'))
  const first = runWorkerJob(() => crashing, job(1), { ...failures, crashed })
  const event = {} as ErrorEvent
  crashing.onerror?.(event)
  await expect(first).rejects.toThrow('crashed')
  expect(crashed).toHaveBeenCalledWith(event)
  expect(crashing.terminated).toBe(1)
  const garbled = new FakeWorker()
  const second = runWorkerJob(() => garbled, job(1), failures)
  garbled.onmessageerror?.({} as MessageEvent)
  await expect(second).rejects.toThrow('unreadable')
  expect(garbled.terminated).toBe(1)
})

test('a request that cannot be sent ends the job, its timer, listener and worker', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker(), controller = new AbortController()
  worker.postMessage = () => { throw new DOMException('could not be cloned', 'DataCloneError') }
  const run = runWorkerJob(() => worker, job(1, { signal: controller.signal, timeoutMs: 1000 }), failures)
  await expect(run).rejects.toMatchObject({ name: 'DataCloneError' })
  expect(worker.terminated).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
  controller.abort()
  expect(worker.terminated).toBe(1)
})

test('transferables go with the request only when given', () => {
  const worker = new FakeWorker(), buffer = new ArrayBuffer(4)
  void runWorkerJob(() => worker, job(1, { transfer: [buffer] }), failures)
  void runWorkerJob(() => worker, job(2), failures)
  expect(worker.posted.map(post => post.transfer)).toEqual([[buffer], undefined])
})

test('progress and answers of other jobs leave a job running', async () => {
  const worker = new FakeWorker()
  const run = runWorkerJob(() => worker, job(1), failures)
  worker.answer({ id: 1, kind: 'progress' })
  worker.done(2)
  expect(worker.terminated).toBe(0)
  worker.done(1)
  await expect(run).resolves.toBe('answer 1')
})

test('a worker that answered can be handed on instead of ended', async () => {
  const worker = new FakeWorker(), idle = vi.fn()
  const run = runWorkerJob(() => worker, job(1), failures, idle)
  worker.done(1)
  await run
  expect(idle).toHaveBeenCalledWith(worker)
  expect(worker.terminated).toBe(0)
  expect(worker.onmessage).toBe(null)
})

test('two jobs at once on one worker get their own answers, in any order', async () => {
  const worker = new FakeWorker(), jobs = new WorkerJobs(() => worker, failures)
  const first = jobs.run(job(1)), second = jobs.run(job(2))
  worker.done(2)
  worker.done(1)
  await expect(Promise.all([first, second])).resolves.toEqual(['answer 1', 'answer 2'])
  expect(worker.terminated).toBe(0)
})

test('aborting one of two jobs keeps the worker for the other; its late answer is dropped', async () => {
  const worker = new FakeWorker(), jobs = new WorkerJobs(() => worker, failures), controller = new AbortController()
  const first = jobs.run(job(1, { signal: controller.signal })), second = jobs.run(job(2))
  controller.abort()
  await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.terminated).toBe(0)
  worker.done(1)
  worker.done(2)
  await expect(second).resolves.toBe('answer 2')
})

test('a crash or a missed deadline fails every job still waiting; the next job starts a new worker', async () => {
  vi.useFakeTimers()
  const made: FakeWorker[] = []
  const jobs = new WorkerJobs(() => { const worker = new FakeWorker(); made.push(worker); return worker }, failures)
  const runs = [jobs.run(job(1, { timeoutMs: 1000 })), jobs.run(job(2, { timeoutMs: 5000 }))]
  const said = expect(Promise.allSettled(runs)).resolves.toEqual([
    { status: 'rejected', reason: new Error('too slow') }, { status: 'rejected', reason: new Error('too slow') },
  ])
  await vi.advanceTimersByTimeAsync(1000)
  await said
  expect(vi.getTimerCount()).toBe(0)
  expect(made[0].terminated).toBe(1)
  const next = jobs.run(job(3))
  made[1].done(3)
  await expect(next).resolves.toBe('answer 3')
  expect(made).toHaveLength(2)
})

test('closing fails what waits with the given reason and ends the worker', async () => {
  const worker = new FakeWorker(), jobs = new WorkerJobs(() => worker, failures)
  const run = jobs.run(job(1))
  jobs.close(new DOMException('closed', 'AbortError'))
  await expect(run).rejects.toMatchObject({ message: 'closed' })
  expect(worker.terminated).toBe(1)
  jobs.close(new Error('again'))
  expect(worker.terminated).toBe(1)
})

test('a request made by the job is made once the deadline runs, so a slow copy counts towards it', async () => {
  vi.useFakeTimers()
  const worker = new FakeWorker(), buffer = new ArrayBuffer(8)
  const run = runWorkerJob(() => worker, {
    request: () => { vi.advanceTimersByTime(60); return { request: { id: 1, text: 'made' }, transfer: [buffer] } },
    read: reader(1), timeoutMs: 50,
  }, failures)
  await expect(run).rejects.toThrow('too slow')
  expect(worker.terminated).toBe(1)
})

test('a request that cannot be made fails its job and hands the untouched worker back', async () => {
  const worker = new FakeWorker(), idle = vi.fn()
  const run = runWorkerJob(() => worker, { request: () => { throw new Error('no copy') }, read: reader(1) }, failures, idle)
  await expect(run).rejects.toThrow('no copy')
  expect(worker.posted).toEqual([])
  expect(idle).toHaveBeenCalledWith(worker)
})
