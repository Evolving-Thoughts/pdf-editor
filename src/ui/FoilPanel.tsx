import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import type { EditorStore } from '../core/editorStore'
import { filterFoil, foilFilters, foilItems, shownFilter, type FoilField, type FoilFilter, type FoilItem, type FoilKind } from '../core/foil'
import { t } from '../i18n'
import { Icon, type IconName } from './Icon'
import { CHOSEN } from './usePageSelection'

const KIND_ICON: Record<FoilKind, IconName> = {
  textbox: 'type', symbol: 'symbol', label: 'file', field: 'type', ink: 'pen', signature: 'sign', comment: 'comment',
  shape: 'rect', marker: 'marker', image: 'image', stamp: 'stamp', redaction: 'redact', retext: 'retext', draft: 'retext',
}

interface Props {
  items: FoilItem[]
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Keys of the items whose elements are selected on the page: one, or all of a group (T27.7). */
  chosenKeys: ReadonlySet<string>
  lifted: boolean
  /** Absent while the original text is being changed: the foil cannot be lifted then. */
  onLift?: () => void
  onJump: (item: FoilItem) => void
  /** Removing is offered where the page offers it too; null when this item cannot be removed here. */
  removeLabel: (item: FoilItem) => string | null
  onRemove: (item: FoilItem) => void
  /** Redacted pages (redactedPageItems): part of the page now, not of the foil; listed so their kind can be seen. */
  redacted?: FoilItem[]
}

/** The panel names textboxes and comments with what is being typed; only the panel follows each key. */
export function TypedFoilPanel({ store, fields, items, ...props }: Props & { store: EditorStore; fields?: readonly FoilField[] }) {
  useSyncExternalStore(store.typed.subscribe, store.typed.getVersion)
  const typed = store.typed.current
  const shown = useMemo(() => (typed.size ? foilItems(store.state, fields, typed) : items), [typed, items, store, fields])
  return <FoilPanel items={shown} {...props} />
}

