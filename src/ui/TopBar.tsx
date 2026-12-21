import { useCallback, useRef, type ReactNode, type RefObject } from 'react'
import { FileMenu, type DraftsMenuData, type FileMenuItem } from './FileMenu'
import { Icon } from './Icon'
import { LockableButton } from './Lockable'
import type { LockReason } from '../core/locks'
import { MoreMenu } from './MoreMenu'
import { StampPicker } from './StampPicker'
import type { ChosenStamp } from '../core/stamps'
import { SymbolPicker } from './SymbolPicker'
import { barItem, isMoreItem, phoneTabName, placeHint, TASKS, visibleHint, visibleName, type BarCommand } from './tools'
import { useHelpWording } from './device'
import type { RecentToolId } from '../core/editorMode'
import { MenuPopover } from './Menu'
import { useDismiss } from './useDismiss'
import { SignaturePreview } from './SignatureDialog'
import type { Signature } from '../core/signature'
import { t } from '../i18n'
import { LanguageSwitch } from './LanguageSwitch'

/** „Unterschreiben“ with a remembered signature opens a small menu; without one, the pad. */
interface SignControls {
  saved: Signature | null
  menuOpen: boolean
  onMenuClose: (restoreFocus: boolean) => void
  onSetSaved: () => void
  onNew: () => void
  onDelete: () => void
}

export interface BarDocument {
  fileName: string
  pageCount: number
  /** Page management replaces the tools; the bar then offers the way back. */
  pagesOpen: boolean
  fileItems: FileMenuItem[]
  active: BarCommand | null
  recent: RecentToolId | null
  /** Why a tool cannot start right now; null when it can. */
  commandLock: (command: BarCommand) => LockReason
  /** Said at „Text ändern“ before the mode is entered, when nothing on the shown page can be changed; empty otherwise. */
  sourceTextNote: string
  onCommand: (command: BarCommand) => void
  onBackToDocument: () => void
  backLock: LockReason
  picker: 'symbol' | 'stamp' | null
  onPicker: (picker: 'symbol' | 'stamp' | null) => void
  symbol: string
  onSymbol: (symbol: string) => void
  onStamp: (stamp: ChosenStamp) => void
  search: { open: boolean; lock: LockReason; onToggle: () => void }
  zoom: { value: number; visible: boolean; onOut: () => void; onIn: () => void; onFit: () => void }
  /** Nothing to undo/redo stays plainly disabled; a lock explains a temporary block. */
  history: { undoDisabled: boolean; redoDisabled: boolean; lock: LockReason; onUndo: () => void; onRedo: () => void
    /** What the next step undoes or redoes, for the tooltip; null: the plain tooltip. */
    undoStep?: string | null; redoStep?: string | null }
  exportLock: LockReason
  /** Another action is the one heavy button on screen (One Foil Rule): Export stays available, without its fill. */
  exportQuiet?: boolean
  onExport: () => void
  /** Phone arrangement (T26.10): the head holds file, save line, history and search; foil, zoom and „Exportieren“ form the row
   * above the tab bar. Row and tabs are placed there in the DOM (after the page, see App), so focus follows what is seen;
   * the tabs show their short names. */
  phone: boolean
  /** Single-letter tool keys are on (per device); off, the bar stops showing them. */
  singleKeys: boolean
  /** Phones reach „Auf der Folie“ through a counter in the row under the bar. */
  foil: { count: number; open: boolean; onToggle: () => void }
  sign: SignControls
  /** „Hilfe“ in „Mehr“ (T26.17). */
  onHelp: () => void
}

