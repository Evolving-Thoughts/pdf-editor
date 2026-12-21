// Each checkout has its own pair of ports, taken from its folder: two qa:ci runs in different worktrees (or agents working in
// parallel) no longer fight over one dev server and one preview. QA_PORT sets the pair by hand (dev = QA_PORT, build = +1).
import { createHash } from 'node:crypto'

const FIRST = 20000, PAIRS = 10000

/** The dev server's and the build preview's port for the checkout in `dir`. */
export function smokePorts(dir = process.cwd(), env = process.env) {
  const chosen = Number(env.QA_PORT)
  if (Number.isInteger(chosen) && chosen > 0 && chosen < 65535) return { dev: chosen, build: chosen + 1 }
  // Windows paths differ in case and slashes from one shell to the next; the folder is the same.
  const folder = dir.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
  const pair = parseInt(createHash('sha256').update(folder).digest('hex').slice(0, 8), 16) % PAIRS
  return { dev: FIRST + pair * 2, build: FIRST + pair * 2 + 1 }
}
