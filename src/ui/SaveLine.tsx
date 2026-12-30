// The save line and its „Details“: in the footer, on phones under the file name in the head (T26.10).
import { t } from '../i18n'
import { HelpLink } from './HelpLink'
import { Icon } from './Icon'
import { onDevice, onDeviceWords, type SaveStatusLine } from './saveStatus'

function SaveText({ text }: { text: string }) {
  const where = onDevice()
  return text.endsWith(where) ? <>{text.slice(0, -where.length)}<span className="save-where">{where}</span></> : text
}

/** Phones (T27.4): short and whole, „Gespeichert · nur auf diesem Gerät“, the time behind ⓘ; below 384 px the word gives way
 *  to the icon (app.css). Unsaved, the word is what counts: it stands alone. A screen reader hears the full line, as on wider screens. */
function PhoneSaveText({ line }: { line: SaveStatusLine }) {
  if (!line.text) return null
  if (line.unsaved) return <>
    <span className="save-spoken">{line.text}</span>
    <span className="save-brief" aria-hidden="true"><span className="save-brief-unsaved">{line.brief}</span></span>
  </>
  return <>
    <span className="save-spoken">{line.text}</span>
    <span className="save-brief" aria-hidden="true">
      {line.brief && <span className="save-brief-word">{line.brief}{' · '}</span>}<span className="save-brief-where">{onDeviceWords()}</span>
    </span>
  </>
}

interface Props {
  line: SaveStatusLine
  phone: boolean
  /** What stands beside the words without an open vault: „Jetzt speichern“ once something would be lost (saving asks for the vault
   *  then, not before), or a way to unlock the one there is. */
  offer: 'save' | 'unlock' | null
  /** A vault exists or is open: „Details“ speaks of what is kept in it. */
  kept: boolean
  onSave: () => void
  onRetry: () => void
  /** A full storage: opens „Zuletzt bearbeitet“, where older entries can be deleted. */
  onRecent: () => void
  onVault: () => void
  /** A new version of the app waits: a way to take it now. */
  update: { ready: boolean; apply: () => void }
}

export function SaveLine({ line: saveLine, phone: phoneLayout, offer, kept, onSave, onRetry, onRecent, onVault, update }: Props) {
  const lineText = saveLine.text && (phoneLayout ? <PhoneSaveText line={saveLine} /> : <SaveText text={saveLine.text} />)
  return <>
    <p id="draft-save-status" className="draft-save-status" tabIndex={-1} data-problem={saveLine.problem ? '' : undefined}
      onClick={event => {
        // Phones: the save line is part of the file block and lets a tap through to the file button; only the icon that stands
        // for the word below 384 px takes presses (its tooltip), so a tap on it is handed on.
        if (!phoneLayout || saveLine.problem || !(event.target instanceof Element && event.target.closest('.status-icon'))) return
        event.currentTarget.closest('.bar-start')?.querySelector<HTMLButtonElement>('.bar-file')?.click()
      }}>
      {/* Phones below 384 px show this icon in place of the word (app.css), so there it carries the word (T28.6). */}
      <Icon name={saveLine.problem ? 'warning' : phoneLayout && saveLine.at ? 'check' : saveLine.icon} size={16} className="status-icon"
        word={phoneLayout && !saveLine.problem && !saveLine.unsaved ? saveLine.brief ?? undefined : undefined} />
      {/* Every edit saves again: plain automatic saves are not announced, a failure is said once. */}
      <span role="status">{saveLine.text && (saveLine.quiet ? <span aria-live="off">{lineText}</span> : lineText)}</span>
      <span role="alert">{saveLine.problem}</span>
      {saveLine.problem && (saveLine.full
        ? <button type="button" className="save-retry" aria-haspopup="menu" onClick={onRecent}>{t.pages.save.showRecent}</button>
        : <button type="button" className="save-retry" onClick={onRetry}>{t.app.main.retry}</button>)}
      {offer && <button type="button" className="save-retry vault-open" onClick={offer === 'save' ? onSave : onVault}>
        {/* Phones: beside the words there is room for one, the full name is read out. */}
        {phoneLayout
          ? <><span className="save-spoken">{offer === 'save' ? t.fileMenu.save : t.vault.unlockTitle}</span><span className="vault-open-short" aria-hidden="true">{offer === 'save' ? t.vault.saveShort : t.vault.short}</span></>
          : offer === 'save' ? t.fileMenu.save : t.vault.unlock}</button>}
      {update.ready && <span className="app-update">{t.appUpdate.ready}
        <button type="button" className="save-retry" data-tip={t.appUpdate.reloadTip} onClick={update.apply}>{t.appUpdate.reload}</button></span>}
    </p>
    <details className="save-details">
      <summary data-tip={t.app.main.saveDetailsTip}><span className="save-details-label">{t.app.main.saveDetails}</span><Icon name="chevron-up" size={16} /><Icon name="info" size={18} className="save-details-info" /></summary>
      <p>{phoneLayout && saveLine.at && <span className="save-details-time">{t.app.main.lastSaved(saveLine.at)}</span>}{kept ? t.app.main.draftsEncrypted : t.vault.nothingKept}
        {/* Phones: the note stands under the head, the link with it (in the head row it lay over the file name). */}
        {phoneLayout && <span className="save-details-more"><HelpLink topic="datenschutz" /></span>}</p>
      {!phoneLayout && <HelpLink topic="datenschutz" />}
    </details>
  </>
}
