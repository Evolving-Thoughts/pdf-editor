// The DOM side of T32.5: finds the element for a named focus goal (core/focusGoal.ts), waits until it is shown and focuses it
// without scrolling (V5). The only place that knows which element stands for which goal.
import type { FocusGoal } from '../core/focusGoal'
import { focusTarget } from './focusPlace'
import { focusWhenShown } from './focusWhenShown'
import { nextInTabOrder } from './focusOrder'

/** A goal, or an element the caller holds (the foil counter, the opener of the help). */
type FocusChoice = FocusGoal | HTMLElement | null | undefined

const shown = (element: HTMLElement | null | undefined) =>
  element && element.isConnected && element.getClientRects().length > 0 && !element.closest('[inert]') ? element : null
const one = (selector: string) => document.querySelector<HTMLElement>(selector)
const firstShown = (...found: (HTMLElement | null | undefined)[]) => found.map(shown).find(Boolean) ?? null
const pageAt = (index: number) => one(`.pages .page[data-page-index="${index}"]`)

/** The element that stands for a goal now, if it is shown. */
export function goalElement(goal: FocusGoal): HTMLElement | null {
  switch (goal.kind) {
    case 'object': {
      const element = focusTarget(goal.id)
      return goal.pageIndex === undefined || element?.closest('.page[data-page-index]') === pageAt(goal.pageIndex) ? shown(element) : null
    }
    case 'tabAfter': {
      // The object's floating bar (its note, its options) lives elsewhere in the DOM but belongs right after it.
      const from = focusTarget(goal.id)
      return from && shown(nextInTabOrder(from, one('.floating-bar')))
    }
    case 'groupFrame': return shown(pageAt(goal.pageIndex)?.querySelector<HTMLElement>('.group-frame:not([hidden])'))
    case 'command': return firstShown(...document.querySelectorAll<HTMLElement>(`:is(.toolbar, .bar-tasks) [data-command="${CSS.escape(goal.command)}"]`))
    case 'activeTool': return shown(one('.toolbar .bar-tasks [aria-pressed="true"]'))
    case 'redactionPrimary': return shown(one('.redaction-primary'))
    case 'export': return shown(one('.export-button'))
    case 'page': { const page = pageAt(goal.pageIndex); return firstShown(page?.querySelector<HTMLElement>('.textLayer[tabindex]'), page) }
    case 'liftBanner': return shown(one('.lift-banner:not(.signature-ready) button'))
    case 'foilLift': return shown(one('.foil-panel .foil-lift'))
    case 'foilPanel': return firstShown(one('#foil-title'), one('.foil-panel .foil-expand'), one('.view-dock .bar-foil'))
    case 'foilSheet': return shown(one('.foil-panel .foil-collapse'))
    case 'helpOpener': return firstShown(one('.toolbar .more-menu > button'), one('.toolbar .bar-help'))
    case 'saveStatus': return shown(one('#draft-save-status'))
    case 'sourceStatus': return shown(one('.source-correction .source-status'))
  }
}

const elementOf = (choice: FocusChoice) => !choice ? null : choice instanceof HTMLElement ? shown(choice) : goalElement(choice)

/**
 * Focuses the first of the choices that is shown, after the render that follows the action; one still coming (a page the PDF
 * worker draws) is waited for. The person's next press or key ends it (focusWhenShown). Never scrolls: the page stays where
 * the person reads (V5).
 */
export function focusOn(...given: FocusChoice[]) {
  if (!given.some(Boolean)) return
  // What follows an object is found now, while the object is still drawn: the render after its removal takes it away.
  const choices = given.map(choice => choice && !(choice instanceof HTMLElement) && choice.kind === 'tabAfter' ? goalElement(choice) : choice)
  focusWhenShown(() => choices.map(elementOf).find(Boolean) ?? null, { preventScroll: true })
}

/** Like focusOn, but only when the focus lies on the page body when it would move (a closed dialog that kept no place); a
 *  press or key of the person meanwhile ends it, as every focus request (T37). */
export function focusIfLost(...given: FocusChoice[]) {
  if (!given.some(Boolean)) return
  focusWhenShown(() => given.map(elementOf).find(Boolean) ?? null, { preventScroll: true }, true)
}

/** Back to the way the foil was lifted: its switch on the page, else the foil's counter, else the panel. */
export const focusLiftAgain = (counter: HTMLElement | null) => focusOn({ kind: 'foilLift' }, counter, { kind: 'foilPanel' })
