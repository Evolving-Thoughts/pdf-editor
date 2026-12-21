import { useEffect, useRef, useState } from 'react'
import { effectiveField, METADATA_FIELDS, metadataBase, type DocumentMetadata, type MetadataEdit, type MetadataField } from '../core/pdf/metadata'
import { t } from '../i18n'
import { useModalDialog } from './useModalDialog'

function shownValues(metadata: DocumentMetadata, edit: MetadataEdit | undefined) {
  return Object.fromEntries(METADATA_FIELDS.map(field => {
    const decided = edit?.fields[field]
    return [field, decided === undefined ? effectiveField(metadata.fields[field]) : decided ?? '']
  })) as Record<MetadataField, string>
}

const dateText = (value: string | undefined) => {
  // PDF dates read D:YYYYMMDDHHmmSS, XMP dates are ISO. Show only what is certain.
  const match = /^(?:D:)?(\d{4})-?(\d{2})-?(\d{2})/.exec(value ?? '')
  return match ? t.pages.info.date(match[1], match[2], match[3]) : value
}

/** Shows the chosen state; it takes effect in the export and stays undoable until then. */
export function DocumentInfoDialog({ original, redacted = false, edit, onApply, onClose }: {
  original: ArrayBuffer
  /** Pages are redacted: the export carries nothing of the original's info, so the dialog starts from nothing. */
  redacted?: boolean
  edit: MetadataEdit | undefined
  onApply: (edit: MetadataEdit | undefined) => void
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [metadata, setMetadata] = useState<DocumentMetadata | null>(null)
  const [values, setValues] = useState<Record<MetadataField, string> | null>(null)
  const [failed, setFailed] = useState(false)
  const [confirmRemoval, setConfirmRemoval] = useState(false)

  useModalDialog(dialog)
  useEffect(() => {
    let current = true
    void metadataBase(new Uint8Array(original), redacted).then(result => {
      if (!current) return
      setMetadata(result)
      setValues(shownValues(result, edit))
    }).catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [original, redacted, edit])

  const apply = () => {
    if (!metadata || !values) return
    const fields: MetadataEdit['fields'] = {}
    for (const field of METADATA_FIELDS) {
      const text = values[field].trim()
      if (text !== effectiveField(metadata.fields[field]) || (metadata.fields[field].info ?? text) !== (metadata.fields[field].xmp ?? text)) fields[field] = text || null
    }
    const removeTechnical = edit?.removeTechnical
    onApply(Object.keys(fields).length || removeTechnical ? { fields, ...(removeTechnical ? { removeTechnical } : {}) } : undefined)
    onClose()
  }
  const removeAll = () => {
    onApply({ fields: Object.fromEntries(METADATA_FIELDS.map(field => [field, null])), removeTechnical: true })
    onClose()
  }

  return (
    <dialog ref={dialog} className="password-dialog document-info-dialog" aria-labelledby="document-info-title" onCancel={event => { event.preventDefault(); onClose() }}>
      <form onSubmit={event => { event.preventDefault(); apply() }}>
        <h2 id="document-info-title">{t.pages.info.title}</h2>
        {failed && <p role="alert" className="export-error">{t.pages.info.failed}</p>}
        {!failed && !values && <p role="status">{t.pages.info.reading}</p>}
        {values && metadata && <>
          {METADATA_FIELDS.map(field => {
            const { info, xmp } = metadata.fields[field]
            return (
              <label key={field}>
                {t.pages.info.fields[field]}
                <input type="text" value={values[field]} placeholder={t.pages.info.empty} autoComplete="off" onChange={event => setValues({ ...values, [field]: event.target.value })} />
                {info && xmp && info !== xmp && <small className="document-info-note">{t.pages.info.twoVersions(info, xmp)}</small>}
              </label>
            )
          })}
          {redacted && <p className="export-detail">{t.pages.info.redactedNote}</p>}
          {metadata.xmpUnreadable && <p className="password-warning">{t.pages.info.xmpUnreadable}</p>}
          <dl className="document-info-technical" aria-label={t.pages.info.technical}>
            <div><dt>{t.pages.info.creator}</dt><dd>{metadata.technical.creator ?? t.pages.info.notGiven}</dd></div>
            <div><dt>{t.pages.info.producer}</dt><dd>{metadata.technical.producer ?? t.pages.info.notGiven}</dd></div>
            <div><dt>{t.pages.info.created}</dt><dd>{dateText(metadata.technical.created) ?? t.pages.info.notGiven}</dd></div>
            <div><dt>{t.pages.info.modified}</dt><dd>{dateText(metadata.technical.modified) ?? t.pages.info.notGiven}</dd></div>
          </dl>
          {edit?.removeTechnical && <p className="export-detail">{t.pages.info.removedOnExport}</p>}
          <p className="password-warning">{t.pages.info.removalNote}</p>
          {confirmRemoval && <div className="document-info-confirm" role="group" aria-label={t.pages.info.confirmRemoval}>
            <p>{t.pages.info.removeQuestion}</p>
            <button type="button" className="export-primary" onClick={removeAll}>{t.pages.info.removeNow}</button>
          </div>}
        </>}
        <div className="password-actions">
          <button type="button" onClick={onClose}>{t.common.cancel}</button>
          {values && !confirmRemoval && <button type="button" onClick={() => setConfirmRemoval(true)}>{t.pages.info.removeAll}</button>}
          <button type="submit" className="export-primary" disabled={!values}>{t.pages.info.apply}</button>
        </div>
      </form>
    </dialog>
  )
}
