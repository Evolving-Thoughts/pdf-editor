// Texts the framework-free core names by key (ADR-004): it returns a `Msg`, the interface says it in the chosen language.
import { locks } from './locks'

/** Each part on its own, so a test can see that none hides another's key. */
export const coreParts = [locks] as const

export const core = {
  ...locks,
}