/** „Auf der Folie“: every edit of the document, the way to it, and the original underneath. */
export function FoilPanel({ items, open: panelOpen, onOpenChange, chosenKeys, lifted, onLift, onJump, removeLabel, onRemove, redacted = [] }: Props) {
  const toggleRef = useRef<HTMLButtonElement>(null)
  const changed = useRef(false)
  // The open and the closed panel have their own toggle; focus follows a toggle the user pressed.
  useEffect(() => {
    if (changed.current && toggleRef.current?.offsetParent) toggleRef.current.focus()
    changed.current = false
  }, [panelOpen])
  const toggle = (next: boolean) => {
    changed.current = true
    onOpenChange(next)
  }

  // Narrowed to one kind of edit (T26.14); a category whose last entry went shows everything again.
  const [chosenFilter, setFilter] = useState<FoilFilter>('all')
  const options = foilFilters(items, redacted), filter = shownFilter(chosenFilter, options)
  const listed = filterFoil(items, filter), listedRedacted = filterFoil(redacted, filter)
  // Open changes of „Text ändern“ are their own group: on the foil, but not in the PDF yet.
  const pending = listed.filter(item => item.kind === 'draft'), done = listed.filter(item => item.kind !== 'draft')
  const list = (shown: readonly FoilItem[], removable = true) => (
    <ol className="foil-list">
      {shown.map(item => {
        const remove = removable ? removeLabel(item) : null
        return (
          <li key={item.key} className="foil-item" data-kind={item.kind}>
            <button type="button" className="foil-jump" data-chosen={chosenKeys.has(item.key) || undefined}
              aria-current={chosenKeys.size === 1 && chosenKeys.has(item.key) ? 'true' : undefined}
              aria-description={chosenKeys.size > 1 && chosenKeys.has(item.key) ? CHOSEN : undefined}
              data-tip="Zur Stelle springen" onClick={() => onJump(item)}>
              <span className="foil-icon"><Icon name={KIND_ICON[item.kind]} size={18} /></span>
              <span className="foil-text"><span className="foil-title" data-whole={item.whole ? '' : undefined}>{item.whole ?? item.title}</span><small>{item.detail}</small></span>
            </button>
            {remove && <button type="button" className="foil-remove" aria-label={remove} data-tip={`${remove} (rückgängig mit Strg+Z)`}
              disabled={lifted} onClick={() => onRemove(item)}><Icon name="trash" size={18} /></button>}
          </li>
        )
      })}
    </ol>
  )

  if (!panelOpen) return (
    <aside className="foil-panel" data-collapsed="" aria-label="Auf der Folie">
      <button ref={toggleRef} type="button" className="foil-expand" aria-expanded="false" aria-controls="foil-panel"
        aria-label={`Auf der Folie: ${t.common.edits(items.length)}`} data-tip="Auf der Folie anzeigen" onClick={() => toggle(true)}>
        <Icon name="layers" /><span className="foil-expand-word">Folie</span><span className="foil-count">{items.length}</span>
      </button>
    </aside>
  )

  return (
    <aside id="foil-panel" className="foil-panel" aria-label="Auf der Folie"
      onKeyDown={event => {
        // On phones the panel is a sheet; Escape closes it unless the foil is lifted (Escape lays it back first).
        if (event.key === 'Escape' && !lifted && window.matchMedia('(max-width: 640px)').matches) {
          event.stopPropagation()
          toggle(false)
        }
      }}>
      <div className="foil-head">
        <h2 id="foil-title" tabIndex={-1}>Auf der Folie <span className="foil-count">{items.length}</span></h2>
        <button ref={toggleRef} type="button" className="foil-collapse" aria-expanded="true" aria-controls="foil-panel"
          aria-label="Auf der Folie einklappen" data-tip="Einklappen" onClick={() => toggle(false)}>
          <Icon name="panel" className="foil-collapse-panel" /><Icon name="close" className="foil-collapse-close" />
        </button>
      </div>
      {/* Lifting an empty foil shows nothing new (T26.7): the card comes with the first entry. */}
      {onLift && (items.length > 0 || redacted.length > 0 || lifted) && <button type="button" className="foil-lift" role="switch" aria-checked={lifted} aria-describedby="foil-lift-note" onClick={onLift}>
        <Icon name="eye" />
        <span>Folie abheben<small id="foil-lift-note">Original ansehen, ohne deine Änderungen</small></span>
        <i className="foil-switch" aria-hidden="true" />
      </button>}
      {options.length > 0 && <div className="foil-filter" role="group" aria-label="Nach Art filtern">
        {[{ category: 'all' as const, label: 'Alle', count: items.length + redacted.length }, ...options].map(option =>
          <button key={option.category} type="button" aria-pressed={filter === option.category} onClick={() => setFilter(option.category)}>
            {option.label}{' '}<span className="foil-filter-count">{option.count}</span>
          </button>)}
      </div>}
      {redacted.length > 0
        ? <div className="foil-groups">
          {listed.length > 0 && <><h3 className="foil-group">Im Export</h3>{list(listed)}</>}
          {listedRedacted.length > 0 && <><h3 className="foil-group" data-group="redacted">Geschwärzt · fest in der Seite</h3>
          {list(listedRedacted, false)}</>}
        </div>
        : items.length === 0
        ? <div className="foil-empty"><EmptyFoilDrawing /><p>Noch nichts auf der Folie. Was du ausfüllst, unterschreibst oder kommentierst, erscheint hier und wird erst beim Export fest in eine neue PDF geschrieben.</p></div>
        : pending.length > 0
          ? <div className="foil-groups">
            <h3 className="foil-group" data-group="open">Offen · nicht im Export</h3>
            {list(pending)}
            {done.length > 0 && <><h3 className="foil-group">Im Export</h3>{list(done)}</>}
          </div>
          : list(listed)}
    </aside>
  )
}

/** The empty foil, small: a page and the dashed foil over it, one field waiting – as on the start page. Paper stays white. */
function EmptyFoilDrawing() {
  return (
    <svg className="foil-empty-drawing" viewBox="0 0 76 64" aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round">
        <rect className="sheet" x="8" y="8" width="44" height="54" rx="1.5" />
        <path className="sheet-text" d="M15 18h26M15 25h30M15 32h22M15 50h18" />
        <rect className="foil-sheet" x="22" y="2" width="50" height="58" rx="3" />
        <rect className="foil-field" x="30" y="38" width="30" height="7" rx="1.5" />
      </g>
    </svg>
  )
}

/** The folded corner of the foil over a page with edits: lifts the whole foil, or lays it back (the same state as the switch). */
export function FoilGrip({ lifted, onLift }: { lifted: boolean; onLift: () => void }) {
  return (
    <div className="foil-grip-anchor">
      <button type="button" className="foil-grip" data-lifted={lifted || undefined} onClick={onLift}>
        <svg className="foil-grip-ear" viewBox="0 0 16 16" aria-hidden="true"><path d="M.5 .5 15.5 15.5H.5Z" /></svg>
        <span className="foil-grip-label">{lifted ? 'Folie wieder auflegen' : 'Folie abheben'}</span>
      </button>
    </div>
  )
}
