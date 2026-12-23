// The browser's own question when the tab is closed or reloaded while something would be lost.

/** Whether the page is being left as the person agreed to (Codex r5 6): a reload after „Neu laden“, for the stand agreed to. */
let unloadAgreed: () => boolean = () => false
/** Called right before such a reload: the browser does not ask once more, so a cancelled question cannot leave the update
 *  hanging. Only while `agreed` holds: an edit since asks again. */
export function agreeToUnload(agreed: () => boolean) { unloadAgreed = agreed }

/** The browser asks itself whether the tab may close; its words cannot be chosen. */
export function askBeforeUnload(event: BeforeUnloadEvent) {
  if (unloadAgreed()) return
  event.preventDefault()
  event.returnValue = true
}

/** What would be lost: changes of the shown document, or pages in the open scan dialog. */
type Holder = 'document' | 'scan'

/** One listener while any holder has something to lose: a page without it can stay in the back/forward cache. */
export class UnloadQuestion {
  private readonly holders = new Set<Holder>()
  private readonly target: () => Pick<Window, 'addEventListener' | 'removeEventListener'>
  constructor(target?: Pick<Window, 'addEventListener' | 'removeEventListener'>) { this.target = () => target ?? window }

  holds(holder: Holder): boolean { return this.holders.has(holder) }

  set(holder: Holder, unsaved: boolean) {
    const asked = this.holders.size > 0
    if (unsaved) this.holders.add(holder)
    else this.holders.delete(holder)
    if (asked === this.holders.size > 0) return
    if (asked) this.target().removeEventListener('beforeunload', askBeforeUnload)
    else this.target().addEventListener('beforeunload', askBeforeUnload)
  }
}
export const unloadQuestion = new UnloadQuestion()
