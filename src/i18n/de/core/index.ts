// Texts the framework-free core names by key (ADR-004): it returns a `Msg`, the interface says it in the chosen language.
import { locks } from './locks'
import { sourceTextCore } from './sourceText'
import { exportingCore } from './exporting'
import { pagesCore } from './pages'
import { objectsCore } from './objects'
import { appCore } from './app'
import { fieldsCore } from './fields'
import { redactionCore } from './redaction'

/** Each part on its own, so a test can see that none hides another's key. */
export const coreParts = [locks, sourceTextCore, exportingCore, pagesCore, objectsCore, appCore, fieldsCore, redactionCore] as const

export const core = {
  ...locks,
  ...sourceTextCore,
  ...exportingCore,
  ...pagesCore,
  ...objectsCore,
  ...appCore,
  ...fieldsCore,
  ...redactionCore,
}
