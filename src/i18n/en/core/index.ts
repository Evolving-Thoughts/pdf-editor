import type { core as De } from '../../de/core'
import { locks } from './locks'
import { sourceTextCore } from './sourceText'
import { exportingCore } from './exporting'
import { pagesCore } from './pages'
import { objectsCore } from './objects'
import { appCore } from './app'
import { fieldsCore } from './fields'

export const core: typeof De = {
  ...locks,
  ...sourceTextCore,
  ...exportingCore,
  ...pagesCore,
  ...objectsCore,
  ...appCore,
  ...fieldsCore,
}
