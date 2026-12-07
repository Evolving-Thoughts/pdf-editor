import { createContext } from 'react'
import type { HelpTopic } from '../core/help'

/** Opens the help, at a section or at its start (T26.17). Provided by App; „Mehr dazu“ links call it. */
export const OpenHelpContext = createContext<(topic: HelpTopic | null) => void>(() => {})
