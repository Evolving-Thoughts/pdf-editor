import { useCallback, useEffect, useRef, useState } from 'react'
import { useDismiss, useFocusBack } from './useDismiss'
import { customStamp, loadCustomStamps, saveCustomStamps, STAMP_COLORS, STAMP_TEMPLATES, stampLines, todayValue, type StampDesign } from '../core/stamps'
import { Icon } from './Icon'
import { barItem } from './tools'
import { useHelpWording } from './device'
import { wordHelp } from '../core/help'

export interface ChosenStamp { design: StampDesign; lines: string[] }

const browserStorage = () => {
  try { return window.localStorage } catch { return undefined }
}

function StampChip({ design }: { design: StampDesign }) {
  return <span className="stamp-chip" style={{ color: design.color, borderColor: design.color }}>{design.text}</span>
}

/** Same pattern as the symbol picker: choosing arms the tool, a click on the page places. */
export function StampPicker({ active, open, onOpenChange, onPick, singleKeys = false }: { active: boolean; open: boolean; onOpenChange: (open: boolean) => void; onPick: (stamp: ChosenStamp) => void; singleKeys?: boolean }) {
  const setOpen = onOpenChange, wording = useHelpWording()
  const [date, setDate] = useState(() => todayValue())
  const [custom, setCustom] = useState(() => loadCustomStamps(browserStorage()))
  const [creating, setCreating] = useState(false)
  const [text, setText] = useState('')
  const [color, setColor] = useState(STAMP_COLORS[0])
  const [dated, setDated] = useState(false)
  const [problem, setProblem] = useState('')
  const wrapRef = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const popoverRef = useRef<HTMLSpanElement>(null)
  const close = useCallback(() => onOpenChange(false), [onOpenChange])
  useDismiss(open, wrapRef, close)
  const focusBack = useFocusBack(open, buttonRef)
  useEffect(() => { if (open) popoverRef.current?.querySelector<HTMLElement>('button')?.focus() }, [open])

  const choose = (design: StampDesign) => {
    try {
      onPick({ design, lines: stampLines(design, date) })
      setOpen(false)
      focusBack()
      setProblem('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Dieser Stempel ist nicht verfügbar.')
    }
  }
  const store = (next: StampDesign[]) => {
    setCustom(next)
    if (!saveCustomStamps(browserStorage(), next)) setProblem('Eigene Stempel konnten nicht gespeichert werden und gelten nur bis zum Neuladen.')
  }
  const create = () => {
    try {
      const design = customStamp(text, color, dated)
      store([design, ...custom])
      setCreating(false)
      setText('')
      setProblem('')
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Dieser Stempel ist nicht möglich.')
    }
  }

  return (
    <span className="symbol-picker stamp-picker" ref={wrapRef} onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); focusBack() } }}>
      <button ref={buttonRef} type="button" className="bar-task" aria-label="Zuletzt: Stempel auswählen" aria-expanded={open} aria-pressed={active} aria-keyshortcuts={singleKeys ? barItem('stamp').key : undefined} aria-description={barItem('stamp').place} data-tip={wordHelp('Stempel auswählen und per {Klick|Tipp} platzieren', wording)} data-tip-key={singleKeys ? barItem('stamp').key : undefined} onClick={() => setOpen(!open)}>
        <Icon name="stamp" /><span className="bar-label">Stempel</span>
        <Icon name="chevron-down" size={16} className="bar-chevron" />
      </button>
      {open && (
        <span className="symbol-popover stamp-popover" ref={popoverRef}>
          {[...STAMP_TEMPLATES, ...custom].map(design => (
            <span key={design.id} className="stamp-row">
              <button type="button" aria-label={`Stempel ${design.text}`} onClick={() => choose(design)}><StampChip design={design} /></button>
              {custom.includes(design) && <button type="button" aria-label={`Stempel ${design.text} löschen`} onClick={() => store(custom.filter(item => item !== design))}><Icon name="close" size={16} /></button>}
            </span>
          ))}
          <label className="stamp-date">Datum für Datumsstempel
            <input type="date" value={date} onChange={event => setDate(event.target.value)} />
          </label>
          {creating ? (
            <span className="stamp-form">
              <label>Text<input type="text" value={text} maxLength={40} onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); create() } }} /></label>
              <span className="stamp-colors" role="radiogroup" aria-label="Farbe">
                {STAMP_COLORS.map(value => <button key={value} type="button" role="radio" aria-checked={color === value} aria-label={`Farbe ${value}`} style={{ background: value }} onClick={() => setColor(value)} />)}
              </span>
              <label className="stamp-check"><input type="checkbox" checked={dated} onChange={event => setDated(event.target.checked)} />Mit Datum</label>
              <span className="stamp-actions"><button type="button" onClick={() => setCreating(false)}>Abbrechen</button><button type="button" onClick={create}>Speichern</button></span>
            </span>
          ) : <button type="button" onClick={() => setCreating(true)}>Eigener Stempel …</button>}
          {problem && <span role="alert" className="export-error">{problem}</span>}
          <small>Stempel sind Bilder, keine digitale Signatur, und sagen nichts über die Identität aus.</small>
        </span>
      )}
    </span>
  )
}