/** The shell bar: file on the left, the tasks in the middle, finding, zoom, history and export on the right. */
export function TopBar({ inert, inputs, document: doc, drafts, searchButtonRef, foilButtonRef, saveStatus, help }: {
  inert: boolean
  /** Without a document the bar offers the help itself (T26.17); with one it waits in „Mehr“. */
  help: { open: boolean; onOpen: () => void }
  searchButtonRef: RefObject<HTMLButtonElement | null>
  foilButtonRef: RefObject<HTMLButtonElement | null>
  inputs: ReactNode
  document: BarDocument | null
  drafts: DraftsMenuData
  /** Phones (T26.10): the save line with its „Details“ stands under the file name. */
  saveStatus?: ReactNode
}) {
  return (
    <header className="toolbar" inert={inert}>
      {inputs}
      {/* Without a document the start page offers opening and the drafts. */}
      {doc ? <DocumentBar doc={doc} drafts={drafts} searchButtonRef={searchButtonRef} foilButtonRef={foilButtonRef} saveStatus={saveStatus} /> : (
        <>
          <div className="bar-start">
            <p className="bar-brand"><Icon name="layers" />{t.meta.title}</p>
          </div>
          <div className="bar-end bar-end-start">
            <LanguageSwitch />
            <button type="button" className="bar-btn bar-help" aria-expanded={help.open} aria-controls={help.open ? 'help-panel' : undefined} aria-keyshortcuts="F1"
              data-tip={t.bar.helpTip} data-tip-key="F1" onClick={help.onOpen}>
              <Icon name="help" /><span>{t.bar.help}</span>
            </button>
          </div>
        </>
      )}
    </header>
  )
}

function DocumentBar({ doc, drafts, searchButtonRef, foilButtonRef, saveStatus }: { doc: BarDocument; drafts: DraftsMenuData; searchButtonRef: RefObject<HTMLButtonElement | null>; foilButtonRef: RefObject<HTMLButtonElement | null>; saveStatus?: ReactNode }) {
  const search = (
    <LockableButton ref={searchButtonRef} className="bar-icon bar-search" aria-label={t.bar.search} aria-expanded={doc.search.open}
      aria-keyshortcuts="Control+F" data-tip={t.bar.searchTip} reason={doc.search.lock} onClick={doc.search.onToggle}>
      <Icon name="search" />
    </LockableButton>
  )
  const history = (
    <div className="bar-history" role="group" aria-label={t.bar.history}>
      <LockableButton className="bar-icon" aria-label={t.bar.undo} data-tip={doc.history.undoStep ? t.bar.undoStepTip(doc.history.undoStep) : t.bar.undoTip} aria-keyshortcuts="Control+Z"
        disabled={doc.history.undoDisabled} reason={doc.history.undoDisabled ? null : doc.history.lock} onClick={doc.history.onUndo}><Icon name="undo" /></LockableButton>
      <LockableButton className="bar-icon" aria-label={t.bar.redo} data-tip={doc.history.redoStep ? t.bar.redoStepTip(doc.history.redoStep) : t.bar.redoTip} aria-keyshortcuts="Control+Y"
        disabled={doc.history.redoDisabled} reason={doc.history.redoDisabled ? null : doc.history.lock} onClick={doc.history.onRedo}><Icon name="redo" /></LockableButton>
    </div>
  )
  // Phones (T26.10, Variante A): one head row – file with the save line under it, history, search; foil and zoom go to the
  // row above the tabs (`ViewControls`, rendered by App in the footer).
  if (doc.phone) return (
    <>
      <div className="bar-start">
        <FileMenu fileName={doc.fileName} pageCount={doc.pageCount} items={doc.fileItems} drafts={drafts} />
        {saveStatus}
      </div>
      <div className="bar-end">
        {history}
        {search}
      </div>
    </>
  )
  return (
    <>
      <div className="bar-start">
        <FileMenu fileName={doc.fileName} pageCount={doc.pageCount} items={doc.fileItems} drafts={drafts} />
      </div>
      <ToolTabs doc={doc} />
      <div className="bar-end">
        {search}
        <div className="bar-sub">
          {doc.zoom.visible && <FoilCounter doc={doc} buttonRef={foilButtonRef} />}
          {doc.zoom.visible && <>
            <span className="bar-sep" aria-hidden="true" />
            <ZoomGroup zoom={doc.zoom} />
          </>}
          <span className="bar-sep" aria-hidden="true" />
          {history}
        </div>
        <ExportButton lock={doc.exportLock} quiet={doc.exportQuiet} onExport={doc.onExport} />
      </div>
    </>
  )
}

function FoilCounter({ doc, buttonRef }: { doc: BarDocument; buttonRef: RefObject<HTMLButtonElement | null> }) {
  return (
    <button ref={buttonRef} type="button" className="bar-foil" aria-expanded={doc.foil.open} aria-controls="foil-panel"
      aria-label={t.bar.foilCount(t.common.edits(doc.foil.count))} onClick={doc.foil.onToggle}>
      <Icon name="layers" size={18} /><span className="bar-foil-word">{t.bar.foilWord}</span>{doc.foil.count}
    </button>
  )
}

