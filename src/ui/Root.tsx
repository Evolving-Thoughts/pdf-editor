import { useState } from 'react'
import App from './App'
import { AppCore, useAppCore } from './appCore'
import { CrashGuard } from './CrashGuard'

/** The work above, its display below: the display may fall and be drawn again, the work stays (ADR-004). */
export default function Root() {
  const [core] = useState(() => new AppCore())
  useAppCore(core)
  return <CrashGuard core={core}><App core={core} /></CrashGuard>
}
