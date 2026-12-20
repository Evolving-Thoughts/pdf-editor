// The help (T26.17): closed, or open at its start or at one section. Where the focus was before goes back there on close.
import { useCallback, useRef, useState } from 'react'
import type { HelpTopic } from '../core/help'
import { focusOn } from './focusGoal'
import type { HelpRequest } from './HelpPanel'

export function useHelp() {
  const [help, setHelp] = useState<{ kind: 'closed' } | ({ kind: 'open' } & HelpRequest)>({ kind: 'closed' })
  const opener = useRef<HTMLElement | null>(null)
  const openHelp = useCallback((topic: HelpTopic | null) => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body && !active.closest('#help-panel')) opener.current = active
    setHelp(current => ({ kind: 'open', topic, request: (current.kind === 'open' ? current.request : 0) + 1 }))
  }, [])
  const closeHelp = useCallback(() => {
    setHelp({ kind: 'closed' })
    // Gone (a dialog that was cancelled for the help, a menu entry): back to where the help is opened from.
    focusOn(opener.current, { kind: 'helpOpener' })
  }, [])
  return { help, openHelp, closeHelp }
}