/** Zoom steps, the shown zoom and „Breite“. On narrow phones „Breite“ moves into the zoom display (`.bar-fit-zoom`), so the row
 * keeps 44 px steps and „Exportieren“; the display then shows the zoom on the button and the output only reads it out. */
function ZoomGroup({ zoom, phone = false }: { zoom: BarDocument['zoom']; phone?: boolean }) {
  const percent = `${Math.round(zoom.value * 100)} %`
  return (
    <div className="bar-zoom" role="group" aria-label={t.bar.zoom}>
      <button type="button" className="bar-icon narrow" aria-label={t.bar.zoomOut} data-tip={t.bar.zoomOut} onClick={zoom.onOut}><Icon name="minus" /></button>
      <output className="zoom-label" aria-live="polite">{percent}</output>
      {phone && <button type="button" className="bar-fit-zoom" aria-label={t.bar.fitWidth} data-tip={t.bar.fitWidth} onClick={zoom.onFit}>
        <Icon name="fit-width" size={16} /><span aria-hidden="true">{percent}</span>
      </button>}
      <button type="button" className="bar-icon narrow" aria-label={t.bar.zoomIn} data-tip={t.bar.zoomIn} onClick={zoom.onIn}><Icon name="plus" /></button>
      <button type="button" className="bar-fit" aria-label={t.bar.fitWidth} data-tip={t.bar.fitWidth} onClick={zoom.onFit}><Icon name="fit-width" size={18} className="bar-fit-icon" /><span className="bar-fit-label">{t.bar.fitWidthShort}</span></button>
    </div>
  )
}

/** Phones (T26.10): the row above the tabs, in thumb reach – the foil counter and zoom; App adds „Exportieren“ at its end. */
export function ViewControls({ doc, foilButtonRef, inert }: { doc: BarDocument | null; foilButtonRef: RefObject<HTMLButtonElement | null>; inert: boolean }) {
  if (!doc?.zoom.visible) return null
  return (
    <div className="toolbar view-dock" inert={inert}>
      <div className="bar-sub">
        <FoilCounter doc={doc} buttonRef={foilButtonRef} />
        <ZoomGroup zoom={doc.zoom} phone />
      </div>
    </div>
  )
}

