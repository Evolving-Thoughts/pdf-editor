import type { core as De } from '../../de/core'
import { locks } from './locks'

export const core: typeof De = {
  ...locks,
}
