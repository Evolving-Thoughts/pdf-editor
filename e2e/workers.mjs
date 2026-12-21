// How many smokes run at once (playwright.config.ts).
import { availableParallelism } from 'node:os'

/** QA_WORKERS wins; otherwise three (fewer on fewer cores), and on a big machine one per four cores, at most six. A smoke keeps
 *  about four cores busy (browser, renderer, PDF and OCR workers, its share of the servers); past six on 24 cores the run got
 *  barely faster and load-dependent timing started to show. */
export function workerCount(env = process.env, cores = availableParallelism()) {
  const asked = Number.parseInt(env.QA_WORKERS ?? '', 10)
  return asked > 0 ? asked : Math.max(1, Math.min(cores, Math.max(3, Math.min(6, Math.floor(cores / 4)))))
}
