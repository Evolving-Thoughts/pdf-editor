import { SourceTextPanel } from './SourceTextPanel'
import type { SourceControls, SourceHistory } from './SourceTextPanel'
import { ExportDialog } from './ExportDialog'
import { useDraftPersistence } from './useDraftPersistence'
import { useExportFlow } from './useExportFlow'
import { ExportButton, ToolTabs, TopBar, ViewControls, type BarDocument } from './TopBar'
import type { FileMenuItem } from './FileMenu'
import { PageRail, type RailNote } from './PageRail'
import { textLockNote, useTextLocks, type TextLocks } from './useTextLocks'
import { pageMark } from './pageMarks'
import { resolveShortcut } from './shortcuts'
import { loadSingleKeys, saveSingleKeys, SINGLE_KEYS_KEY, type SingleKeySetting } from './shortcutPreference'
import { ShortcutsDialog } from './ShortcutsDialog'
import { HelpPanel, type HelpRequest } from './HelpPanel'
import { HelpLink } from './HelpLink'
import { OpenHelpContext } from './helpContext'
import type { HelpTopic } from '../core/help'
import { isPlaceableTool, placeAt, textSpot, textSpotNotice } from '../core/keyboardPlacement'
import { focusObject, holdsChosen, holdTextSelection, keepFocusOnPage, selectedTextEnd, type HeldSelection } from './objectFocus'
import { lockReason, type LockedAction, type PendingPageChange } from './locks'
import { useLockHint } from './useLockHint'
import { ToolSwitchNote } from './ToolSwitchNote'
import { TooltipLayer } from './TooltipLayer'
import { KEYS_FREE, holdAfterPagePress, keyWhileHeld, NO_HINT, switchedHint, TOOL_HINT_MS, undoSwitch, type KeyHold, type ToolKeyHint } from './toolKeyHint'
import { browserStorage, loadRecentTool, saveRecentTool, takesRecentSlot, type RecentToolId } from './recentTool'
import { inspectStructures, type TextIssue } from '../core/pdf/preflight'
import { setMetadataCommand } from '../core/pdf/metadata'
import { openFailure } from '../core/pdf/openFailure'
import { historyStep } from '../core/sourceText/draftHistory'
import { PasswordDialog, type PasswordRequest } from './PasswordDialog'
import { SearchWindow } from './SearchWindow'
import type { SearchHit } from '../core/search'
import { APPLY_REDACTION,applyRedactionResult,replaceRedactions,type Redaction } from '../core/redactions'
import { publishable } from '../core/redactionRun'
import { useRedactionRun } from './useRedactionRun'
import { redactedPageItems, redactedPagesSummary, redactionCheck, redactionImpact, redactionImpactLines, redactionPlanLines } from '../core/redactionImpact'
import { coverLines } from '../core/textCover'
import { measureMarks, useAreaText } from './usePageText'
import { NO_TEXT as NO_DOCUMENT_TEXT, textOf, type PageText } from '../core/textCache'
import { redactionMarks, selectionPolygons, type RedactionTarget } from '../core/textRedaction'
import { bandMarkers, selectionBands } from '../core/textHighlight'
import { selectedTextParts } from './textSelection'
import { RedactionBar } from './RedactionBar'
import type { NativeWidget } from '../core/forms'
import { inspectNativeForms, needsNativeFormInspection } from '../core/pdf/acroForm'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type SetStateAction } from 'react'
import { addOverlay, clearDrawing, removeOverlay, replaceOverlays } from '../core/commands'
import { EditorStore } from '../core/editorStore'
import { DocumentSession } from '../core/documentSession'
import { cloneOverlay, createId, isComment, isImage, isMarker, isShape, isSignature, isStroke, isTextbox, type ShapeOverlay, type StrokePoint, type Textbox } from '../core/model'
import { documentComments } from '../core/comments'
import { DEFAULT_TEXT_STYLE, newTextStyle, pastedTextbox, SURROUNDING, surroundingStyle, type TextSource, type TextStyle } from '../core/textboxes'
import { FoilGrip, FoilPanel, TypedFoilPanel } from './FoilPanel'
import { editHeights, foilItems, foilSummary, openDraftsNote, type FoilItem } from '../core/foil'
import { FoilLift, isLifted } from '../core/foilLift'
import { composePages } from '../core/pdf/pageOperations'
import { isSecure } from '../core/pdf/documentOutput'
import { exportChange } from '../core/exportName'
import { plainProblem } from '../core/plainProblem'
import { foilPanelOpen, initialFoilPanel, PHONE_WIDTH, saveFoilPanel, type FoilPanelChoice } from './foilPanelPreference'
import { isPhoneLayout, useKeysAtHand, usePhoneLayout } from './device'

/** Where the page rail gives its room to the open foil panel (app.css). */
const RAIL_YIELDS = '(min-width: 641px) and (max-width: 1023px)'
/** Touch screens: nothing hovers, so nothing follows a pointer. */
const NO_HOVER = '(hover: none)'
import { deleteDraft, DRAFT_SIZE_WARN_BYTES, loadDraft } from '../core/persistence/drafts'
import { loadPdf } from '../core/pdf/loadPdf'
import { importImage } from '../core/images/importImage'
import { initialImageGeometry } from '../core/images/geometry'
import type { ShapeStyle } from '../core/shapes'
import { ShapeToolbar, type ShapeBarSubject } from './ShapeToolbar'
import { barItem, COMMAND_TOOL, commandForTool, isMoreItem, isShapeTool, SIGNATURE_INK, type BarCommand } from './tools'
import { fitWidthZoom, zoomIn, zoomOut } from '../core/viewerState'
import { FREE, OPENED, WIDTH, zoomAfterResize, zoomForLoadedPdf, type ZoomFit } from '../core/zoomFit'
import { DocumentInfoDialog } from './DocumentInfoDialog'
import { PageLabelsDialog } from './PageLabelsDialog'
import { OcrDialog } from './OcrDialog'
import { TablePanel } from './TablePanel'
import { DrawingToolbar } from './DrawingToolbar'
import { scrollSteadily, useSteadyContent } from './useSteadyContent'
import { PageView } from './PageView'
import { VirtualPage } from './VirtualPage'
import { EditorViews } from '../core/editorViews'
import { placePageTop } from '../core/steadyScroll'
import { saveBeforeLeaving, UnsavedDraftError } from '../core/persistence/draftSaver'
import { handedPage, pageView, polygonCenter, scrollToPoint, visibleArea, visibleCenter } from '../core/pageViewport'
import { arrowStep, nudgeCommand } from '../core/overlayGesture'
import { PagesManager } from './PagesManager'
import { pageSize, type DocumentPage } from '../core/pages'
import type { ChosenStamp } from './StampPicker'
import { renderStampImage } from './stampImage'
import { stampOverlay } from '../core/stamps'
import type { Tool } from './tools'
import { focusWhenShown } from './focusWhenShown'
import { Icon } from './Icon'
import { StartPage } from './StartPage'
import { ConfirmDialog, type ConfirmQuestion, type ConfirmRequest } from './ConfirmDialog'
import { draftDetails, draftNames } from './draftLabels'
import { ON_DEVICE, ON_DEVICE_WORDS, saveStatus, type SaveStatusLine } from './saveStatus'
import { autoSaveFor } from '../core/persistence/autoSave'
import { SignatureMemory } from '../core/signatureMemory'
import { broadcastSignatureSignal, indexedDbSignatureStorage } from '../core/persistence/signatureStore'
import { placeSignature, type Signature } from '../core/signature'
import { SignatureDialog, SignaturePreview } from './SignatureDialog'
import { useClientWidth } from './useClientWidth'
import { isSelected, NO_SELECTION, NOT_PICKING, type Picking, pruneSelection, selectableItems, selectAll, selectedIds, selectIds, selectionUnits, selectOne, showsGroup, soleId, type Selection } from '../core/selection'
import { moveGroup, moveRedactionGroup, removeGroup, removeRedactionGroup } from '../core/groupEdit'
import { groupName, selectionLayer } from './usePageSelection'
import { centeredGutter, pageMargin } from '../core/pageMargin'
import { noteLine, notePlace } from '../core/notePlace'
import { usePageShift } from './usePageShift'
import { LOCKS_UNSEEN, lockNoticeFor, watchLocks, type LockNotice } from './lockNotice'
import { LockNote } from './LockNote'
import './app.css'

const SAVE_TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' })
const SAVE_DAY_TIME = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
/** „10:42“ for today, with the day for an older draft. */
const saveTime = (at: number) => (new Date(at).toDateString() === new Date().toDateString() ? SAVE_TIME : SAVE_DAY_TIME).format(at)

/** The export's way back to a redaction that cut text: idle, undone and waiting for the restored pages, or covered. */
type RedactionRepair =
  | { step: 'idle' }
  | { step: 'waiting' }
  | { step: 'covered'; marks: readonly Redaction[]; grown: number }
const repairSentence = (grown: number) => grown === 0 ? 'Schwärzen rückgängig gemacht. Prüfe die Bereiche und wende sie erneut an.'
  : `Schwärzen rückgängig gemacht, ${grown === 1 ? 'der Bereich deckt' : `${grown} Bereiche decken`} jetzt ganze Wörter ab. Wende die Schwärzung erneut an.`

/** After laying the foil back: the focus goes to the foil's switch, else the phone's counter, else the collapsed panel's tab. */
/** No page text to place a textbox by (other tools, or the text cannot be read). */
const NO_TEXT = { glyphs: [], lines: [] }
/** How long the hint after the first lock stays when left alone (T28.4); a close button and „Mehr dazu“ end it sooner. */
const LOCK_NOTE_MS = 12000
const focusLiftAgain = (counter: HTMLElement | null) => requestAnimationFrame(() =>
  [document.querySelector<HTMLElement>('.foil-panel .foil-lift'), counter, document.querySelector<HTMLElement>('.foil-panel .foil-expand')]
    .find(element => element?.offsetParent)?.focus())

function SaveText({ text }: { text: string }) {
  return text.endsWith(ON_DEVICE) ? <>{text.slice(0, -ON_DEVICE.length)}<span className="save-where">{ON_DEVICE}</span></> : text
}

/** Phones (T27.4): short and whole, „Gespeichert · nur auf diesem Gerät“, the time behind ⓘ; below 384 px the word gives way
 *  to the icon (app.css). A screen reader hears the full line, as on wider screens. */
function PhoneSaveText({ line }: { line: SaveStatusLine }) {
  if (!line.text) return null
  return <>
    <span className="save-spoken">{line.text}</span>
    <span className="save-brief" aria-hidden="true">
      {line.brief && <span className="save-brief-word">{line.brief}{' · '}</span>}<span className="save-brief-where">{ON_DEVICE_WORDS}</span>
    </span>
  </>
}

const NO_KEYS: ReadonlySet<string> = new Set()

