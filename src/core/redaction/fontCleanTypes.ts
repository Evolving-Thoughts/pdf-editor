/** Types of the font cleaner (T26.2b); shared by its program readers and writers. */
import { MessageError, type Msg } from '../../i18n'

/** Why a font cannot be cleaned: a broken program, a format the cleaner does not write, or content whose font use cannot be read. */
export type FontCleanReason = 'unreadable' | 'unsupported' | 'usage'
/** Thrown by a program reader or writer; the cleaner turns it into a failure of that font. */
export class FontProgramError extends MessageError {
  readonly reason: FontCleanReason
  /** Set for usage failures: the page whose content could not be read. */
  readonly pageIndex?: number
  constructor(reason: FontCleanReason, message: Msg, pageIndex?: number) {
    super(message)
    this.reason = reason
    this.pageIndex = pageIndex
  }
}
export const broken = (message: Msg): never => { throw new FontProgramError('unreadable', message) }
export const unsupported = (message: Msg): never => { throw new FontProgramError('unsupported', message) }
/** Glyph ids a program keeps (used ones plus everything they draw with) and the ones it emptied. */
export interface CleanedProgram { bytes: Uint8Array; kept: ReadonlySet<number>; emptied: number[] }
