// Where the focus goes after an action (T32.5, V5), framework-free (ADR-004): named goals, and one pure rule from what happened
// to the goal. The DOM side (ui/focusGoal.ts) finds the element for a goal, waits until it is shown and never scrolls.
import type { Overlay } from './model'
import type { AfterAction } from './objectActions'
import { selectIds, showsGroup } from './selection'

export type FocusGoal =
  /** A page object (its focus element); with `pageIndex` only the one on that page, not the old one a carry left behind. */
  | { kind: 'object'; id: string; pageIndex?: number }
  /** What follows this object in the Tab order, its own bar left out: found before the object goes (E3). */
  | { kind: 'tabAfter'; id: string }
  /** The frame of the group chosen on that page. */
  | { kind: 'groupFrame'; pageIndex: number }
  /** A command in the bar, such as „Unterschreiben“. */
  | { kind: 'command'; command: string }
  /** The tool that is pressed in the bar. */
  | { kind: 'activeTool' }
  /** „Schwärzung anwenden …“, the main button of the redaction bar. */
  | { kind: 'redactionPrimary' }
  | { kind: 'export' }
  /** The page itself (its text layer), where reading goes on. */
  | { kind: 'page'; pageIndex: number }
  /** The button of the banner above the lifted foil. */
  | { kind: 'liftBanner' }
  /** „Folie abheben“ in the open panel. */
  | { kind: 'foilLift' }
  /** The panel: its title, or what opens it (skip link). */
  | { kind: 'foilPanel' }
  /** „Einklappen“ of the phone's foil sheet, which takes the focus while open. */
  | { kind: 'foilSheet' }
  /** „Mehr“ or „Hilfe“ in the bar: where the help is opened from. */
  | { kind: 'helpOpener' }
  | { kind: 'saveStatus' }
  /** The status line in the head of „Text ändern“: it says what was just done (and is not in the Tab order). */
  | { kind: 'sourceStatus' }

export type ActionVia = 'pointer' | 'key' | 'list'

/** What happened, as far as the focus cares. */
export type FocusOutcome =
  /** An action on page objects (T32.2/T32.3) with what is chosen afterwards; `via`: how it was asked for, where that matters
   *  (a key, a pointer, or the foil panel's list, which keeps the focus). */
  | { kind: 'action'; after: AfterAction; via?: ActionVia }
  /** Made from a selection (areas, markers): the first of them. */
  | { kind: 'made'; ids: readonly string[] }
  /** A jump from the foil list: a drawing as a group, a comment opens its note (no focus). On a phone the sheet closes first. */
  | { kind: 'jumped'; what: 'ink' | 'comment' | 'other'; id: string | null; pageIndex: number }
  /** The redaction was applied: replacement text, if any, is chosen. */
  | { kind: 'applied'; ids: readonly string[] }
  /** The redaction can be applied again after a repair. */
  | { kind: 'repaired' }
  /** The export dialog closed without exporting. */
  | { kind: 'exportClosed' }
  /** The signing menu closed, or the saved signature was armed from it. */
  | { kind: 'signing' }
  /** A tool switch by key was undone. */
  | { kind: 'switchUndone' }
  /** The foil was lifted, or laid back from the banner. */
  | { kind: 'lifted' }
  | { kind: 'landed' }
  /** „Nachrücken übernehmen“ or „Enger setzen übernehmen“ in „Text ändern“: the preview bar and the paragraph close. */
  | { kind: 'wayTaken' }

/** The one rule (V5): which goal follows an outcome; null leaves the focus where it is. */
export function focusGoalOf(outcome: FocusOutcome, overlays: readonly Overlay[]): FocusGoal | null {
  switch (outcome.kind) {
    case 'action': {
      const { after, via } = outcome
      if (after.kind === 'none') {
        if (via === 'list') return null
        // E3: a comment deleted from the keyboard hands the focus on, as Tab from its pin would; anything else goes to its page.
        if (after.comment && via === 'key' && after.removed?.length === 1) return { kind: 'tabAfter', id: after.removed[0] }
        return after.pageIndex === undefined ? null : { kind: 'page', pageIndex: after.pageIndex }
      }
      if (after.kind !== 'chosen' || !after.ids.length) return null
      // Something just set: a textbox and a note take their own field, everything else the focus for the arrow keys.
      if (after.placed) return after.placed === 'text' || after.placed === 'comment' ? null : { kind: 'object', id: after.ids[0], pageIndex: after.pageIndex }
      return showsGroup(selectIds(after.ids), overlays) ? { kind: 'groupFrame', pageIndex: after.pageIndex } : { kind: 'object', id: after.ids[0], pageIndex: after.pageIndex }
    }
    case 'made': return outcome.ids[0] ? { kind: 'object', id: outcome.ids[0] } : null
    case 'jumped':
      if (outcome.what === 'comment') return null
      if (outcome.what === 'ink') return { kind: 'groupFrame', pageIndex: outcome.pageIndex }
      return outcome.id ? { kind: 'object', id: outcome.id } : null
    case 'applied': return outcome.ids[0] ? { kind: 'object', id: outcome.ids[0] } : { kind: 'export' }
    case 'repaired': return { kind: 'redactionPrimary' }
    case 'exportClosed': return { kind: 'export' }
    case 'signing': return { kind: 'command', command: 'sign' }
    case 'switchUndone': return { kind: 'activeTool' }
    case 'lifted': return { kind: 'liftBanner' }
    case 'landed': return { kind: 'foilLift' }
    // Not the page (as after Esc): the status line says what happened, the paragraph is being checked.
    case 'wayTaken': return { kind: 'sourceStatus' }
  }
}
