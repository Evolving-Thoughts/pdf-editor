import { t } from '../i18n'
import { Icon } from './Icon'
import { offlineReadiness, useOfflineReadiness } from './useAppUpdate'

/** Codex 12: on the start page, whether the app starts without a network here; a failed setup can be tried again. */
export function OfflineStatus() {
  const state = useOfflineReadiness()
  const words = t.appUpdate.offline
  if (state === 'unknown') return null
  return (
    <p className="offline-status" role="status" data-state={state}>
      {state === 'ready' && <Icon name="check" size={16} />}
      {state === 'failed' && <Icon name="warning" size={16} />}
      {words[state]}
      {state === 'failed' && <button type="button" className="save-retry" onClick={() => offlineReadiness.retry()}>{words.retry}</button>}
    </p>
  )
}
