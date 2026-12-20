// Runs QA steps side by side. Each step keeps its own process, browser, log and artifact folder.
import { availableParallelism } from 'node:os'

/** QA_WORKERS wins; otherwise three smokes (fewer on fewer cores), and on a big machine one per four cores, at most six. A smoke
 *  keeps about four cores busy (browser, renderer, PDF and OCR workers, its share of the servers); past six on 24 cores the run
 *  got barely faster and load-dependent timing started to show. */
export function workerCount(env = process.env, cores = availableParallelism()) {
  const asked = Number.parseInt(env.QA_WORKERS ?? '', 10)
  return asked > 0 ? asked : Math.max(1, Math.min(cores, Math.max(3, Math.min(6, Math.floor(cores / 4)))))
}

/** Longest first, so the slowest step does not start last and stretch the whole run. Unknown steps keep their order. */
export function longestFirst(names, seconds) {
  return names
    .map((name, index) => ({ name, index, weight: seconds[name] ?? 0 }))
    .sort((a, b) => b.weight - a.weight || a.index - b.index)
    .map((x) => x.name)
}

/** Starts at most `size` jobs at once and resolves with every result in the order of `jobs`. */
export async function runInPool(jobs, size) {
  const results = new Array(jobs.length)
  let next = 0
  const lane = async () => {
    while (next < jobs.length) {
      const index = next++
      results[index] = await jobs[index]()
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(size, jobs.length)) }, lane))
  return results
}