/** The tasks: in the bar on wider screens, on phones the tab bar at the bottom (rendered by App after the footer). */
export function ToolTabs({ doc }: { doc: BarDocument | null }) {
  const wording = useHelpWording()
  if (!doc) return null
  const { active, recent, commandLock, onCommand, singleKeys } = doc
  const activeMore = active && isMoreItem(active) ? active : null
  const taskButton = (id: BarCommand, outlined = false, popup?: { kind: 'menu' | 'dialog'; open: boolean }) => {
    const item = barItem(id), note = id === 'sourceText' ? doc.sourceTextNote : '', hint = visibleHint(item, wording)
    // Below 1600 px the bar has no room for the key; the tooltip shows it while single keys are on (T25.6, T26.12).
    const shown = visibleName(item, doc.phone)
    return (
      <LockableButton key={id} data-command={id} className={`bar-task${outlined ? ' outlined' : ''}`} aria-label={shown !== item.label ? phoneTabName(item) : undefined} aria-pressed={active === id}
        aria-haspopup={popup?.kind} aria-expanded={popup?.kind === 'menu' ? popup.open : undefined}
        aria-keyshortcuts={singleKeys ? item.key : undefined} aria-description={note || placeHint(item, wording)}
        data-limit={note ? '' : undefined}
        data-tip={note ? `${hint}
${note}` : hint} data-tip-key={singleKeys ? item.key : undefined} reason={commandLock(id)} explain={note || undefined} onClick={() => onCommand(id)}>
        <Icon name={item.icon} /><span className="bar-label">{shown}</span>{note && <span className="bar-limit" aria-hidden="true"><Icon name="lock" size={12} /></span>}{singleKeys && <kbd aria-hidden="true">{item.key}</kbd>}
      </LockableButton>
    )
  }
  const recentButton = () => {
    if (!recent) return null
    if (recent === 'symbol') return <SymbolPicker value={doc.symbol} active={active === 'symbol'} open={doc.picker === 'symbol'} singleKeys={singleKeys}
      onOpenChange={open => doc.onPicker(open ? 'symbol' : null)} onPick={doc.onSymbol} />
    if (recent === 'stamp') return <StampPicker active={active === 'stamp'} open={doc.picker === 'stamp'} singleKeys={singleKeys}
      onOpenChange={open => doc.onPicker(open ? 'stamp' : null)} onPick={doc.onStamp} />
    const item = barItem(recent)
    const toggles = recent !== 'image' && recent !== 'ocr'
    return (
      <LockableButton data-command={recent} className="bar-task bar-recent" aria-label={t.bar.recentNamed(item.label)} aria-pressed={toggles ? active === recent : undefined}
        aria-keyshortcuts={singleKeys ? item.key : undefined} aria-description={placeHint(item, wording)}
        data-tip={t.bar.recentTip(visibleHint(item, wording))} data-tip-key={singleKeys ? item.key : undefined} reason={commandLock(recent)}
        onClick={() => onCommand(recent)}>
        <Icon name={item.icon} /><span className="bar-label">{item.label}</span>
      </LockableButton>
    )
  }

  return doc.pagesOpen ? (
    <div className="bar-tasks">
      <LockableButton className="bar-task outlined" reason={doc.backLock} onClick={doc.onBackToDocument}>
        <Icon name="back" /><span>{t.bar.closePages}</span>
      </LockableButton>
    </div>
  ) : (
    <div className="bar-tasks" role="group" aria-label={t.bar.tools}>
      <div className="bar-seg" role="group" aria-label={t.bar.task}>
        {TASKS.filter(task => task.id !== 'sourceText').map(task => task.id === 'sign'
          ? <SignTask key="sign" sign={doc.sign} button={taskButton('sign', false, { kind: doc.sign.saved ? 'menu' : 'dialog', open: doc.sign.menuOpen })} />
          : taskButton(task.id))}
      </div>
      <span className="bar-sep" aria-hidden="true" />
      {taskButton('sourceText', true)}
      <MoreMenu active={activeMore} lock={commandLock} singleKeys={singleKeys} onChoose={id => onCommand(id)} onAction={() => doc.onHelp()} />
      {/* A fixed place once there is a last tool: it never shifts or squeezes the bar. Kept but empty in Text ändern, whose tools are its own. */}
      {/* „Zuletzt“ says what the place is (T26.12): beside the tool's name from 1800 px, under its icon below. Only a caption: the
          button is named „Zuletzt: Rechteck“, so the visible word is in its name (WCAG 2.5.3, T26.13); a click on the word reaches the button. */}
      <span className="bar-recent-slot" data-empty={recent ? undefined : ''}>
        {active === 'sourceText' || !recent ? null : <>{recentButton()}<span className="bar-recent-word" aria-hidden="true">{t.bar.recentWord}</span></>}
      </span>
    </div>
  )
}

export function ExportButton({ lock, onExport, inert, quiet }: { lock: LockReason; onExport: () => void; inert?: boolean; quiet?: boolean }) {
  return (
    <LockableButton className="export-button" inert={inert} reason={lock} data-quiet={quiet || undefined} onClick={onExport}>
      <Icon name="download" /><span>{t.bar.export}</span>
    </LockableButton>
  )
}

function SignTask({ sign, button }: { sign: SignControls; button: ReactNode }) {
  const wrapRef = useRef<HTMLSpanElement>(null)
  const { onMenuClose } = sign
  const dismiss = useCallback(() => onMenuClose(false), [onMenuClose])
  useDismiss(sign.menuOpen, wrapRef, dismiss)
  return (
    <span className="sign-menu" ref={wrapRef}>
      {button}
      {sign.menuOpen && sign.saved && (
        <MenuPopover label={t.bar.sign} className="more-menu-popover sign-menu-popover" onClose={onMenuClose}>
          <button type="button" role="menuitem" className="sign-saved" onClick={sign.onSetSaved}>
            <span className="menu-label">{t.bar.signSaved}</span>
            <SignaturePreview signature={sign.saved} />
          </button>
          <button type="button" role="menuitem" onClick={sign.onNew}>
            <Icon name="sign" /><span className="menu-label">{t.bar.signNew}</span>
          </button>
          <span role="separator" className="menu-separator" />
          <button type="button" role="menuitem" onClick={sign.onDelete}>
            <Icon name="trash" /><span className="menu-label">{t.bar.signDelete}</span>
          </button>
        </MenuPopover>
      )}
    </span>
  )
}
