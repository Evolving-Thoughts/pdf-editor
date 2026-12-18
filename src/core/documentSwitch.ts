// Dokument wechseln (T34.1, framework-free, ADR-004): before another document is opened or the shown one is closed,
// everyone holding unsaved work is asked; once the next document has taken over, everything per document starts over.

/** Why the shown document is left: another one opens, or the shown one is deleted from „Zuletzt bearbeitet“. */
export type LeaveReason = 'switch' | 'delete'

/** Holds work that would be lost with the document. Resolves false to keep the document as it is. */
export interface LeaveGuard {
  mayLeave(why: LeaveReason): Promise<boolean>
}

/** A holder could not answer whether the document may be left (not a „no“): the shown document stays as it was. */
export class LeaveFailedError extends Error {
  readonly problem: unknown
  constructor(problem: unknown) {
    super('The shown document could not be left', { cause: problem })
    this.problem = problem
  }
}

/** What a holder of unsaved work or of state per document needs from the document session. */
export interface DocumentSwitch {
  /** Asked before the document is left, in the order the guards came. Returns how to stop asking. */
  guard(guard: LeaveGuard): () => void
  /** Called once another document has taken over, or the shown one was closed. Returns how to stop listening. */
  onDocument(listener: () => void): () => void
  /** Called when leaving was asked about but the shown document stays after all: a holder said no, the opening failed or was
   *  cancelled, a deletion failed, the reload did not come. Work a holder agreed to let go counts again (Codex 4). */
  onStay?(listener: () => void): () => void
}
