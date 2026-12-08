// Runs QA steps side by side. Each step keeps its own process, browser, log and artifact folder.
import { availableParallelism } from 'node:os'

/** QA_WORKERS wins; otherwise one smoke per core, at most three: each brings a browser, and the shared dev server needs a core too. */
export function workerCount(env = process.env, cores = availableParallelism()) {
  const asked = Number.parseInt(env.QA_WORKERS ?? '', 10)
  return asked > 0 ? asked : Math.max(1, Math.min(3, cores))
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
