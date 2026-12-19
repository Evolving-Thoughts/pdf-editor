import { t } from '../i18n'

/** „PDF wird geöffnet …“ with a way out (Claude r3 3): on a first visit over a stalled connection, a part of the app may not arrive. */
export function OpeningStatus({ className, onCancel }: { className: string; onCancel: () => void }) {
  return (
    <p className={`${className} opening-status`}>
      <span role="status">{t.start.opening}</span>
      <button type="button" className="save-retry" onClick={onCancel}>{t.start.cancelOpening}</button>
    </p>
  )
}