export default function App() {
  const [views] = useState(() => new EditorViews())
  useSyncExternalStore(views.subscribe, views.getVersion)
  const { dialog: documentDialog, searchOpen } = views
  const pageManagerOpen = views.main === 'pages', sourceTextOpen = views.main === 'sourceText', tableOpen = views.main === 'table'
  // Unchecked inline drafts of the correction panel come before document history.
  const [sourceHistory, setSourceHistory] = useState<SourceHistory | null>(null)
  const [sourceDrafts, setSourceDrafts] = useState<FoilItem[]>([])
  /** „Text ändern“ shows one page at a time; the page rail and the bar talk to it through its controls. */
  const sourceControls = useRef<SourceControls | null>(null)
  const onSourceControls = useCallback((controls: SourceControls | null) => { sourceControls.current = controls }, [])
  const [sourcePage, setSourcePage] = useState(0)
  /** Leaves „Text ändern“ the way its finish button does (checks first, asks before dropping open changes). */
  const leaveSource = useCallback(async () => (sourceControls.current ? sourceControls.current.finish() : true), [])
  /** What continues once „Text ändern“ has ended (always the latest version, after the view changed). */
  const afterSource = useRef<{ command: (command: BarCommand, via: 'pointer' | 'key') => void; jump: (item: FoilItem) => void } | null>(null)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  const [signedDocument, setSignedDocument] = useState<ArrayBuffer | null>(null)
  const [searchResult, setSearchResult] = useState<{
    hits: SearchHit[]
    active: number
  }>({ hits: [], active: 0 })
  const [passwordRequest, setPasswordRequest] = useState<PasswordRequest | null>(
    null,
  )
  const passwordPending = useRef<((password: string | null) => void) | null>(null)
  const [confirmRequest, setConfirmRequest] = useState<ConfirmRequest | null>(null)
  const confirmPending = useRef<ConfirmRequest | null>(null)
  const askConfirm = useCallback((question: ConfirmQuestion) => new Promise<boolean>(resolve => {
    confirmPending.current?.resolve(false)
    const request: ConfirmRequest = { ...question, resolve: confirmed => {
      if (confirmPending.current === request) { confirmPending.current = null; setConfirmRequest(null) }
      resolve(confirmed)
    } }
    confirmPending.current = request
    setConfirmRequest(request)
  }), [])
  /** Said once after a draft was deleted; the start page also shows it. */
  const [notice, setNotice] = useState<string | null>(null)
  const [focusRecent, setFocusRecent] = useState(0)
  const [passwordEpoch, setPasswordEpoch] = useState(0)
  const searchButtonRef = useRef<HTMLButtonElement>(null)
  const onSearchHits = useCallback(
    (hits: SearchHit[], active: number) => setSearchResult({ hits, active }),
    [],
  )
  const closeSearch = useCallback(() => {
    views.closeSearch()
    requestAnimationFrame(() => searchButtonRef.current?.focus())
  }, [views])

  const [redactionFill,setRedactionFill]=useState<Redaction['fill']>('black')
  const [highlightFields, setHighlightFields] = useState(true)
  const [formInfo, setFormInfo] = useState<{ pages: DocumentPage[]; widgets: NativeWidget[]; unsupported: string[] } | null>(null)
  const [pendingPageChange, setPendingPageChange] = useState<PendingPageChange | null>(null)
  const cropActive = pendingPageChange !== null
  const [zoom, setZoom] = useState(1)
  /** Whether the zoom follows the room (fitted) or was set by hand; read only in handlers and effects. */
  const zoomFit = useRef<ZoomFit>(OPENED)
  const zoomRef = useRef(zoom)
  useLayoutEffect(() => { zoomRef.current = zoom })
  const [tool, setTool] = useState<Tool>('select')
  const [symbol, setSymbol] = useState('✓')
  const [stamp, setStamp] = useState<ChosenStamp | null>(null)
  const [strokeColor, setStrokeColor] = useState(SIGNATURE_INK.color)
  const [strokeWidth, setStrokeWidth] = useState(SIGNATURE_INK.width)
  const [recentTool, setRecentTool] = useState<RecentToolId | null>(() => loadRecentTool(browserStorage()))
  const [singleKeys, setSingleKeys] = useState<SingleKeySetting>(() => loadSingleKeys(browserStorage()))
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  /** The help (T26.17): closed, or open at its start or at one section. Where the focus was before goes back there on close. */
  const [help, setHelp] = useState<{ kind: 'closed' } | ({ kind: 'open' } & HelpRequest)>({ kind: 'closed' })
  const helpOpener = useRef<HTMLElement | null>(null)
  const openHelp = useCallback((topic: HelpTopic | null) => {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body && !active.closest('#help-panel')) helpOpener.current = active
    setHelp(current => ({ kind: 'open', topic, request: (current.kind === 'open' ? current.request : 0) + 1 }))
  }, [])
  const closeHelp = useCallback(() => {
    setHelp({ kind: 'closed' })
    requestAnimationFrame(() => {
      const opener = helpOpener.current
      const shown = (element: HTMLElement | null) => element && element.isConnected && element.getClientRects().length > 0 && !element.closest('[inert]') ? element : null
      // Gone (a dialog that was cancelled for the help, a menu entry): back to where the help is opened from.
      ;(shown(opener) ?? shown(document.querySelector<HTMLElement>('.toolbar .more-menu > button, .toolbar .bar-help')))?.focus()
    })
  }, [])
  const [toolHint, setToolHint] = useState<ToolKeyHint>(NO_HINT)
  /** Letters wait right after a press on the page (T26.5); read only in handlers. */
  const keyHold = useRef<KeyHold>(KEYS_FREE)
  /** A text selected before „Ausfüllen“ took the text layer away: Enter sets the textbox after it (T28.1). A press or Esc drops it. */
  const heldSelection = useRef<HeldSelection | null>(null)
  const [picker, setPicker] = useState<'symbol' | 'stamp' | null>(null)
  // The remembered signature of this browser, and the way to a signature: its menu, its pad, or one ready to be set (tool 'signature').
  const [signatureMemory] = useState(() => new SignatureMemory(indexedDbSignatureStorage(), broadcastSignatureSignal()))
  useSyncExternalStore(signatureMemory.subscribe, signatureMemory.getVersion)
  useEffect(() => { void signatureMemory.load() }, [signatureMemory])
  useEffect(() => signatureMemory.connect(), [signatureMemory])
  const [signFlow, setSignFlow] = useState<'idle' | 'menu' | 'pad'>('idle')
  const [readySignature, setReadySignature] = useState<Signature | null>(null)
  const [currentPage, setCurrentPage] = useState(0)
  const [shapeStyle,setShapeStyle] = useState<ShapeStyle>({fill:null,strokeColor:'#2455c7',strokeWidth:3})
  const [markerStyle,setMarkerStyle] = useState<ShapeStyle>({fill:null,strokeColor:'#ffe34d',strokeWidth:24})
  const [eraserRadius, setEraserRadius] = useState(8)
  const [error, setError] = useState<string | null>(null)
  /** What is selected on the page (T26.16); ids that are gone (deleted, undone) leave it when it is read below. */
  const [picking, setPicking] = useState<Picking>(NOT_PICKING)
  const [chosen, setSelection] = useState<Selection>(NO_SELECTION)
  /** The views select one thing at a time; a group stays when a view only clears (by update) a selection it does not hold. */
  const selectSingle = useCallback((next: SetStateAction<string | null>) => {
    // Choosing one thing outright (a click, a tool, a jump) ends „Auswählen“ too.
    if (typeof next !== 'function') setPicking(NOT_PICKING)
    setSelection(current => {
      const sole = soleId(current), value = typeof next === 'function' ? next(sole) : next
      return value === sole && (typeof next === 'function' || current.kind !== 'many') ? current : selectOne(value)
    })
  }, [])
  // The next textbox takes over the settings last chosen in this document.
  const [textStyle, setTextStyle] = useState<TextStyle>(DEFAULT_TEXT_STYLE)
  // Its size (T25.5) and font (T26.14) follow the text around it until chosen by hand.
  const [textSource, setTextSource] = useState<TextSource>(SURROUNDING)
  const takeTextStyle = useCallback((style: TextStyle, chosen: { size: boolean; font: boolean }) => {
    setTextStyle(style)
    if (chosen.size || chosen.font) setTextSource(source => ({ size: chosen.size ? 'chosen' : source.size, font: chosen.font ? 'chosen' : source.font }))
  }, [])
  // Text ändern opened by its key starts on the page's first paragraph (T25.5).
  const [sourceByKey, setSourceByKey] = useState(false)
  const phoneLayout = usePhoneLayout()
  const keysAtHand = useKeysAtHand()
  const [foilChoice, setFoilChoice] = useState<FoilPanelChoice>(() =>
    ({ open: initialFoilPanel(browserStorage(), window.innerWidth), phone: isPhoneLayout() }))
  // Crossing the phone width starts the panel over: a sheet starts closed, a desktop panel as remembered.
  const foilOpen = foilPanelOpen(foilChoice, phoneLayout, browserStorage(), window.innerWidth)
  const foilButtonRef = useRef<HTMLButtonElement>(null)
  /** In-app clipboard for Strg+C / Strg+V of textboxes. */
  const textboxClipboard = useRef<Textbox | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
  const imageImportRef = useRef(0)
  const workspaceRef = useRef<HTMLDivElement>(null)
  const steadyPages = useSteadyContent()
  const [measurePages, pagesWidth] = useClientWidth()
  const [pagesElement, setPagesElement] = useState<HTMLDivElement | null>(null)
  const [sourceScroller, setSourceScroller] = useState<HTMLElement | null>(null)
  const pagesRef = useCallback((element: HTMLDivElement | null) => {
    const steady = steadyPages(element), measured = measurePages(element)
    setPagesElement(element)
    return () => { steady?.(); measured?.(); setPagesElement(null) }
  }, [steadyPages, measurePages])
  // Editor state lives in the framework-free store (ADR-002/ADR-004);
  // React re-renders on store notifications.
  const [store] = useState(() => new EditorStore())
  const storeVersion = useSyncExternalStore(store.subscribe, store.getVersion)
  const undoStep = historyStep(!!sourceHistory?.canUndo, !!sourceHistory?.dirty, store.canUndo)
  const redoStep = historyStep(!!sourceHistory?.canRedo, !!sourceHistory?.dirty, store.canRedo)
  const [session] = useState(() => new DocumentSession(store, loadPdf))
  useSyncExternalStore(session.subscribe, session.getVersion)
  // „Folie abheben“ shows changed pages as they were before: composed from their earlier source.
  const [lift] = useState(() => new FoilLift(async pages => {
    const original = session.original
    if (!original) throw new Error('Es ist kein Dokument geöffnet.')
    const bytes = await composePages(new Uint8Array(original), store.state.pageSources ?? [], pages, { secure: isSecure(store.state) })
    return loadPdf(session.draft?.name ?? 'Original', bytes)
  }))
  useSyncExternalStore(lift.subscribe, lift.getVersion)
  const lifted = isLifted(lift.state)
  // „Text ändern“ shows its page in its own scroller with the same padding, so „Breite“ fits it alike.
  const scrollerBox = useCallback(() => workspaceRef.current?.querySelector<HTMLElement>('.pages, .source-scroller') ?? null, [])
  const pageElement = useCallback((index: number) => scrollerBox()?.querySelector<HTMLElement>(`.page[data-page-index="${index}"]`) ?? null, [scrollerBox])
  /** The page the reader sees most of and where its top edge stands on screen (T27.3). */
  const pageInView = useCallback(() => {
    const scroller = scrollerBox()
    if (!scroller) return { index: views.viewedPage, top: undefined }
    const pages = Array.from(scroller.querySelectorAll<HTMLElement>('.page[data-page-index]'), page =>
      ({ index: Number(page.dataset.pageIndex), box: page.getBoundingClientRect() }))
    return handedPage(pages, scroller.getBoundingClientRect(), views.viewedPage)
  }, [scrollerBox, views])
  const visiblePageIndex = useCallback(() => pageInView().index, [pageInView])
  const takeSnapshot = useCallback(() => session.snapshot(), [session])
  const onViewedPage = useCallback((index: number) => { views.rememberPage(index) }, [views])
  const onSourcePage = useCallback((index: number) => { views.rememberPage(index); setSourcePage(index) }, [views])

  const { pdf, activeDraftId, loadingDraftId, busy, pagesStale: pageBusy, original: originalBytes } = session
  const redactionBusy = session.running('redacting'), openingFile = session.running('opening')
  const sizeWarning = (originalBytes?.byteLength ?? 0) > DRAFT_SIZE_WARN_BYTES
  const {
    drafts, draftsError, draftsLoaded, manualSave, autoSave, saver, forgetDraft, noteInput,
    pauseSaving, reportDraftProblem, persistActiveDraft, onManualSave, onDraftsMenuOpen,
  } = useDraftPersistence(store, session)
  const redactions = useMemo(() => store.state.redactions ?? [], [store.state.redactions])
  const overlays = store.state.overlays
  const selection = useMemo(() => {
    const live = new Set([...overlays.map(overlay => overlay.id), ...redactions.map(mark => mark.id)])
    return pruneSelection(chosen, id => live.has(id))
  }, [chosen, overlays, redactions])
  const selectedId = soleId(selection)
  /** The pending redaction areas chosen: a fill or „Bereich entfernen“ reaches all of them. */
  const chosenMarks = useMemo(() => redactions.filter(mark => isSelected(selection, mark.id)), [redactions, selection])
  /** „3 Ergänzungen gewählt“ for a group; a drawing of several strokes counts once (T27.7). */
  const announced = showsGroup(selection, overlays)
    ? groupName(selectionLayer(store, selection) === 'redaction' ? selectedIds(selection).length : selectionUnits(overlays, selectedIds(selection)).length, selectionLayer(store, selection))
    : ''
  /** „Auswählen“ holds only with the select tool on an editable page. */
  const pickingPage = picking.kind === 'on' && tool === 'select' && !lifted && !pageBusy ? picking.pageId : null
  const documentPages = store.state.pages
  const documentSources = store.state.pageSources
  const nativeWidgets = formInfo?.pages === documentPages ? formInfo?.widgets ?? [] : []
  useEffect(() => {
    if (!originalBytes || !documentPages || !documentPages.some(needsNativeFormInspection)) return
    let cancelled = false
    void inspectNativeForms(new Uint8Array(originalBytes), documentSources ?? [], documentPages).then(result => {
      if (!cancelled) setFormInfo({ pages: documentPages, ...result })
    }).catch(problem => { if (!cancelled) setError(problem instanceof Error ? problem.message : 'Formularfelder konnten nicht erkannt werden.') })
    return () => { cancelled = true }
  }, [originalBytes, documentPages, documentSources])
  useEffect(() => {
    if (!originalBytes) return
    let cancelled = false
    void inspectStructures(new Uint8Array(originalBytes)).then(findings => {
      if (!cancelled) setSignedDocument(findings.some(item => item.kind === 'signature' && item.state === 'present') ? originalBytes : null)
    })
    return () => { cancelled = true }
  }, [originalBytes])
  const { checkExport, prepareExport, downloadExport } = useExportFlow(store, session, pageBusy)
  const loadText = useMemo(() => pdf ? textOf(pdf).text : NO_DOCUMENT_TEXT, [pdf])
  const areaText = useAreaText(redactions, documentPages, loadText)
  const cutTexts = redactions.flatMap(mark => { const text = areaText(mark.id); return text.kind === 'measured' && text.cut ? [text.cut] : [] })
  const cutAreas = cutTexts.length, cutKind = cutTexts.every(cut => cut === 'word') ? 'word' : 'line'
  useEffect(() => session.refreshPages(problem => {
    setError(problem instanceof Error ? problem.message : 'Die Seiten konnten nicht aktualisiert werden.')
  }), [documentPages, session])
  /** One shape, or a group of shapes of one kind (the lines of one Textmarker): the shape bar edits them together. */
  const chosenShapes = useMemo(() => {
    const ids = selectedIds(selection), shapes = overlays.filter((o): o is ShapeOverlay => ids.includes(o.id) && isShape(o))
    return shapes.length === ids.length && shapes.every(shape => shape.shape === shapes[0].shape) ? shapes : []
  }, [overlays, selection])
  const selectedShape = chosenShapes[0]
  const comments = useMemo(() => documentComments({ overlays, pages: documentPages }), [overlays, documentPages])
  const commentNumbers = useMemo(() => new Map(comments.map((comment, index) => [comment.id, index + 1])), [comments])
  /** How many notes with text each page has: their column or strip (T26.7). */
  const notesPerPage = useMemo(() => comments.reduce((count, comment) =>
    noteLine(comment.note) ? count.set(comment.pageId, (count.get(comment.pageId) ?? 0) + 1) : count, new Map<string, number>()), [comments])
  const { formValues, redactions: marks } = store.state
  const fields = formInfo?.pages === documentPages ? formInfo?.widgets : undefined
  const foil = useMemo(() => foilItems({ overlays, pages: documentPages, redactions: marks, formValues }, fields),
    [overlays, documentPages, marks, formValues, fields])
  const redactedItems = useMemo(() => redactedPageItems(documentPages ?? []), [documentPages])
  /** Every entry whose edit is chosen on the page: one, or all of a group (T27.7). */
  const chosenFoil = useMemo(() => {
    const ids = new Set(selectedIds(selection))
    return new Set(foil.filter(item => item.target.type === 'redaction' ? ids.has(item.target.id)
      : item.target.type === 'overlay' && item.target.ids.some(id => ids.has(id))).map(item => item.key))
  }, [foil, selection])
  const foilPages = useMemo(() => new Set(foil.map(item => item.pageIndex)), [foil])
  const draftBytes = useCallback(() => session.draft ? new Uint8Array(session.draft.bytes) : null, [session])
  const { confirming: redactionConfirming, setConfirming: setRedactionConfirming, run: redactionRunState } = useRedactionRun(store, storeVersion, draftBytes)
  const dryRun = redactionRunState.phase === 'ready' ? redactionRunState.result : null
  const redactionLines = useMemo(() => marks?.length && dryRun ? redactionImpactLines(redactionImpact({ overlays, pages: documentPages, redactions: marks }, new Set(dryRun.burned))) : [],
    [overlays, documentPages, marks, dryRun])
  const redactionPlan = useMemo(() => dryRun ? redactionPlanLines(dryRun.plans, (documentPages ?? []).map(page => page.id)) : [], [dryRun, documentPages])
  const { locks: textLocks, known: textLocksKnown } = useTextLocks(store.state, originalBytes, storeVersion)
  // T28.4: the first edit that locks a paragraph in this document is said once, quietly.
  const [lockWatch, setLockWatch] = useState<{ original: ArrayBuffer | null; locks: TextLocks | null; state: LockNotice; shown: boolean }>({ original: null, locks: null, state: LOCKS_UNSEEN, shown: false })
  const seenLocks = textLocksKnown ? textLocks : null
  if (lockWatch.original !== originalBytes || lockWatch.locks !== seenLocks) {
    const same = lockWatch.original === originalBytes
    const next = watchLocks(same ? lockWatch.state : lockNoticeFor(store.state.overlays.length > 0 || !!store.state.redactions?.length), seenLocks)
    setLockWatch({ original: originalBytes, locks: seenLocks, state: next.state, shown: (same && lockWatch.shown) || next.page !== null })
  }
  // „Text ändern“ shows the locks itself: opening it ends the note.
  if (sourceTextOpen && lockWatch.shown) setLockWatch(watch => ({ ...watch, shown: false }))
  const lockNoteShown = lockWatch.shown
  const closeLockNote = useCallback(() => setLockWatch(watch => ({ ...watch, shown: false })), [])
  useEffect(() => {
    if (!lockNoteShown) return
    const timer = window.setTimeout(closeLockNote, LOCK_NOTE_MS)
    return () => window.clearTimeout(timer)
  }, [lockNoteShown, closeLockNote])
  // The rail notes edits everywhere; what Text ändern must leave alone it says in words only there (`pageMark`, T27.6).
  const railNotes = useMemo(() => {
    const notes = new Map<number, RailNote>()
    const note = (index: number) => { let n = notes.get(index); if (!n) notes.set(index, (n = {})); return n }
    for (const item of foil) note(item.pageIndex).edits = (notes.get(item.pageIndex)?.edits ?? 0) + 1
    documentPages?.forEach((page, index) => {
      const lock = textLocks.get(page.id)
      const mark = pageMark(page, lock, sourceTextOpen ? 'sourceText' : 'edit')
      if (mark) note(index).mark = mark
    })
    if (sourceTextOpen) for (const item of sourceDrafts) note(item.pageIndex).open = true
    const heights = documentPages?.map(page => pageSize(page).height) ?? []
    // A changed original text belongs to the whole page: it has no place to mark.
    for (const [index, places] of editHeights(foil.filter(item => item.kind !== 'retext'), heights)) note(index).places = places
    if (sourceTextOpen) for (const [index, places] of editHeights(sourceDrafts, heights)) note(index).openPlaces = places
    return notes
  }, [foil, documentPages, textLocks, sourceTextOpen, sourceDrafts])
  const shapePage = selectedShape ? documentPages?.find(page => page.id === selectedShape.pageId) : undefined
  // The shape bar is there as soon as a shape tool is chosen (T24.3), so it docks before the first shape is drawn.
  const shapeBarSubject: ShapeBarSubject | null =
    (tool === 'select' || isShapeTool(tool)) && selectedShape && isShape(selectedShape) && !isSignature(selectedShape) && shapePage
      ? { kind: 'shape', shape: selectedShape, pageSize: pageSize(shapePage), others: chosenShapes.slice(1) }
      : isShapeTool(tool) ? { kind: 'next', tool, style: tool === 'marker' ? markerStyle : shapeStyle } : null

  const resetView = useCallback(() => {
    views.reset()
    selectSingle(null)
    setTool('select')
    setTextStyle(DEFAULT_TEXT_STYLE)
    setTextSource(SURROUNDING)
    textboxClipboard.current = null
    setRedactionFill('black')
    setPendingPageChange(null)
    setPicker(null)
    setSignFlow('idle')
    setReadySignature(null)
    setCurrentPage(0)
    lift.reset()
  }, [selectSingle, lift, views])

  const askPassword = useCallback((fileName: string, problem: string | null) => new Promise<string | null>((resolve) => {
    const finish = (value: string | null) => {
      passwordPending.current = null
      setPasswordRequest(null)
      resolve(value)
    }
    passwordPending.current = finish
    setPasswordEpoch(epoch => epoch + 1)
    setPasswordRequest({ fileName, error: problem, resolve: finish })
  }), [])

  const saveCurrentDraft = useCallback(() => saveBeforeLeaving(persistActiveDraft, (problem) => {
    reportDraftProblem(problem, 'Der bisherige Entwurf konnte nicht gespeichert werden.')
    return askConfirm({
      title: 'Bisherigen Entwurf nicht gespeichert',
      message: 'Der bisherige Entwurf konnte nicht gespeichert werden, zum Beispiel weil der Speicher voll ist. Ungespeicherte Änderungen verwerfen und trotzdem öffnen?',
      confirmLabel: 'Verwerfen und öffnen',
      danger: true,
    })
  }), [askConfirm, persistActiveDraft, reportDraftProblem])

  const onOpenFile = useCallback(
    async (file: File) => {
      passwordPending.current?.(null)
      setError(null)
      setNotice(null)
      try {
        if (!await session.openFile(file, { save: saveCurrentDraft, beforeReplace: pauseSaving, askPassword })) return
        resetView()
        void persistActiveDraft().catch((problem) =>
          reportDraftProblem(
            problem,
            'Der neue Entwurf konnte nicht gespeichert werden.',
          ),
        )
      } catch (problem) {
        if (problem instanceof UnsavedDraftError) return
        setError(openFailure(file.name, problem, session.draft !== null))
      }
    },
    [askPassword, pauseSaving, persistActiveDraft, reportDraftProblem, resetView, saveCurrentDraft, session],
  )

  const onOpenDraft = useCallback(
    async (id: string) => {
      if (session.loadingDraftId) return
      setError(null)
      setNotice(null)
      try {
        const outcome = await session.openDraft(id, {
          save: saveCurrentDraft,
          read: () => saver.queue(db => loadDraft(db, id)),
          beforeReplace: pauseSaving,
        })
        if (outcome === 'opened') resetView()
        if (outcome === 'missing') {
          forgetDraft(id)
          setError('Dieser Entwurf ist nicht mehr vorhanden.')
        }
      } catch (problem) {
        if (!(problem instanceof UnsavedDraftError)) setError('Der Entwurf konnte nicht geöffnet werden.')
      }
    },
    [forgetDraft, pauseSaving, resetView, saveCurrentDraft, saver, session],
  )

  const onDeleteDraft = useCallback(
    async (id: string) => {
      const draft = drafts.find((item) => item.id === id)
      const name = draftNames(drafts).get(id) ?? draft?.name ?? 'Entwurf'
      const closes = id === session.activeDraftId
      if (draft && !await askConfirm({
        title: 'Entwurf löschen?',
        subject: `„${name}“ · ${draftDetails(draft)}`,
        message: `${closes ? 'Der Entwurf wird mit allen Änderungen von diesem Gerät gelöscht und das Dokument geschlossen.' : 'Der Entwurf wird mit allen Änderungen von diesem Gerät gelöscht.'} Das kann nicht rückgängig gemacht werden. Deine PDF-Datei selbst bleibt unberührt.`,
        confirmLabel: 'Entwurf löschen',
        danger: true,
      })) return false
      const isActive = id === session.activeDraftId
      const remove = () => saver.queue(db => deleteDraft(db, id))
      try {
        if (isActive) {
          await session.deleteDraft({
            pauseSaving,
            remove,
            // Keeps edits made during the confirmation/DB round trip.
            save: () => void persistActiveDraft().catch((saveProblem) =>
              reportDraftProblem(saveProblem, 'Der Entwurf konnte nicht gespeichert werden.'),
            ),
          })
          selectSingle(null)
        } else await remove()
        forgetDraft(id)
        setNotice(`Entwurf „${name}“ gelöscht.`)
        // The document is closed: land on the start page's list of drafts.
        if (isActive) setFocusRecent(count => count + 1)
        return true
      } catch (problem) {
        reportDraftProblem(problem, 'Der Entwurf konnte nicht gelöscht werden.')
        return false
      }
    },
    [selectSingle, askConfirm, drafts, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem, saver, session],
  )

  useEffect(() => { document.title = pdf ? `${pdf.fileName} – PDF-Editor` : 'PDF-Editor' }, [pdf])

  // Release the worker document when the app unmounts.
  useEffect(() => () => { passwordPending.current?.(null); session.dispose() }, [session])

  const onImportImage = useCallback(async (file: File, targetPage?: number, dropPoint?: { x: number; y: number }) => {
    const handle = session.pdf
    if (!handle) return
    const watch = session.watch()
    const request = ++imageImportRef.current
    const stillCurrent = () => session.pdf === handle && watch.sameDocument() && imageImportRef.current === request
    setError(null)
    try {
      // Pick the page with the largest visible area, not always page one.
      const pageIndex = targetPage ?? visiblePageIndex()
      const pageId = store.state.pages![pageIndex].id
      const rect = pageElement(pageIndex)?.getBoundingClientRect()
      const view = scrollerBox()?.getBoundingClientRect()
      const source = await importImage(file)
      if (!stillCurrent()) return
      const pageSize = await handle.getPageSize(pageIndex + 1)
      if (!stillCurrent()) return
      const center = dropPoint ?? (rect && view ? visibleCenter(rect, view, zoom, pageSize.height) : { x: pageSize.width / 2, y: pageSize.height / 2 })
      const image = { ...source, ...initialImageGeometry(source.pixelWidth, source.pixelHeight, pageSize, center),
        kind: 'image' as const, id: createId(), pageId }
      store.dispatch(addOverlay(image))
      setTool('select')
      selectSingle(image.id)
      focusObject(image.id)
    } catch (problem) {
      if (stillCurrent()) setError(problem instanceof Error ? problem.message : 'Das Bild konnte nicht geladen werden.')
    }
  }, [selectSingle, pageElement, scrollerBox, session, store, visiblePageIndex, zoom])

  // Global shortcuts. While a textarea is focused, it keeps its own editing
  // keys (Escape goes to the box's grip there, see TextboxView).
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement
      if (target.closest('dialog')) return
      // In Text ändern, Strg+F searches like in the editor: the mode ends first (with its own questions).
      if (sourceTextOpen && pdf && !busy && !pageBusy && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        void leaveSource().then(left => { if (left) views.openSearch(views.viewedPage) })
        return
      }
      if (sourceTextOpen || busy || pageBusy || (pageManagerOpen && cropActive)) return
      if (pdf && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='f') {
        event.preventDefault();views.openSearch(visiblePageIndex());selectSingle(null);return
      }
      // A lifted foil is only looked at: Escape lays it back, nothing else edits.
      if (lifted) {
        if (event.key === 'Escape' && !target.closest('input, textarea, select')) {
          event.preventDefault()
          lift.land()
          // The banner goes with its button: the focus goes back to the way the foil was lifted.
          if (target.closest('.lift-banner') || target === document.body) focusLiftAgain(foilButtonRef.current)
        }
        return
      }
      const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey ? event.key.toLowerCase() : null
      // Strg+A selects everything on the page (T26.16); in the page's text it still selects the text.
      if (shortcut === 'a' && !target.closest('textarea, input, select, [contenteditable], .textLayer, [role="toolbar"]')) {
        const own = target.closest<HTMLElement>('.pages .page[data-page-index]')
        const page = store.state.pages?.[own ? Number(own.dataset.pageIndex) : visiblePageIndex()]
        if (!page) return
        event.preventDefault()
        const items = selectableItems(store.state.overlays, store.state.redactions)
        const marksOnly = !items.some(item => item.pageId === page.id && item.layer === 'overlay')
        const layer = marksOnly || (selectionLayer(store, selection) === 'redaction' && selection.kind !== 'none') ? 'redaction' : 'overlay'
        if (layer === 'overlay' || tool !== 'redact') setTool('select')
        setSelection(selectAll(items, page.id, layer))
        return
      }
      if (shortcut === 'c' && selectedId) {
        const box = store.state.overlays.find(o => o.id === selectedId)
        // Inside the box's own text field, a text selection keeps the normal text copy.
        const field = target instanceof HTMLTextAreaElement && target.closest('.textbox') ? target : null
        if (box && isTextbox(box) && (!target.closest('textarea, input, select, [contenteditable]') || (field && field.selectionStart === field.selectionEnd))) {
          event.preventDefault()
          textboxClipboard.current = { ...(cloneOverlay(box) as Textbox), text: field ? field.value : box.text }
          return
        }
      }
      if (shortcut === 'v' && textboxClipboard.current && !target.closest('textarea, input, select, [contenteditable]')) {
        const copied = textboxClipboard.current
        const pages = store.state.pages ?? []
        const page = pages.find(candidate => candidate.id === copied.pageId) ?? pages[visiblePageIndex()]
        if (page) {
          event.preventDefault()
          const pasted = pastedTextbox(copied, pageSize(page), page.id)
          store.dispatch(addOverlay(pasted))
          // The next paste lands one step further, not on top of this copy.
          textboxClipboard.current = pasted
          setTool(current => current === 'text' ? current : 'select')
          selectSingle(pasted.id)
          focusObject(pasted.id)
        }
        return
      }
      if (target.closest('textarea, input, select, [contenteditable]')) return
      if (event.key === 'Escape') {
        selectSingle(null)
        setPicking(NOT_PICKING)
        setTool('select')
        window.getSelection()?.removeAllRanges()
        // A grip or group frame goes with the selection: the focus stays on the page (T28.1).
        if (holdsChosen(target, selectedIds(selection))) keepFocusOnPage(target.closest('.pages .page'))
        return
      }
      if (showsGroup(selection, store.state.overlays)) {
        const marks = selectionLayer(store, selection) === 'redaction'
        const remove = event.key === 'Delete' || event.key === 'Backspace'
        const groupStep = arrowStep(event)
        const ids = selectedIds(selection)
        if (remove && holdsChosen(target, ids)) {
          event.preventDefault()
          store.dispatch(marks ? removeRedactionGroup(store.state, ids) : removeGroup(store.state.overlays, ids))
          setSelection(NO_SELECTION)
          return
        }
        const anchor = [...store.state.overlays, ...store.state.redactions ?? []].find(item => item.id === ids[0])
        const page = anchor && store.state.pages?.find(candidate => candidate.id === anchor.pageId)
        if (groupStep && page && holdsChosen(target, ids)) {
          event.preventDefault()
          const command = marks ? moveRedactionGroup(store.state, ids, groupStep, pageSize(page))
            : moveGroup(store.state.overlays, ids, groupStep, pageSize(page), true)
          if (command) store.dispatch(command)
          return
        }
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (!selectedId || !holdsChosen(target, [selectedId])) return
        const mark=store.state.redactions?.find(m=>m.id===selectedId)
        if(mark){event.preventDefault();store.dispatch(replaceRedactions(store.state,store.state.redactions!.filter(m=>m.id!==mark.id)));selectSingle(null);return}
        const box = store.state.overlays.find((o) => o.id === selectedId)
        if (box && (isTextbox(box) || isImage(box) || isShape(box) || isComment(box))) {
          event.preventDefault()
          store.dispatch(removeOverlay(box))
          selectSingle(null)
        }
        return
      }
      const step = selectedId && holdsChosen(target, [selectedId]) ? arrowStep(event) : null
      if (step) {
        const box = store.state.overlays.find((o) => o.id === selectedId)
        if (!box || isStroke(box)) return
        event.preventDefault()
        const page = store.state.pages?.find((candidate) => candidate.id === box.pageId)
        const command = page && nudgeCommand(box, step, pageSize(page))
        if (command) store.dispatch(command)
        return
      }
      if (!(event.ctrlKey || event.metaKey)) return
      const key = event.key.toLowerCase()
      if (key === 'z' && event.shiftKey) {
        event.preventDefault()
        store.redo()
      } else if (key === 'z') {
        event.preventDefault()
        store.undo()
      } else if (key === 'y') {
        event.preventDefault()
        store.redo()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectSingle, sourceTextOpen, store, selectedId, selection, tool, pageBusy, pageManagerOpen, cropActive, busy, pdf, views, visiblePageIndex, lifted, lift, leaveSource])

  const lock = (action: LockedAction) => lockReason({
    pageBusy, pendingPageChange, redactionsPending: redactions.length > 0, pagesOpen: pageManagerOpen, hasPages: !!documentPages?.length, lifted,
  }, action)
  const viewLock = lock('otherView')
  const toolsLock = lock('tools')
  const commandLock = useCallback((command: BarCommand) =>
    command === 'sourceText' || command === 'table' || command === 'ocr' ? viewLock : toolsLock, [viewLock, toolsLock])
  const commandDisabled = useCallback((command: BarCommand) =>
    (command === 'sourceText' || command === 'table' || command === 'ocr') && viewLock !== null, [viewLock])

  /** One path for bar clicks, „Mehr“ and single keys, so all three behave alike. Returns the tool switch it made, if any. */
  const runCommand = useCallback((command: BarCommand, via: 'pointer' | 'key', sourceLeft = false): { from: Tool; to: Tool } | null => {
    if (!pdf || busy || pageBusy || cropActive || pageManagerOpen || lifted || commandDisabled(command)) return null
    // Another tab or tool puts the phone's foil sheet away (T25.4); a focus inside the sheet goes to the chosen tab.
    if (phoneLayout && foilOpen) {
      setFoilChoice({ open: false, phone: true })
      if (document.activeElement?.closest('#foil-panel')) requestAnimationFrame(() =>
        [document.querySelector<HTMLElement>(`.bar-tasks [data-command="${command}"]`), foilButtonRef.current].find(element => element?.offsetParent)?.focus())
    }
    // Leaving Text ändern by a tool or its own button ends it like „Text ändern beenden“: nothing open is dropped unasked.
    if (sourceTextOpen && !sourceLeft) {
      void leaveSource().then(left => { if (left && command !== 'sourceText') afterSource.current?.command(command, via) })
      return null
    }
    if (isMoreItem(command) && takesRecentSlot(command)) {
      setRecentTool(command)
      saveRecentTool(browserStorage(), command)
    }
    const seen = pageInView(), page = seen.index
    const otherView = sourceTextOpen || tableOpen
    if (command === 'sourceText') { setSourceByKey(via === 'key'); views.toggleSourceText(page, seen.top); selectSingle(null); setTool('select'); setPicker(null); return null }
    if (command === 'table') {
      if (tableOpen) views.closeMain()
      else { views.openTable(page); selectSingle(null); setTool('select') }
      setPicker(null)
      return null
    }
    if (command === 'ocr') { views.openDialog('ocr', page); return null }
    if (otherView) views.closeMain()
    if (command === 'image') { imageInputRef.current?.click(); return null }
    if (command === 'sign') {
      setPicker(null)
      selectSingle(null)
      // Pressed again: a ready signature or the open menu is put away.
      if (tool === 'signature' || signFlow === 'menu') { setTool('select'); setSignFlow('idle'); return null }
      setTool('select')
      setSignFlow(signatureMemory.saved ? 'menu' : 'pad')
      return null
    }
    const next = COMMAND_TOOL[command]!
    const picks = command === 'symbol' || command === 'stamp'
    if (!otherView && tool === next && !(picks && via === 'pointer')) { setTool('select'); setPicker(null); return { from: tool, to: 'select' } }
    if (command !== 'text') selectSingle(null)
    if (command === 'stamp' && !stamp) { setPicker('stamp'); return null }
    heldSelection.current = next === 'text' ? holdTextSelection(zoom) : null
    setTool(next)
    setPicker(picks && via === 'pointer' ? command : null)
    return { from: tool, to: next }
  }, [selectSingle, busy, commandDisabled, cropActive, foilOpen, leaveSource, lifted, pageBusy, pageInView, pageManagerOpen, pdf, phoneLayout, signFlow, signatureMemory, sourceTextOpen, stamp, tableOpen, tool, views, zoom])

  const placeStamp = useCallback((pageId: string, point: { x: number; y: number }, page: { width: number; height: number }) => {
    if (!stamp) return null
    try {
      const overlay = stampOverlay(renderStampImage(stamp.lines, stamp.design.color), stamp.design.text, pageId, point, page)
      store.dispatch(addOverlay(overlay))
      return overlay.id
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Der Stempel konnte nicht platziert werden.')
      return null
    }
  }, [stamp, store])

  /** A signature from the pad or the memory waits for a click on a page or Enter. */
  const armSignature = useCallback((signature: Signature) => {
    setSignFlow('idle')
    selectSingle(null)
    setPicker(null)
    setReadySignature(signature)
    setTool('signature')
    setNotice('Unterschrift bereit. Klicke auf die Seite, wo sie stehen soll, oder drücke Enter für die Mitte der sichtbaren Seite.')
  }, [selectSingle, ])
  const placeReadySignature = useCallback((pageId: string, point: { x: number; y: number }, page: { width: number; height: number }) => {
    if (!readySignature) return null
    const shape = placeSignature(readySignature, pageId, point, page)
    store.dispatch(addOverlay(shape))
    setTool('select')
    selectSingle(shape.id)
    setNotice('Unterschrift gesetzt. Pfeiltasten verschieben sie, die Eck-Griffe ändern die Größe.')
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-shape-id="${shape.id}"]`)?.focus({ preventScroll: true }))
    return shape.id
  }, [selectSingle, readySignature, store])
  const deleteSavedSignature = useCallback(async () => {
    setSignFlow('idle')
    if (!await askConfirm({
      title: 'Gespeicherte Unterschrift löschen?',
      message: 'Die Unterschrift wird aus diesem Browser gelöscht. Schon gesetzte Unterschriften bleiben im Dokument. Das kann nicht rückgängig gemacht werden.',
      confirmLabel: 'Unterschrift löschen',
      danger: true,
    })) return
    await signatureMemory.remove()
    if (signatureMemory.state.kind === 'none') setNotice('Gespeicherte Unterschrift gelöscht.')
  }, [askConfirm, signatureMemory])

  const placingTool = !pageManagerOpen && !sourceTextOpen && !tableOpen && !lifted && (isPlaceableTool(tool) || (tool === 'stamp' && !!stamp) || (tool === 'signature' && !!readySignature))
  const placeHint = placingTool ? barItem(commandForTool(tool)!).place : undefined
  /** Enter with a tool that sets something: the object lands in the middle of what is visible of the page, selected and focused.
   * A textbox goes after a selected text or onto a fill line in sight first, and says where it stands (T28.1). */
  const placeByKey = useCallback(async (target: HTMLElement | null) => {
    const pages = store.state.pages
    const own = target?.closest<HTMLElement>('.pages .page[data-page-index]')
    const index = own ? Number(own.dataset.pageIndex) : visiblePageIndex()
    const page = pages?.[index]
    if (!page) return
    const size = pageSize(page)
    // Read the page's text first, then measure: the view may still move while the text arrives.
    const { glyphs, lines } = tool === 'text' ? await loadText(index).catch(() => NO_TEXT) : NO_TEXT
    if (store.state.pages?.[index]?.id !== page.id) return
    const element = pageElement(index), rect = element?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const seen = !!rect && !!view && visibleArea(rect, view) > 0
    const center = seen ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 }
    if (tool === 'signature') {
      placeReadySignature(page.id, center, size)
      return
    }
    if (tool === 'stamp') {
      const id = placeStamp(page.id, center, size)
      if (id) { selectSingle(id); focusObject(id) }
      return
    }
    const pins = store.state.overlays.filter(isComment).filter(comment => comment.pageId === page.id)
    const spot = tool === 'text' ? textSpot({
      middle: center, pageSize: size, glyphs, lines,
      view: seen ? pageView(rect, view, zoom) : { left: 0, top: 0, right: size.width, bottom: size.height },
      selection: (element && rect ? selectedTextEnd(element, rect, zoom) : null) ?? (heldSelection.current?.pageIndex === index ? heldSelection.current.end : null),
    }) : null
    heldSelection.current = null
    const point = spot?.point ?? center
    // Like a click (T26.14): a new textbox takes the size and font of the text around the spot it lands on.
    const style = newTextStyle(textStyle, textSource, surroundingStyle(glyphs, { x: point.x, y: size.height - point.y }))
    const placed = placeAt(tool, page.id, point, size, { textStyle: style, symbol, shapeStyle, markerStyle, redactionFill, pins })
    if (!placed) return
    const id = placed.kind === 'redaction' ? placed.mark.id : placed.overlay.id
    if (placed.kind === 'redaction') store.dispatch(replaceRedactions(store.state, [...(store.state.redactions ?? []), placed.mark]))
    else store.dispatch(addOverlay(placed.overlay))
    if (spot) { window.getSelection()?.removeAllRanges(); setNotice(textSpotNotice(spot.at, index + 1)) }
    if (placed.kind === 'overlay' && isTextbox(placed.overlay) && tool === 'symbol') setNotice('Symbol gesetzt. Pfeiltasten verschieben es.')
    selectSingle(id)
    // A textbox and a comment focus their own field; everything else takes the focus for the arrow keys.
    if (tool !== 'text' && tool !== 'comment') focusObject(id)
  }, [selectSingle, loadText, markerStyle, pageElement, placeReadySignature, placeStamp, redactionFill, scrollerBox, shapeStyle, store, symbol, textSource, textStyle, tool, visiblePageIndex, zoom])

  const keyHint = useLockHint()
  const { show: showKeyHint } = keyHint
  /** A key for a tool that cannot start says why, like a click on its button. */
  const explainLockedKey = useCallback((command: BarCommand, reason: string) => {
    const visible = (element: HTMLElement | null) => element && element.offsetParent !== null ? element : null
    const button = visible(document.querySelector<HTMLElement>(`.toolbar [data-command="${command}"]`))
    if (button) { button.click(); return }
    const place = visible(document.querySelector<HTMLElement>('.toolbar .more-menu > button')) ?? document.querySelector<HTMLElement>('.toolbar')
    if (place) showKeyHint(place, reason)
  }, [showKeyHint])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      // The page, an object on it without its own controls (a shape just set), or the active tool's button.
      const onPlace = !target || target === document.body || target.matches('.toolbar .bar-tasks [aria-pressed="true"]') ||
        (!!target.closest('.pages') && !target.closest('button, a[href], input, textarea, select, [contenteditable]'))
      const action = resolveShortcut(event, {
        documentOpen: !!pdf && !busy,
        toolsAvailable: !!pdf && !busy && !pageBusy && !cropActive && !pageManagerOpen,
        typing: !!target?.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])'),
        blocked: !!target?.closest('dialog, [role="menu"]') || !!document.querySelector('dialog[open]'),
        modal: !!document.querySelector('dialog:modal'),
        textBoxSelected: !!selectedId && store.state.overlays.some(overlay => overlay.id === selectedId && isTextbox(overlay)),
        singleKeys: singleKeys.on,
        placing: placingTool && onPlace,
      })
      if (!action) return
      // A letter or „?“ right after a press on the page is text that found no field; F1 is never text.
      if (action.type === 'command' || (action.type === 'help' && event.key !== 'F1')) {
        const held = keyWhileHeld(keyHold.current, performance.now())
        keyHold.current = held.hold
        if (held.suppress) {
          event.preventDefault()
          setToolHint({ kind: 'held' })
          return
        }
      }
      event.preventDefault()
      if (event.repeat) return
      if (action.type === 'save') {
        // Like clicking „Speichern“: leaving the field commits the text being typed, then editing continues.
        const editing = target?.closest('textarea, input')
        if (editing instanceof HTMLElement) editing.blur()
        void onManualSave()
        if (editing instanceof HTMLElement) requestAnimationFrame(() => { if (editing.isConnected) editing.focus() })
      } else if (action.type === 'help') openHelp(action.topic)
      else if (action.type === 'place') void placeByKey(target)
      else {
        const reason = commandLock(action.command)
        if (reason) explainLockedKey(action.command, reason)
        else {
          const change = runCommand(action.command, 'key')
          if (change) setToolHint(switchedHint(change.from, change.to, phoneLayout))
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, commandLock, cropActive, explainLockedKey, onManualSave, openHelp, pageBusy, pageManagerOpen, pdf, phoneLayout, placeByKey, placingTool, runCommand, selectedId, singleKeys.on, store])
  // A press on the page may be meant to open a field or a note: letters typed next are not tool keys. Esc, Tab or a press elsewhere free them.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.tool-switch-note')) return
      keyHold.current = target?.closest('.pages') ? holdAfterPagePress(performance.now()) : KEYS_FREE
      heldSelection.current = null
      setToolHint(NO_HINT)
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Typing on keeps the hold, so a word typed after the click never turns into tools; a pause ends it.
      if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) keyHold.current = keyWhileHeld(keyHold.current, performance.now()).hold
      if (event.key !== 'Escape' && event.key !== 'Tab') return
      keyHold.current = KEYS_FREE
      if (event.key === 'Escape') { setToolHint(NO_HINT); heldSelection.current = null }
    }
    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [])
  // The hint goes after a few seconds, but not while the pointer rests on it or its button has the focus.
  useEffect(() => {
    if (toolHint.kind === 'none') return
    let timer = 0
    const later = () => {
      timer = window.setTimeout(() => {
        if (document.querySelector('.tool-switch-note:is(:hover, :focus-within)')) later()
        else setToolHint(NO_HINT)
      }, TOOL_HINT_MS)
    }
    later()
    return () => window.clearTimeout(timer)
  }, [toolHint])
  const undoToolKey = useCallback(() => {
    const back = undoSwitch(toolHint, tool)
    setToolHint(NO_HINT)
    if (!back || !pdf || busy || pageBusy || cropActive || pageManagerOpen || lifted || sourceTextOpen || tableOpen) return
    if ((back === 'signature' && !readySignature) || (back === 'stamp' && !stamp)) return
    setTool(back)
    setPicker(null)
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.toolbar .bar-tasks [aria-pressed="true"]')?.focus({ preventScroll: true }))
  }, [busy, cropActive, lifted, pageBusy, pageManagerOpen, pdf, readySignature, stamp, sourceTextOpen, tableOpen, tool, toolHint])
  // Another tab of this browser changed the setting: follow it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === SINGLE_KEYS_KEY) setSingleKeys(loadSingleKeys(browserStorage())) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const jumpToPage = useCallback((index: number) => {
    const scroller = scrollerBox()
    const page = pageElement(index)
    if (!scroller || !page) return
    scroller.scrollTop += page.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12
    setCurrentPage(index)
  }, [pageElement, scrollerBox])

  /** Touch has no pointer to follow: the ready signature rests faint where Enter would set it, a tap sets it where tapped (T23.6). */
  const [restingGhost, setRestingGhost] = useState<{ index: number; point: StrokePoint } | null>(null)
  const restGhost = useCallback(() => {
    const index = visiblePageIndex(), page = store.state.pages?.[index]
    const rect = pageElement(index)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    if (!page || !rect || !view || visibleArea(rect, view) <= 0) { setRestingGhost(null); return }
    setRestingGhost({ index, point: visibleCenter(rect, view, zoom, pageSize(page).height) })
  }, [pageElement, scrollerBox, store, visiblePageIndex, zoom])
  const ghostResting = tool === 'signature' && !!readySignature && !lifted
  useEffect(() => {
    if (!ghostResting || !window.matchMedia(NO_HOVER).matches) return
    const frame = requestAnimationFrame(restGhost)
    return () => { cancelAnimationFrame(frame); setRestingGhost(null) }
  }, [ghostResting, restGhost])

  const scrollFrame = useRef(0)
  const onPagesScroll = useCallback(() => {
    cancelAnimationFrame(scrollFrame.current)
    scrollFrame.current = requestAnimationFrame(() => {
      setCurrentPage(visiblePageIndex())
      if (ghostResting && window.matchMedia(NO_HOVER).matches) restGhost()
    })
  }, [ghostResting, restGhost, visiblePageIndex])
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), [])

  /** `narrower`: room the scroller is about to lose (an opening panel). */
  const widthZoom = useCallback((narrower = 0) => {
    const scroller = scrollerBox()
    if (!scroller || !documentPages?.length) return null
    const padding = parseFloat(getComputedStyle(scroller).paddingLeft) + parseFloat(getComputedStyle(scroller).paddingRight)
    return fitWidthZoom(scroller.clientWidth - padding - narrower, documentPages.map(page => pageSize(page).width))
  }, [documentPages, scrollerBox])
  /** A zoom that keeps the reading place: the same spot of the same page stays at the top of the view. */
  const readingPlace = useRef<{ index: number; ratio: number } | null>(null)
  const zoomKeepingPlace = useCallback((next: number) => {
    const scroller = scrollerBox(), index = visiblePageIndex(), page = pageElement(index)
    if (scroller && page) {
      const view = scroller.getBoundingClientRect(), box = page.getBoundingClientRect()
      readingPlace.current = { index, ratio: (view.top - box.top) / box.height }
    }
    setZoom(next)
  }, [pageElement, scrollerBox, visiblePageIndex])
  useLayoutEffect(() => {
    const place = readingPlace.current
    readingPlace.current = null
    const scroller = scrollerBox(), page = place && pageElement(place.index)
    if (!place || !scroller || !page) return
    const view = scroller.getBoundingClientRect(), box = page.getBoundingClientRect()
    scroller.scrollTop += box.top + place.ratio * box.height - view.top
  }, [zoom, pageElement, scrollerBox])
  /** Opening the foil panel on a narrow desktop fits the page into the room left, unless it was zoomed in past the width on purpose; closing gives that zoom back. */
  const panelFit = useRef<{ from: number; to: number } | null>(null)
  const fitForPanel = useCallback((open: boolean) => {
    const fitted = panelFit.current
    panelFit.current = null
    if (!open) {
      if (fitted && fitted.to === zoom) zoomKeepingPlace(fitted.from)
      return
    }
    const panel = document.querySelector<HTMLElement>('.editor-body > .foil-panel'), fits = widthZoom()
    if (!panel?.parentElement || fits === null || (fits < zoom && zoom > 1)) return
    // Below 1024 px the page rail gives its room to the open panel (app.css).
    const rail = panel.parentElement.querySelector<HTMLElement>(':scope > .page-rail')
    const railRoom = rail && window.matchMedia(RAIL_YIELDS).matches ? rail.offsetWidth : 0
    const next = widthZoom(parseFloat(getComputedStyle(panel.parentElement).getPropertyValue('--foil-panel-w')) - panel.offsetWidth - railRoom)
    if (next === null || next >= zoom) return
    panelFit.current = { from: zoom, to: next }
    zoomKeepingPlace(next)
  }, [widthZoom, zoom, zoomKeepingPlace])
  const fitWidth = useCallback(() => {
    const next = widthZoom()
    zoomFit.current = WIDTH
    if (next) setZoom(next)
  }, [widthZoom])
  // A newly opened document that is wider than the screen (phones) starts fitted to its width.
  // The same document loaded again (text taken over, pages edited) keeps its fit: it may land while a refit for a new width is pending.
  const fittedPdf = useRef<{ pdf: unknown; draftId: string | null }>({ pdf: null, draftId: null })
  useLayoutEffect(() => {
    if (!pdf) fittedPdf.current = { pdf: null, draftId: null }
    if (!pdf || !documentPages?.length || fittedPdf.current.pdf === pdf) return
    const next = widthZoom()
    if (next === null) return
    const loaded = activeDraftId !== null && fittedPdf.current.draftId === activeDraftId ? 'same' : 'new'
    fittedPdf.current = { pdf, draftId: activeDraftId }
    const opened = zoomForLoadedPdf(loaded, zoomFit.current, zoomRef.current, next)
    zoomFit.current = opened.fit
    // Measured from the laid-out scroller, before the first page paints at the wrong size.
    setZoom(opened.zoom)
  }, [activeDraftId, documentPages, pdf, widthZoom])

  // Crossing the phone width fits the page again: narrower only shrinks, wider undoes a phone fit.
  useEffect(() => {
    const phone = window.matchMedia(`(max-width: ${PHONE_WIDTH}px)`)
    let frame = 0
    const change = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const next = widthZoom()
        if (next !== null && zoomFit.current.kind === 'free') setZoom(current => phone.matches ? Math.min(current, next) : current < 1 ? Math.min(1, next) : current)
      })
    }
    phone.addEventListener('change', change)
    return () => { phone.removeEventListener('change', change); cancelAnimationFrame(frame) }
  }, [widthZoom])

  // A fitted page is fitted again when its room changes (window, panel, rail), in „Text ändern“ too; a zoom set by hand stays (T23.6).
  const refit = useRef(() => {})
  const sourceRefit = useRef<((pageFit: (before: number) => number) => boolean) | null>(null)
  useLayoutEffect(() => {
    refit.current = () => {
      if (pageManagerOpen || tableOpen) return
      // A paragraph zoomed in „Text ändern“ stays zoomed, fitted to the new width (T26.14).
      if (sourceTextOpen && sourceRefit.current?.(before => zoomAfterResize(zoomFit.current, before, widthZoom()))) return
      const next = zoomAfterResize(zoomFit.current, zoom, widthZoom())
      if (next !== zoom) zoomKeepingPlace(next)
    }
  })
  // Keyed to whether a document is open, not to its PDF: a changed PDF arriving mid-resize must not drop the pending refit.
  const documentShown = !!pdf
  useEffect(() => {
    const workspace = workspaceRef.current
    if (!workspace || !documentShown) return
    let timer = 0, width = workspace.clientWidth
    // Settles first: the panel glides in width, and every zoom step renders the pages again.
    const observer = new ResizeObserver(() => {
      if (workspace.clientWidth === width) return
      width = workspace.clientWidth
      clearTimeout(timer)
      timer = window.setTimeout(() => refit.current(), 160)
    })
    observer.observe(workspace)
    return () => { observer.disconnect(); clearTimeout(timer) }
  }, [documentShown])


  const onSearchJump = useCallback(
    (hit: SearchHit) => {
      const scroller = scrollerBox()
      const page = pageElement(hit.pageIndex)
      if (!scroller || !page || !hit.polygons[0]?.length) return
      const panel = workspaceRef.current?.querySelector<HTMLElement>('.search-window')?.getBoundingClientRect()
      const distance = scrollToPoint(polygonCenter(hit.polygons[0]), page.getBoundingClientRect(), scroller.getBoundingClientRect(), zoom,
        { width: scroller.clientWidth, height: scroller.clientHeight }, panel)
      scroller.scrollTo({ left: scroller.scrollLeft + distance.left, top: scroller.scrollTop + distance.top })
    },
    [pageElement, scrollerBox, zoom],
  )

  // Before the first frame where possible: back from Text ändern the page stands where that view left it (T26.9).
  useLayoutEffect(() => {
    const index = views.returnPage, handed = views.handedTop
    if (index === null || pageManagerOpen || sourceTextOpen || tableOpen || pageBusy || !pdf) return
    let frame = 0, tries = 0
    // Page boxes get their size once the page geometry is known: retry briefly.
    const scroll = () => {
      const scroller = scrollerBox()
      const page = pageElement(index)
      if (scroller && page && page.offsetHeight > 0) {
        const top = page.getBoundingClientRect().top
        scrollSteadily(scroller, handed.kind === 'at'
          ? placePageTop(handed.top, top, { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight }).top
          : scroller.scrollTop + top - scroller.getBoundingClientRect().top - 12)
        views.returned()
        if (tries++ < 3) frame = requestAnimationFrame(scroll)
        else return
      } else if (tries++ < 30) frame = requestAnimationFrame(scroll)
    }
    scroll()
    return () => cancelAnimationFrame(frame)
  }, [pageElement, pageManagerOpen, scrollerBox, sourceTextOpen, tableOpen, pageBusy, pdf, views])

  const jumpToIssue = useCallback((issue: TextIssue) => {
    setExportDialogOpen(false)
    views.showDocument()
    setTool('select')
    selectSingle(issue.overlayId)
    requestAnimationFrame(() => pageElement(issue.pageIndex)?.scrollIntoView({ block: 'center' }))
  }, [selectSingle, pageElement, views])
  /** From the foil list to the edit: selects what the page can select and brings its place into view. */
  const jumpToItem = useCallback((item: FoilItem, sourceLeft = false) => {
    if (item.target.type === 'draft') { sourceControls.current?.openDraft(item.target.key); return }
    if (sourceTextOpen && !sourceLeft) { void leaveSource().then(left => { if (left) afterSource.current?.jump(item) }); return }
    lift.land()
    const page = documentPages?.[item.pageIndex]
    if (!page) return
    const selectable = item.target.type === 'redaction' ? item.target.id
      : item.target.type === 'overlay' && item.target.ids.length === 1 ? item.target.ids[0] : null
    setTool(current => current === 'comment' && item.kind === 'comment' ? current : 'select')
    setPicker(null)
    // A drawing is chosen as a whole, like a press on one of its lines (T27.7).
    if (item.kind === 'ink' && item.target.type === 'overlay') { setPicking(NOT_PICKING); setSelection(selectIds(item.target.ids)) }
    else selectSingle(selectable)
    // The focus goes along to the object, so the arrow keys move it (T28.1); a comment opens its note, the phone's sheet keeps it.
    if (!isPhoneLayout() && item.kind !== 'comment') {
      if (item.kind === 'ink') focusWhenShown(() => pageElement(item.pageIndex)?.querySelector<HTMLElement>('.group-frame:not([hidden])') ?? null, { preventScroll: true })
      else if (selectable) focusObject(selectable)
    }
    const point = { x: item.at.x, y: pageSize(page).height - item.at.y }
    const scroll = (tries: number) => {
      const scroller = scrollerBox(), element = pageElement(item.pageIndex)
      if (!scroller || !element || !element.offsetHeight) {
        if (tries < 20) requestAnimationFrame(() => scroll(tries + 1))
        return
      }
      const distance = scrollToPoint(point, element.getBoundingClientRect(), scroller.getBoundingClientRect(), zoom,
        { width: scroller.clientWidth, height: scroller.clientHeight })
      scroller.scrollTo({ left: scroller.scrollLeft + distance.left, top: scroller.scrollTop + distance.top })
    }
    requestAnimationFrame(() => scroll(0))
  }, [selectSingle, documentPages, leaveSource, lift, pageElement, scrollerBox, sourceTextOpen, zoom])
  useLayoutEffect(() => { afterSource.current = { command: (command, via) => runCommand(command, via, true), jump: item => jumpToItem(item, true) } })
  /** „Als Textfeld darüberlegen“ from Text ändern: the new textbox, selected in the document. */
  const laidOver = useCallback((id: string) => { views.closeMain(); setPicker(null); setTool('select'); selectSingle(id) }, [selectSingle, views])
  /** „Kommentar #2 zeigen“ from Text ändern (which has ended): the edit selected in the document, a comment with its note open and its pin focused. */
  const showEdit = useCallback((id: string) => {
    const item = foil.find(entry => entry.target.type === 'redaction' ? entry.target.id === id : entry.target.type === 'overlay' && entry.target.ids.includes(id))
    if (!item) return
    afterSource.current?.jump(item)
    if (item.kind !== 'comment') return
    // The pin comes with its page, which waits for the PDF worker after the view switch.
    focusWhenShown(() => document.querySelector<HTMLElement>(`.pages .comment-pin[data-comment-id="${CSS.escape(id)}"]`), { preventScroll: true })
  }, [foil])
  /** A page Text ändern cannot change: continue with the text tool on it. */
  const textToolOn = useCallback((pageIndex: number) => {
    views.closeMain(); setPicker(null); selectSingle(null); setTool('text')
    requestAnimationFrame(() => pageElement(pageIndex)?.scrollIntoView({ block: 'start' }))
  }, [selectSingle, pageElement, views])
  const removeLabel = useCallback((item: FoilItem): string | null => {
    if (item.kind === 'comment') return `Kommentar ${item.number} löschen`
    // „Zeichnung löschen“ is the drawing bar's button for all drawings; the panel removes this one (T28.3).
    if (item.kind === 'ink') return 'Diese Zeichnung löschen'
    if (item.target.type === 'overlay' || item.target.type === 'redaction') return `${item.title} löschen`
    return null
  }, [])
  const removeItem = useCallback((item: FoilItem) => {
    if (lift.state.kind !== 'laid') return
    if (item.target.type === 'redaction') {
      const id = item.target.id
      store.dispatch(replaceRedactions(store.state, (store.state.redactions ?? []).filter(mark => mark.id !== id)))
    } else if (item.target.type === 'overlay') {
      const ids = new Set(item.target.ids), before = store.state.overlays
      const single = ids.size === 1 ? before.find(overlay => ids.has(overlay.id)) : undefined
      store.dispatch(single ? removeOverlay(single) : replaceOverlays(before, before.filter(overlay => !ids.has(overlay.id))))
    } else return
    selectSingle(current => current && (item.target.type === 'redaction' ? item.target.id === current : item.target.type === 'overlay' && item.target.ids.includes(current)) ? null : current)
  }, [selectSingle, lift, store])
  const toggleFoil = useCallback((open: boolean) => {
    setFoilChoice({ open, phone: isPhoneLayout() })
    if (!isPhoneLayout()) fitForPanel(open)
    if (window.innerWidth > PHONE_WIDTH) saveFoilPanel(browserStorage(), open)
    // A phone sheet takes the focus while open and gives it back to its counter.
    else requestAnimationFrame(() => (open ? document.querySelector<HTMLElement>('.foil-panel .foil-collapse') : foilButtonRef.current)?.focus())
  }, [fitForPanel])
  const toggleLift = useCallback(() => {
    if (lift.state.kind !== 'laid') { lift.land(); return }
    selectSingle(null)
    setTool('select')
    setPicker(null)
    window.getSelection()?.removeAllRanges()
    lift.lift(store.state.pages, session.original)
    // A phone sheet would hide the original and the way back (T25.4): it closes. On every width the banner takes the focus (T26.13).
    if (phoneLayout && foilOpen) setFoilChoice({ open: false, phone: true })
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.lift-banner:not(.signature-ready) button')?.focus())
  }, [selectSingle, foilOpen, lift, phoneLayout, session, store])
  /** „Folie wieder auflegen“ in the banner: the banner goes, the focus goes back to the foil's switch or counter. */
  const landFromBanner = useCallback(() => {
    lift.land()
    focusLiftAgain(foilButtonRef.current)
  }, [lift])
  useEffect(() => { if (!pdf) lift.reset() }, [lift, pdf])
  useEffect(() => () => lift.reset(), [lift])
  /** Text from search or a selection becomes pending areas: one command, nothing applied yet. */
  const textRedactLock = toolsLock ?? (redactionBusy ? 'Die Schwärzung wird gerade angewendet.' : null)
  const markText = useCallback((targets: RedactionTarget[]) => {
    const added = redactionMarks(store.state.redactions ?? [], targets, redactionFill)
    if (added.length) store.dispatch(replaceRedactions(store.state, [...(store.state.redactions ?? []), ...added]))
    return added
  }, [store, redactionFill])
  const addTextRedactions = useCallback((targets: RedactionTarget[]) => markText(targets).length, [markText])
  /** The selected text, page by page; undefined without a selection. Resolves to nothing when the pages changed meanwhile. */
  const selectedTargets = useCallback((): Promise<RedactionTarget[] | null> | undefined => {
    const selection = window.getSelection(), pages = store.state.pages
    if (!pdf || !pages || !selection?.rangeCount || selection.isCollapsed) return
    const chosen = selectedTextParts(selection.getRangeAt(0), document)
    return Promise.all(chosen.map(async ({ pageIndex, parts }) => {
      const text = await loadText(pageIndex)
      return { pageId: pages[pageIndex].id, size: text.size, polygons: selectionPolygons(text.fragments, parts), glyphs: text.glyphs }
    })).then(targets => store.state.pages === pages ? targets : null)
  }, [pdf, store, loadText])
  /** What was made from a selection is chosen together, as far as it lies on its first page; the focus moves on to the first. */
  const chooseMade = useCallback((made: readonly { id: string; pageId: string }[], attribute: string) => {
    if (!made[0]) return
    setSelection(selectIds(made.filter(item => item.pageId === made[0].pageId).map(item => item.id)))
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[${attribute}="${made[0].id}"]`)?.focus({ preventScroll: true }))
  }, [])
  const redactSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const marks = markText(targets), added = marks.length
      window.getSelection()?.removeAllRanges()
      // The button goes with the selection: the areas are chosen, so a fill reaches all of them.
      chooseMade(marks, 'data-redaction-id')
      setNotice(added
        ? `${added} ${added === 1 ? 'Bereich' : 'Bereiche'} zum Schwärzen vorgemerkt. Angewendet wird erst über „Schwärzung anwenden …“.`
        : 'Die Auswahl ist schon zum Schwärzen vorgemerkt.')
    }).catch(() => setError('Die Auswahl ließ sich nicht vormerken. Bitte einen Bereich aufziehen.'))
  }, [markText, selectedTargets, chooseMade])
  /** „Markieren“ at a selection: one Textmarker per selected line, as one command. */
  const markSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const markers = targets.flatMap(target => bandMarkers(selectionBands(target.polygons), target.pageId, target.size.height, markerStyle))
      window.getSelection()?.removeAllRanges()
      if (!markers.length) return
      store.dispatch(replaceOverlays(store.state.overlays, [...store.state.overlays, ...markers]))
      chooseMade(markers, 'data-shape-id')
    }).catch(() => setError('Die Auswahl ließ sich nicht markieren. Bitte mit dem Textmarker darüberziehen.'))
  }, [selectedTargets, chooseMade, markerStyle, store])
  /** „Zeile/Wort ganz abdecken“: every area that cuts text grows over its lines and words, as one command. Resolves to how many grew. */
  const coverCutLines = useCallback(() => {
    const marks = store.state.redactions ?? [], pages = store.state.pages ?? []
    const pageIds = [...new Set(marks.map(mark => mark.pageId))]
    return Promise.all(pageIds.map(async id => [id, await loadText(pages.findIndex(page => page.id === id))] as const)).then(texts => {
      if (store.state.redactions !== marks) return 0
      const next = coverLines(marks, new Map<string, PageText>(texts)), grown = marks.filter(mark => !next.includes(mark)).length
      if (grown) store.dispatch(replaceRedactions(store.state, next))
      return grown
    }).catch(() => { setError('Der Text der Seite ließ sich nicht lesen. Bitte den Bereich von Hand über die ganzen Wörter ziehen.'); return 0 })
  }, [loadText, store])
  // From the export: undo the redaction just applied, wait for the view of the restored pages, then cover the cut words in one more step.
  const [repair, setRepair] = useState<RedactionRepair>({ step: 'idle' })
  const repairRedaction = useCallback(() => {
    if (store.undoLabel !== APPLY_REDACTION) return
    setExportDialogOpen(false)
    store.undo()
    setRepair({ step: 'waiting' })
  }, [store])
  useEffect(() => {
    if (repair.step !== 'waiting' || pageBusy || !pdf) return
    let cancelled = false
    void coverCutLines().then(grown => {
      if (cancelled) return
      setRepair({ step: 'covered', marks: store.state.redactions ?? [], grown })
      requestAnimationFrame(() => document.querySelector<HTMLElement>('.redaction-primary')?.focus())
    })
    return () => { cancelled = true }
  }, [repair, pageBusy, pdf, coverCutLines, store])
  const repairNotice = repair.step === 'covered' && repair.marks === redactions ? repairSentence(repair.grown) : undefined
  const onApplyRedactions = async () => {
    const draft=session.draft, result=publishable(redactionRunState, store.getVersion())
    if(!draft||!result||redactionBusy||pageBusy)return
    setRedactionConfirming(false)
    setError(null)
    const task=session.begin('redacting')
    try {
      // Measured before the text is gone: the export check later names the areas that cut text.
      const marks=store.state.redactions??[],measured=await measureMarks(marks,store.state.pages??[],loadText),cutByPage=new Map<string,number>()
      for(const mark of marks){const text=measured.get(mark.id);if(text?.kind==='measured')cutByPage.set(mark.pageId,(cutByPage.get(mark.pageId)??0)+(text.cover==='partial'?1:0))}
      for(const mark of marks)if(measured.get(mark.id)?.kind!=='measured')cutByPage.delete(mark.pageId)
      if(!task.sameState())throw new Error('Der Stand hat sich geändert. Schwärzung bitte erneut prüfen und anwenden.')
      // The old pages stay on screen, pale, until the rebuilt ones are ready; state and view change in one step.
      await session.applyWithView(applyRedactionResult(store.state,result,cutByPage),task.sameState)
      selectSingle(result.newText[0]?.id??null);setTool(result.newText.length?'text':'select')
    } catch(problem) {if(session.draft===draft)setError(problem instanceof Error?plainProblem(problem.message,'Es wurde nichts geschwärzt.').text:'Die Schwärzung konnte nicht angewendet werden. Der Stand bleibt unverändert.')}
    finally {task.finish()}
  }

  const visibleSave = manualSave?.draftId === activeDraftId &&
    (manualSave.status !== 'saved' || manualSave.version === store.getVersion()) ? manualSave : null
  const lastSavedAt = drafts.find(draft => draft.id === activeDraftId)?.updatedAt
  const savedTime = lastSavedAt === undefined ? null : saveTime(lastSavedAt)
  const saveLine = saveStatus({ manual: visibleSave?.status ?? null, auto: autoSaveFor(autoSave, activeDraftId), time: savedTime })

  const documentView = !pageManagerOpen && !sourceTextOpen && !tableOpen
  const widestPage = documentPages?.length ? Math.max(...documentPages.map(page => pageSize(page).width)) * zoom : 0
  useLayoutEffect(() => {
    setSourceScroller(sourceTextOpen ? workspaceRef.current?.querySelector<HTMLElement>('.source-scroller') ?? null : null)
  }, [sourceTextOpen, activeDraftId])
  const pageShift = usePageShift(workspaceRef, documentView ? pagesElement : sourceScroller, widestPage, (sourceTextOpen || (documentView && !pageBusy)) && !phoneLayout)
  const touchNotes = window.matchMedia('(pointer: coarse), (max-width: 640px)').matches
  const notesOf = (page: { width: number; height: number }, id: string) => notePlace({ width: page.width * zoom, height: page.height * zoom },
    centeredGutter(pagesWidth, page.width * zoom) - pageShift, notesPerPage.get(id) ?? 0, touchNotes)
  const labelsOf = (page: { width: number; height: number }) => pageMargin(page.width * zoom, centeredGutter(pagesWidth, page.width * zoom) - pageShift)
  const pageCount = documentPages?.length ?? pdf?.pageCount ?? 0
  // On a touch phone there are no keys to learn; the overview stays reachable with „?“ from a keyboard.
  const showsKeys = keysAtHand
  const highlightToggle = documentView && !pageBusy && nativeWidgets.length > 0
  const fileItems: FileMenuItem[] = [
    { label: 'PDF öffnen …', onSelect: () => fileInputRef.current?.click() },
    { label: 'Entwürfe …', onSelect: () => {}, drafts: true },
    { label: visibleSave?.status === 'saving' ? 'Entwurf wird gespeichert …' : 'Entwurf jetzt speichern', onSelect: () => void onManualSave(), disabled: visibleSave?.status === 'saving',
      detail: 'Geschieht auch automatisch und bleibt auf diesem Gerät. Die PDF-Datei entsteht erst beim Exportieren.', ...(showsKeys ? { keys: { shown: 'Strg+S', aria: 'Control+S' } } : {}) },
    { label: 'Seiten verwalten', checked: pageManagerOpen, lock: lock('managePages'),
      onSelect: () => { views.togglePages(visiblePageIndex()); selectSingle(null); setPendingPageChange(null); setPicker(null) } },
    { label: 'Dokumentinfo …', lock: lock('documentDialog'), onSelect: () => views.openDialog('info', visiblePageIndex()) },
    { label: 'Seitenzahlen, Kopf- und Fußzeile …', lock: lock('documentDialog'), onSelect: () => views.openDialog('labels', visiblePageIndex()) },
    ...(showsKeys ? [{ label: 'Tastenkürzel …', onSelect: () => setShortcutsOpen(true) }] : []),
    // Phones (T28.6): no row of its own over the tabs, so at most two bars stand at the bottom with form fields too.
    ...(highlightToggle && phoneLayout ? [{ label: 'Felder hervorheben', checked: highlightFields, detail: 'Füllbare Felder des PDFs farbig hinterlegen',
      lock: lock('highlightFields'), onSelect: () => setHighlightFields(on => !on) }] : []),
  ]
  const barDocument: BarDocument | null = pdf ? {
    fileName: pdf.fileName,
    pageCount,
    pagesOpen: pageManagerOpen,
    fileItems,
    active: sourceTextOpen ? 'sourceText' : tableOpen ? 'table' : commandForTool(tool),
    recent: recentTool,
    commandLock,
    sourceTextNote: sourceTextOpen ? '' : documentPages?.[currentPage]?.redacted
      ? pageMark(documentPages[currentPage], undefined, 'edit', currentPage + 1)!.text
      : textLockNote(textLocks.get(documentPages?.[currentPage]?.id ?? ''), currentPage + 1),
    onCommand: command => runCommand(command, 'pointer'),
    onBackToDocument: () => { views.togglePages(visiblePageIndex()); selectSingle(null); setPendingPageChange(null) },
    backLock: lock('leavePages'),
    picker,
    onPicker: setPicker,
    symbol,
    onSymbol: next => { setSymbol(next); selectSingle(null); setTool('symbol') },
    onStamp: chosen => { selectSingle(null); setStamp(chosen); setTool('stamp') },
    search: {
      open: searchOpen, lock: lock('search'),
      onToggle: () => {
        if (sourceTextOpen) { void leaveSource().then(left => { if (left) views.openSearch(views.viewedPage) }); return }
        views.toggleSearch(visiblePageIndex()); selectSingle(null)
      },
    },
    zoom: { value: zoom, visible: documentView || sourceTextOpen, onOut: () => { zoomFit.current = FREE; setZoom(z => zoomOut(z)) }, onIn: () => { zoomFit.current = FREE; setZoom(z => zoomIn(z)) }, onFit: fitWidth },
    history: {
      undoDisabled: !undoStep,
      redoDisabled: !redoStep,
      lock: lock('history'),
      onUndo: () => { if (undoStep === 'draft') sourceHistory?.undo(); else if (undoStep === 'document') store.undo() },
      onRedo: () => { if (redoStep === 'draft') sourceHistory?.redo(); else if (redoStep === 'document') store.redo() },
    },
    exportLock: lock('export'),
    // Lifted, the way back („Folie wieder auflegen“) is the main action; the export holds the foil the person cannot see right now.
    exportQuiet: lifted,
    onExport: () => setExportDialogOpen(true),
    phone: phoneLayout,
    foil: { count: foil.length + (sourceTextOpen ? sourceDrafts.length : 0), open: foilOpen, onToggle: () => toggleFoil(!foilOpen) },
    singleKeys: singleKeys.on,
    sign: {
      saved: signatureMemory.saved,
      menuOpen: signFlow === 'menu',
      onMenuClose: restore => {
        setSignFlow('idle')
        if (restore) requestAnimationFrame(() => document.querySelector<HTMLElement>('.toolbar [data-command="sign"]')?.focus())
      },
      onSetSaved: () => {
        if (!signatureMemory.saved) return
        armSignature(signatureMemory.saved)
        // The menu is gone: back on „Unterschreiben“, where Enter sets the signature.
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.toolbar [data-command="sign"]')?.focus())
      },
      onNew: () => setSignFlow('pad'),
      onDelete: () => void deleteSavedSignature(),
    },
    onHelp: () => openHelp(null),
  } : null

  const foilShown = (documentView && !pageBusy) || (!!pdf && sourceTextOpen)
  /** Skip links for long documents: every page is a stop, so the panel and the status line would come far behind. */
  const skipTo = (selectors: string[]) => (event: MouseEvent) => {
    event.preventDefault()
    const target = selectors.map(selector => document.querySelector<HTMLElement>(selector)).find(element => element && element.getClientRects().length > 0)
    target?.focus()
    target?.scrollIntoView({ block: 'nearest' })
  }

  /** The save line and its „Details“: in the footer, on phones under the file name in the head (T26.10). */
  const lineText = saveLine.text && (phoneLayout ? <PhoneSaveText line={saveLine} /> : <SaveText text={saveLine.text} />)
  const saveStatusLine = pdf && <>
    <p id="draft-save-status" className="draft-save-status" tabIndex={-1} data-problem={saveLine.problem ? '' : undefined}>
      {/* Phones below 384 px show this icon in place of the word (app.css), so there it carries the word (T28.6). */}
      <Icon name={saveLine.problem ? 'warning' : phoneLayout && saveLine.at ? 'check' : saveLine.icon} size={16} className="status-icon"
        word={phoneLayout && !saveLine.problem ? saveLine.brief ?? undefined : undefined} />
      {/* Every edit saves again: plain automatic saves are not announced, a failure is said once. */}
      <span role="status">{saveLine.text && (saveLine.quiet ? <span aria-live="off">{lineText}</span> : lineText)}</span>
      <span role="alert">{saveLine.problem}</span>
      {saveLine.problem && <button type="button" className="save-retry" onClick={() => void onManualSave()}>Erneut versuchen</button>}
    </p>
    <details className="save-details">
      <summary data-tip="Wo deine Entwürfe liegen"><span className="save-details-label">Details</span><Icon name="chevron-up" size={16} /><Icon name="info" size={18} className="save-details-info" /></summary>
      <p>{phoneLayout && saveLine.at && <span className="save-details-time">Zuletzt gespeichert: {saveLine.at}. </span>}Entwürfe liegen unverschlüsselt im Browser dieses Geräts, auch wenn das Original-PDF ein Passwort hat. Wer dieses Gerätekonto nutzt, kann sie öffnen.
        {/* Phones: the note stands under the head, the link with it (in the head row it lay over the file name). */}
        {phoneLayout && <span className="save-details-more"><HelpLink topic="datenschutz" /></span>}</p>
      {!phoneLayout && <HelpLink topic="datenschutz" />}
    </details>
  </>

  const helpOpen = help.kind === 'open'
  const helpPanel = helpOpen && <HelpPanel open={help} singleKeys={singleKeys.on} onClose={closeHelp} onShortcuts={() => setShortcutsOpen(true)} />

  return (
    <OpenHelpContext.Provider value={openHelp}>
    <div className="app" onDragOverCapture={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy'}}}
      onDropCapture={event=>{
        const files=Array.from(event.dataTransfer.files)
        if(!files.length)return
        if(exportDialogOpen){event.preventDefault();event.stopPropagation();return}
        const pdfFiles=files.filter(file=>file.type==='application/pdf'||/\.pdf$/i.test(file.name))
        if(!pdfFiles.length && (event.target as HTMLElement).closest('.page') && files.every(file=>/^image\/(png|jpeg)$/.test(file.type)))return
        event.preventDefault();event.stopPropagation()
        if(busy||pageBusy||cropActive)return
        if(files.length!==1||pdfFiles.length!==1){setError('Bitte genau eine PDF-Datei zum Öffnen ziehen. Bilder auf einer Dokumentseite ablegen.');return}
        void onOpenFile(pdfFiles[0])
      }} onChange={event => {
      if ((event.target as HTMLElement).closest('.export-dialog')) return
      noteInput()
    }}>
      {pdf && <div className="skip-links" inert={exportDialogOpen || busy}>
        {/* On phones the panel is a sheet: the link goes to its counter. */}
        {foilShown && <a href="#foil-panel" onClick={skipTo(['#foil-title', '.foil-panel .foil-expand', '.view-dock .bar-foil'])}>Zum Folien-Panel springen</a>}
        <a href="#draft-save-status" onClick={skipTo(['#draft-save-status'])}>Zur Statuszeile springen</a>
      </div>}
      <TopBar inert={exportDialogOpen || busy} document={barDocument} help={{ open: helpOpen, onOpen: () => { if (helpOpen) closeHelp(); else openHelp(null) } }} searchButtonRef={searchButtonRef} foilButtonRef={foilButtonRef}
        saveStatus={phoneLayout ? saveStatusLine : undefined}
        drafts={{
          drafts, activeDraftId, loadingDraftId, error: draftsError, onMenuOpen: onDraftsMenuOpen,
          onOpenDraft: id => void onOpenDraft(id), onDeleteDraft, onNewPdf: () => fileInputRef.current?.click(),
        }}
        inputs={<>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/pdf"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void onOpenFile(file)
            }}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg"
            className="visually-hidden"
            tabIndex={-1}
            aria-hidden="true"
            onChange={(event) => {
              const file = event.target.files?.[0]
              event.target.value = ''
              if (file) void onImportImage(file)
            }}
          />
        </>}
      />
      {pdf&&!pageManagerOpen&&!lifted&&(tool==='redact'||redactions.length>0)&&<RedactionBar marks={redactions} fill={chosenMarks[0]?.fill??redactionFill} onFill={fill=>{setRedactionFill(fill);if(chosenMarks.some(m=>m.fill!==fill))store.dispatch(replaceRedactions(store.state,redactions.map(m=>chosenMarks.includes(m)?{...m,fill}:m)))}} selected={chosenMarks.length>0} onRemove={()=>{store.dispatch(replaceRedactions(store.state,redactions.filter(m=>!chosenMarks.includes(m))));selectSingle(null)}} onClear={()=>{store.dispatch(replaceRedactions(store.state,[]));selectSingle(null);setTool('select')}} onApply={()=>void onApplyRedactions()} busy={redactionBusy||pageBusy} confirming={redactionConfirming} onConfirming={setRedactionConfirming} run={redactionRunState} plan={redactionPlan} impact={redactionLines} cut={cutAreas} cutKind={cutKind} onCoverLines={() => void coverCutLines()} notice={repairNotice}/>}
      {redactionBusy&&<p role="status" className="redaction-notice">Schwärzung wird angewendet …</p>}
      {pdf && error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {pdf && signatureMemory.state.kind === 'failed' && signatureMemory.state.action !== 'load' && (
        <p role="alert" className="error signature-memory-problem">
          {signatureMemory.state.message}
          <button type="button" onClick={() => signatureMemory.acknowledge()}>Verstanden</button>
        </p>
      )}
      {signedDocument === originalBytes && originalBytes && <p role="status" className="hint">Dieses PDF ist digital signiert. Jede Änderung macht die Signatur ungültig.</p>}
      {sizeWarning && !error && (
        <p role="status" className="hint">
          <Icon name="warning" size={18} className="status-icon" />Große Datei (über 50 MB) – automatisches Speichern und Exportieren können träge werden.
        </p>
      )}
      {pdf && openingFile && <p role="status" className="hint">PDF wird geöffnet …</p>}
      <p className="visually-hidden" role="status">{notice}</p>
      <p className="visually-hidden selection-announcement" aria-live="polite">{announced}</p>
      {keyHint.region}
      {pdf && <ToolSwitchNote hint={toolHint} onUndo={undoToolKey} />}
      {pdf && <LockNote shown={lockNoteShown} onMore={() => { closeLockNote(); openHelp('text-aendern') }} onClose={closeLockNote} />}
      <TooltipLayer />
      {!pdf && <div className="start-body">
        <StartPage drafts={drafts} draftsLoaded={draftsLoaded} draftsError={draftsError} loadingDraftId={loadingDraftId}
          openingFile={openingFile} problem={error} notice={notice} focusRecent={focusRecent} onOpenPdf={() => fileInputRef.current?.click()}
          onOpenDraft={id => void onOpenDraft(id)} onDeleteDraft={onDeleteDraft} />
        {helpPanel}
      </div>}
      {pdf && <div className="editor-body">
      {pdf && documentView && !pageBusy && pageCount > 0 && <PageRail pdf={pdf} pageCount={pageCount} current={Math.min(currentPage, pageCount - 1)}
        sizes={documentPages?.map(page => pageSize(page)) ?? null} onJump={jumpToPage} notes={railNotes} />}
      {pdf && sourceTextOpen && pageCount > 0 && <PageRail pdf={pdf} pageCount={pageCount} current={Math.min(sourcePage, pageCount - 1)}
        sizes={documentPages?.map(page => pageSize(page)) ?? null} onJump={index => sourceControls.current?.showPage(index)} notes={railNotes} />}
      <div className="workspace" ref={workspaceRef} inert={exportDialogOpen || busy}>
        {pdf && searchOpen && !pageManagerOpen && !pageBusy && <SearchWindow pdf={pdf} overlays={overlays} pages={documentPages ?? []} onClose={closeSearch} onHits={onSearchHits} onJump={onSearchJump}
          marks={redactions} redactLock={textRedactLock} onRedact={addTextRedactions}/>}
        {pdf && pageManagerOpen && originalBytes && <PagesManager nativeWidgets={nativeWidgets} key={activeDraftId} pdf={pdf} store={store} original={originalBytes} snapshot={takeSnapshot} busy={pageBusy} onPendingChange={setPendingPageChange} initialPage={views.viewedPage} onPage={onViewedPage} />}
        {pdf && sourceTextOpen && originalBytes && <SourceTextPanel key={activeDraftId} store={store} original={originalBytes} zoom={zoom} onZoom={setZoom} refit={sourceRefit} initialPage={views.viewedPage} initialTop={views.handedTop.kind === 'at' ? views.handedTop.top : undefined} onPage={onSourcePage} onClose={top => views.closeMain(top)} onHistory={setSourceHistory}
          confirm={askConfirm} onDrafts={setSourceDrafts} onControls={onSourceControls} onTextbox={laidOver} onTextTool={textToolOn} onShowEdit={showEdit} focusFirst={sourceByKey} />}
        {pdf && tableOpen && documentPages && <TablePanel key={activeDraftId} pdf={pdf} pages={documentPages} fileName={pdf.fileName} initialPage={views.viewedPage} onClose={() => views.closeMain()} />}
        {!pageManagerOpen && !sourceTextOpen && !tableOpen && <>
        {pageBusy && <p role="status" className="hint">Seitenansicht wird aktualisiert …</p>}
        {pdf && !pageBusy && (
          <DrawingToolbar workspaceRef={workspaceRef} tool={tool} color={strokeColor} width={strokeWidth}
            eraserRadius={eraserRadius} onColor={setStrokeColor} onWidth={setStrokeWidth} onEraserRadius={setEraserRadius}
            canClear={overlays.some(o => isStroke(o) || isMarker(o))}
            onClear={() => { if (store.state.overlays.some(o => isStroke(o) || isMarker(o))) store.dispatch(clearDrawing(store.state.overlays)) }} />
        )}
        {pdf && !pageBusy && shapeBarSubject && <ShapeToolbar
          key={activeDraftId} workspaceRef={workspaceRef} subject={shapeBarSubject} store={store} onSelect={selectSingle}
          onStyle={(kind, next) => { if (kind === 'marker') setMarkerStyle(next); else setShapeStyle(next) }} />}
        {formInfo?.pages === documentPages && !!formInfo?.unsupported.length && <p className="hint" role="status">Nicht unterstützte Formularfelder bleiben unverändert: {formInfo.unsupported.join(', ')}. Signaturen, XFA und PDF-JavaScript werden nicht ausgeführt oder neu erstellt.</p>}
        {tool === 'signature' && readySignature && !lifted && <div className="lift-banner signature-ready">
          <SignaturePreview signature={readySignature} height={24} />
          <span><span className="on-pointer">Klicke auf die Seite, wo die Unterschrift stehen soll.</span><span className="on-touch">Tippe auf die Seite, wo die Unterschrift stehen soll.</span>
            <small>Enter setzt sie in die Mitte der sichtbaren Seite.</small></span>
          <button type="button" onClick={() => setTool('select')}>Abbrechen</button>
        </div>}
        {lifted && <div className="lift-banner" role="status">
          <Icon name="eye" size={18} />
          <span>{lift.state.kind === 'lifting' ? 'Original wird geladen …' : 'Du siehst das Original. Bearbeiten ist aus.'}
            {lift.state.kind === 'lifted' && lift.state.problem && <small>{lift.state.problem}</small>}</span>
          <button type="button" onClick={landFromBanner}>Folie wieder auflegen</button>
        </div>}
        <div className="pages" ref={pagesRef} onScroll={onPagesScroll} data-rebuilding={redactionBusy || undefined} aria-busy={redactionBusy || undefined}>
        {pdf && !pageBusy &&
          (documentPages ?? Array.from({length:pdf.pageCount},(_,index)=>({id:String(index)}))).map((page,index) => {
            const notes = documentPages ? notesOf(pageSize(documentPages[index]), page.id) : undefined
            return (
            <VirtualPage
              key={`${activeDraftId}-${page.id}`}
              index={index}
              size={documentPages ? pageSize(documentPages[index]) : undefined}
              zoom={zoom}
              below={notes?.kind === 'strip' ? notes.height : 0}
              keepMounted={overlays.some(overlay => isSelected(selection, overlay.id) && overlay.pageId === page.id) || redactions.some(mark => isSelected(selection, mark.id) && mark.pageId === page.id)}
            >
            {foilPages.has(index) && <FoilGrip lifted={lifted} onLift={toggleLift} />}
            <PageView
              pdf={pdf}
              readOnly={lifted}
              lifted={lifted}
              original={lift.state.kind === 'lifted' && lift.state.original?.pageNumber.has(page.id)
                ? { pdf: lift.state.original.handle, pageNumber: lift.state.original.pageNumber.get(page.id)! } : undefined}
              onFoil={foilPages.has(index)}
              labelMargin={documentPages ? labelsOf(pageSize(documentPages[index])) : undefined}
              inkBounds={foil.flatMap(item => item.kind === 'ink' && item.pageIndex === index && item.bounds ? [item.bounds] : [])}
              searchHits={searchOpen?searchResult.hits.filter(hit=>hit.pageIndex===index):[]}
              activeSearchHit={searchOpen?searchResult.hits[searchResult.active]:undefined}
              redactionFill={redactionFill}
              nativeWidgets={nativeWidgets}
              highlightFields={highlightFields}
              onFormError={setError}
              pageIndex={index}
              pageId={page.id}
              zoom={zoom}
              tool={tool}
              symbol={symbol}
              strokeColor={strokeColor}
              strokeWidth={strokeWidth}
              eraserRadius={eraserRadius}
              shapeStyle={shapeStyle}
              markerStyle={markerStyle}
              overlays={overlays}
              store={store}
              selection={selection}
              onSelection={setSelection}
              picking={pickingPage === page.id}
              onPicking={setPicking}
              onSelect={selectSingle}
              onImageDrop={(file, pageIndex, point) => void onImportImage(file, pageIndex, point)}
              onPlaceStamp={placeStamp}
              onPlaceSignature={placeReadySignature}
              readySignature={tool === 'signature' ? readySignature : null}
              restingGhost={restingGhost?.index === index ? restingGhost.point : undefined}
              textStyle={textStyle}
              textSource={textSource}
              onTextStyle={takeTextStyle}
              commentNumbers={commentNumbers}
              notes={notes}
              placeHint={placeHint}
              onRedactSelection={textRedactLock ? undefined : redactSelection}
              onMarkSelection={toolsLock ? undefined : markSelection}
              loadText={loadText}
              areaText={areaText}
            />
            </VirtualPage>
          )})}
        </div>
        </>}
      </div>
      {/* The help takes the panel's place while it is open (T26.17); the panel keeps its state and comes back after. */}
      {helpPanel}
      {!helpOpen && documentView && !pageBusy && <TypedFoilPanel store={store} fields={fields} items={foil} open={foilOpen} onOpenChange={toggleFoil}
        chosenKeys={chosenFoil}
        lifted={lifted} onLift={toggleLift} onJump={jumpToItem} removeLabel={removeLabel} onRemove={removeItem} redacted={redactedItems} />}
      {!helpOpen && pdf && sourceTextOpen && <FoilPanel items={[...sourceDrafts, ...foil]} open={foilOpen} onOpenChange={toggleFoil} chosenKeys={NO_KEYS}
        lifted={false} onJump={jumpToItem} removeLabel={item => (item.target.type === 'draft' ? `Änderung verwerfen: ${item.detail}` : null)}
        onRemove={item => { if (item.target.type === 'draft') sourceControls.current?.discard(item.target.key) }} />}
      </div>}
      {pdf && (
        <footer className="app-footer">
          {!phoneLayout && saveStatusLine}
          {phoneLayout && <ViewControls doc={barDocument} foilButtonRef={foilButtonRef} inert={exportDialogOpen || busy} />}
          {highlightToggle && !phoneLayout && (
            <div className="drawing-footer" inert={exportDialogOpen || busy || lifted}>
              <label className="native-highlight-toggle">
                <input
                  type="checkbox"
                  checked={highlightFields}
                  onChange={(event) => setHighlightFields(event.target.checked)}
                />{' '}
                Felder hervorheben
              </label>
            </div>
          )}
          {phoneLayout && <ExportButton lock={lock('export')} quiet={lifted} onExport={() => setExportDialogOpen(true)} inert={exportDialogOpen || busy} />}
        </footer>
      )}
      {/* Phones: the tab bar sits at the bottom, so it comes after the page and the footer for the keyboard too. */}
      {/* Under the foil sheet's scrim the tabs rest (T25.4): a tap there lands on the scrim and closes the sheet. */}
      {pdf && phoneLayout && <div className="toolbar tab-dock" inert={exportDialogOpen || busy || foilOpen || helpOpen}><ToolTabs doc={barDocument} /></div>}
      {/* Phones: sheets dim the page; a tap there only closes them. */}
      {(pdf || helpOpen) && <div className="sheet-scrim" aria-hidden="true" onPointerDown={event => {
        event.preventDefault()
        if (window.innerWidth > PHONE_WIDTH) return
        if (helpOpen) closeHelp()
        else if (foilOpen) toggleFoil(false)
      }} />}
      {exportDialogOpen && <ExportDialog originalName={session.draft?.name ?? pdf?.fileName ?? 'Dokument.pdf'} change={exportChange(store.state, store.canUndo, session.draft?.asOpened)} summary={[redactedPagesSummary(documentPages ?? []), foilSummary(foil)].filter(Boolean).join(' · ')} notExported={sourceTextOpen ? openDraftsNote(sourceDrafts.length) : ''} confidential={isSecure(store.state)} redaction={redactionCheck(documentPages ?? [])} onRepairRedaction={store.undoLabel === APPLY_REDACTION ? repairRedaction : undefined} onCancel={()=>{setExportDialogOpen(false);requestAnimationFrame(()=>{ if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('.export-button')?.focus() })}} onCheck={checkExport} onJump={jumpToIssue} onPrepare={prepareExport} onDownload={downloadExport}/> }
      {documentDialog === 'info' && originalBytes && <DocumentInfoDialog original={originalBytes} edit={store.state.metadata} onApply={edit => store.dispatch(setMetadataCommand(store.state.metadata, edit))} onClose={() => views.closeDialog()} />}
      {documentDialog === 'labels' && pdf && <PageLabelsDialog pdf={pdf} store={store} onClose={() => views.closeDialog()} />}
      {documentDialog === 'ocr' && pdf && <OcrDialog pdf={pdf} store={store} initialPage={views.viewedPage} onClose={() => views.closeDialog()} />}
      {passwordRequest && <PasswordDialog key={passwordEpoch} request={passwordRequest} documentOpen={!!pdf}/>}
      {signFlow === 'pad' && pdf && <SignatureDialog
        loadProblem={signatureMemory.state.kind === 'failed' && signatureMemory.state.action === 'load' ? signatureMemory.state.message : null}
        onClose={() => setSignFlow('idle')}
        onSet={(signature, remember) => {
          if (remember) void signatureMemory.save(signature)
          armSignature(signature)
        }} />}
      {confirmRequest && <ConfirmDialog request={confirmRequest} />}
      {shortcutsOpen && <ShortcutsDialog setting={singleKeys} onSingleKeys={on => setSingleKeys(saveSingleKeys(browserStorage(), on))} onClose={() => setShortcutsOpen(false)} />}
    </div>
    </OpenHelpContext.Provider>
  )
}
