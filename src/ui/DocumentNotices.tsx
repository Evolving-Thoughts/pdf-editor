// The lines under the head about the document shown: a redaction being applied, a problem, pages that could not be built,
// a remembered signature that could not be kept, a signed or a large file, and a file still opening.
import { DRAFT_SIZE_WARN_BYTES } from '../core/persistence/drafts'
import type { SignatureMemory } from '../core/signatureMemory'
import type { Workspace } from '../core/workspace'
import { say, t } from '../i18n'
import { focusOn } from './focusGoal'
import { Icon } from './Icon'
import type { HeldSelection } from './objectFocus'
import { OpeningStatus } from './OpeningStatus'

interface Props {
  workspace: Workspace<HeldSelection>
  error: string | null
  signatureMemory: SignatureMemory
  signed: boolean
}

export function DocumentNotices({ workspace: { session }, error, signatureMemory, signed }: Props) {
  const { pdf, pageView: pageState, original: originalBytes } = session
  const sizeWarning = (originalBytes?.byteLength ?? 0) > DRAFT_SIZE_WARN_BYTES
  return <>
    {session.running('redacting')&&<p role="status" className="redaction-notice">{t.app.main.redactionApplying}</p>}
    {pdf && error && (
      <p role="alert" className="error">
        {error}
      </p>
    )}
    {pdf && pageState.kind === 'failed' && (
      <p role="alert" className="error pages-failed">
        {t.app.main.pagesNotUpdated} {t.app.main.pagesFailedHelp}
        <button type="button" onClick={() => session.retryPages()}>{t.app.main.retryPages}</button>
      </p>
    )}
    {pdf && signatureMemory.state.kind === 'failed' && signatureMemory.state.action !== 'load' && (
      <p role="alert" className="error signature-memory-problem">
        {say(signatureMemory.state.message)}
        <button type="button" onClick={() => signatureMemory.acknowledge()}>{t.app.main.understood}</button>
      </p>
    )}
    {signed && <p role="status" className="hint">{t.app.main.signedDocument}</p>}
    {sizeWarning && !error && (
      <p role="status" className="hint">
        <Icon name="warning" size={18} className="status-icon" />{t.app.main.largeFile}
      </p>
    )}
    {pdf && session.running('opening') && <OpeningStatus className="hint" onCancel={() => { session.cancelOpening(); focusOn({ kind: 'page', pageIndex: 0 }) }} />}
  </>
}
