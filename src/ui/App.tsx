import { SourceTextPanel } from './SourceTextPanel'
import { SourceTextSession } from '../core/sourceText/session'
import { ExportDialog } from './ExportDialog'
import { useDeviceSave } from './useDeviceSave'
import { useExportFlow } from './useExportFlow'
import { ExportButton, ToolTabs, TopBar, ViewControls, type BarDocument } from './TopBar'
import type { FileMenuItem } from './FileMenu'
import { PageRail, type RailNote } from './PageRail'
import { textLockNote, useTextLocks, type TextLocks } from './useTextLocks'
import { pageMark } from './pageMarks'
import { resolveShortcut } from './shortcuts'
import { EditorMode, reasonOf, type ObjectArrival, TOOL_HINT_MS, type BarCommand, type CommandOutcome } from '../core/editorMode'
import { loadSingleKeys, saveSingleKeys, SINGLE_KEYS_KEY, type SingleKeySetting } from './shortcutPreference'
import { ShortcutsDialog } from './ShortcutsDialog'
import { HelpPanel, type HelpRequest } from './HelpPanel'
import { HelpLink } from './HelpLink'
import { OpenHelpContext } from './helpContext'
import type { HelpTopic } from '../core/help'
import { isPlaceableTool, textSpot, textSpotNotice } from '../core/keyboardPlacement'
import { toolAfterPlacing, type Made, type PlaceSettings, type PlaceSpot, type PlaceTool } from '../core/placing'
import { seenPin } from '../core/commentPins'
import { flushSync } from 'react-dom'
import { holdTextSelection, keepFocusOnPage, selectedTextEnd, type HeldSelection } from './objectFocus'
import { lockReason, type LockedAction, type PendingPageChange } from '../core/locks'
import { useLockHint } from './useLockHint'
import { ToolSwitchNote } from './ToolSwitchNote'
import { TooltipLayer } from './TooltipLayer'
import { browserStorage, loadRecentTool, saveRecentTool } from './recentTool'
import type { TextIssue } from '../core/pdf/preflight'
import { checkedSignature, outputSignature, sourcesKey } from '../core/pdf/signedSources'
import { setMetadataCommand } from '../core/pdf/metadata'
import { leaveFailure, openFailure } from '../core/pdf/openFailure'
import { LeaveFailedError } from '../core/documentSwitch'
import { PasswordDialog, type PasswordRequest } from './PasswordDialog'
import { SearchWindow } from './SearchWindow'
import { measureLine } from './measureLine'
import { SearchSession } from '../core/searchSession'
import { loadWholeWords, saveWholeWords } from './searchPreference'
import { loadWordKeep, saveWordKeep } from './wordKeepPreference'
import { SensitiveDialog } from './SensitiveDialog'
import type { SearchHit } from '../core/search'
import type { Redaction } from '../core/redactions'
import { PendingRedactions } from '../core/pendingRedactions'
import { PendingRedactionsContext } from './pendingRedactionsContext'
import { measuredBoxes, PageCarryContext, type PageCarry } from './carryDrag'
import { PageObjects, type ActionResult } from '../core/objectActions'
import { keyRouter, KEY_ORDER, useKeys } from './keyRouter'
import { keyOwner, reachesChosen, type KeyOwner } from '../core/keyOwner'
import { EDITABLE, focusFacts, pressOf } from './focusPlace'
import { prepareRedaction } from '../core/pdf/redactDocument'
import { browserRedactionEnv } from '../core/pdf/redactionEnv'
import { redactedPageItems, redactedPagesSummary, redactionCheck } from '../core/redactionImpact'
import { NO_TEXT as NO_DOCUMENT_TEXT, textOf } from '../core/textCache'
import { selectionPolygons, type RedactionTarget } from '../core/textRedaction'
import { bandMarkers, selectionBands } from '../core/textHighlight'
import { selectedTextParts } from './textSelection'
import { RedactionBar } from './RedactionBar'
import type { NativeWidget } from '../core/forms'
import { inspectNativeForms, needsNativeFormInspection } from '../core/pdf/acroForm'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent, type SetStateAction } from 'react'
import { clearDrawing } from '../core/commands'
import { EditorStore } from '../core/editorStore'
import { DocumentSession } from '../core/documentSession'
import { createId, isComment, isMarker, isShape, isSignature, isStroke, isTextbox, type ShapeOverlay, type StrokePoint } from '../core/model'
import { documentComments } from '../core/comments'
import { DEFAULT_TEXT_STYLE, newTextStyle, SURROUNDING, surroundingStyle, type TextSource, type TextStyle } from '../core/textboxes'
import { FoilGrip, FoilPanel, TypedFoilPanel } from './FoilPanel'
import { editHeights, foilItems, foilSummary, openDraftsNote, type FoilItem } from '../core/foil'
import { FoilLift, isLifted } from '../core/foilLift'
import { composePages } from '../core/pdf/pageOperations'
import { isSecure } from '../core/pdf/documentOutput'
import { exportChange } from '../core/exportName'
import { plainProblem } from '../core/plainProblem'
import { foilPanelOpen, initialFoilPanel, PHONE_WIDTH, saveFoilPanel, type FoilPanelChoice } from './foilPanelPreference'
import { isPhoneLayout, touchPins, useKeysAtHand, usePhoneLayout } from './device'

/** Where the page rail gives its room to the open foil panel (app.css). */
const RAIL_YIELDS = '(min-width: 641px) and (max-width: 1023px)'
/** Touch screens: nothing hovers, so nothing follows a pointer. */
const NO_HOVER = '(hover: none)'
import { DraftConflictError, DRAFT_SIZE_WARN_BYTES } from '../core/persistence/drafts'
import { loadPdf, type PdfHandle } from '../core/pdf/loadPdf'
import { OpeningStatus } from './OpeningStatus'
import { importImage } from '../core/images/importImage'
import { imageLanding, InOrder, pdfLanding, whenLanded } from '../core/images/arrivals'
import { fileUse, ObjectClipboard, pastedText, pasteSpot, PasteSteps, pdfGap, type PageAt } from '../core/clipboard'
import { PagesSession, type PagesOutcome, type PagesScreen } from '../core/pagesSession'
import { pagesPorts, saidOf } from './pagesFlow'
import { initialImageGeometry } from '../core/images/geometry'
import type { ShapeStyle } from '../core/shapes'
import { ShapeToolbar, type ShapeBarSubject } from './ShapeToolbar'
import { barItem, commandForTool, isShapeTool, SIGNATURE_INK } from './tools'
import { DocumentInfoDialog } from './DocumentInfoDialog'
import { PageLabelsDialog } from './PageLabelsDialog'
import { WatermarkDialog } from './WatermarkDialog'
import { OcrDialog } from './OcrDialog'
import { ScanDialog, type ScanDelivery, type ScanTarget } from './ScanDialog'
import { TablePanel } from './TablePanel'
import { DrawingToolbar } from './DrawingToolbar'
import { scrollSteadily, useSteadyContent } from './useSteadyContent'
import { PageView } from './PageView'
import { VirtualPage } from './VirtualPage'
import { withDevHooks } from './devHooks'
import { EditorViews } from '../core/editorViews'
import { placePageTop } from '../core/steadyScroll'
import { pageToText, pageView, polygonCenter, screenToPagePoint, visibleArea, visibleCenter, Viewport, type ParagraphRefit, type ScrollerMeasure } from '../core/viewport'
import { screenRectOf } from '../core/rects'
import { arrowStep } from '../core/overlayGesture'
import { PagesManager } from './PagesManager'
import { pageSize, type DocumentPage } from '../core/pages'
import { renderStampImage } from './stampImage'
import { focusIfLost, focusOn, goalElement } from './focusGoal'
import { documentReplaced } from './focusWhenShown'
import { focusGoalOf, type ActionVia, type FocusGoal } from '../core/focusGoal'
import { Icon } from './Icon'
import { FieldBanner } from './FieldView'
import { Latest } from './latest'
import { fieldsRefusal, type SignatureCheck } from '../core/formFields/fields'
import { useFieldSuggestions } from './useFieldSuggestions'
import type { FieldKind } from '../core/model'
import { StartPage } from './StartPage'
import { ConfirmDialog, type ConfirmQuestion, type ConfirmRequest } from './ConfirmDialog'
import { draftDetails, draftNames } from './draftLabels'
import { onDevice, onDeviceWords, saveStatus, type SaveStatusLine } from './saveStatus'
import { autoSaveFor } from '../core/persistence/autoSave'
import { manualFor } from '../core/persistence/deviceSave'
import { SignatureMemory } from '../core/signatureMemory'
import { broadcastSignatureSignal, vaultSignatureStorage } from '../core/persistence/signatureStore'
import { useVault } from './useVault'
import { useAppUpdate } from './useAppUpdate'
import { workOpen, workStand, type OpenWork } from '../core/pwa/appUpdate'
import { DetailsSession, type Detail } from '../core/profile'
import { DetailsDialog } from './DetailsDialog'
import { DetailsContext } from './detailsContext'
import { VaultContext } from './vaultContext'
import { VaultDialog } from './VaultDialog'
import type { Signature } from '../core/signature'
import { SignatureDialog, SignaturePreview } from './SignatureDialog'
import { useClientWidth } from './useClientWidth'
import { isSelected, NO_SELECTION, NOT_PICKING, type Picking, pruneSelection, selectableItems, selectAll, selectedIds, selectIds, selectionAfter, selectionUnits, selectOne, showsGroup, soleId, type Selection } from '../core/selection'
import { groupName, selectionLayer } from './usePageSelection'
import { centeredGutter, pageMargin } from '../core/pageMargin'
import { noteLine, notePlace } from '../core/notePlace'
import { usePageShift } from './usePageShift'
import { keepsLockNote, lockNoticeFor, watchLocks, type LockNotice } from './lockNotice'
import { LockNote } from './LockNote'
import { errorText, getLocale, intlLocale, MessageError, msg, say, sayText, t } from '../i18n'
import { useLocale } from './useLocale'
import { useDocumentState } from './useDocumentState'
import './app.css'

const SAVE_TIME: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit' }
const SAVE_DAY_TIME: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }
/** „10:42“ for today, with the day for an older draft; in the chosen language. */
const saveTime = (at: number) =>
  new Intl.DateTimeFormat(intlLocale(getLocale()), new Date(at).toDateString() === new Date().toDateString() ? SAVE_TIME : SAVE_DAY_TIME).format(at)

/** After laying the foil back: the focus goes to the foil's switch, else the phone's counter, else the collapsed panel's tab. */
/** No page text to place a textbox by (other tools, or the text cannot be read). */
const NO_TEXT = { glyphs: [], lines: [] }
/** How long the hint after the first lock stays when left alone (T28.4); a close button and „Mehr dazu“ end it sooner. */
const LOCK_NOTE_MS = 12000
/** The page scroller as the viewport measures it. */
const measureScroller = (scroller: HTMLElement | null): ScrollerMeasure | null => scroller && {
  box: screenRectOf(scroller.getBoundingClientRect()), width: scroller.clientWidth, height: scroller.clientHeight,
  get padding() { const style = getComputedStyle(scroller); return parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) },
  left: scroller.scrollLeft, top: scroller.scrollTop,
}
const focusLiftAgain = (counter: HTMLElement | null) => focusOn({ kind: 'foilLift' }, counter, { kind: 'foilPanel' })

function SaveText({ text }: { text: string }) {
  const where = onDevice()
  return text.endsWith(where) ? <>{text.slice(0, -where.length)}<span className="save-where">{where}</span></> : text
}

/** Phones (T27.4): short and whole, „Gespeichert · nur auf diesem Gerät“, the time behind ⓘ; below 384 px the word gives way
 *  to the icon (app.css). A screen reader hears the full line, as on wider screens. */
function PhoneSaveText({ line }: { line: SaveStatusLine }) {
  if (!line.text) return null
  return <>
    <span className="save-spoken">{line.text}</span>
    <span className="save-brief" aria-hidden="true">
      {line.brief && <span className="save-brief-word">{line.brief}{' · '}</span>}<span className="save-brief-where">{onDeviceWords()}</span>
    </span>
  </>
}

const NO_KEYS: ReadonlySet<string> = new Set()

export default function App() {
  // The whole interface draws again in the chosen language; no component keeps a text across renders.
  useLocale()
  const [views] = useState(() => new EditorViews())
  useSyncExternalStore(views.subscribe, views.getVersion)
  // Editor state lives in the framework-free store (ADR-002/ADR-004);
  // React re-renders on store notifications.
  const [store] = useState(() => new EditorStore())
  const storeVersion = useSyncExternalStore(store.subscribe, store.getVersion)
  const [session] = useState(() => new DocumentSession(store, withDevHooks(loadPdf)))
  /** The page flows (T33.5) for the whole app: the open page manager talks to them, else they report here (a pasted PDF, T36). */
  const [pagesSession] = useState(() => new PagesSession<PdfHandle>(store, pagesPorts(() => session.original?.byteLength ?? 0)))
  useSyncExternalStore(session.subscribe, session.getVersion)
  // Everything per document below is useDocumentState or follows the session's signal (T34.1): nothing lists it for a reset.
  const { dialog: documentDialog, searchOpen } = views
  const pageManagerOpen = views.main === 'pages', sourceTextOpen = views.main === 'sourceText', tableOpen = views.main === 'table'
  const [sourcePage, setSourcePage] = useState(0)
  const [exportDialogOpen, setExportDialogOpen] = useState(false)
  // The answer holds the files it checked: pages from another file make it pending until they are checked too.
  const [signatureHeld, setSignatureHeld] = useDocumentState<{ key: string; answer: Exclude<SignatureCheck, 'pending'> } | null>(session, null)
  const signatureCheck = checkedSignature(signatureHeld, store.state.pages ?? [])
  // Signed, not yet known unsigned, or XFA: no new form fields (T39.4), for the tool and the suggestions alike.
  const fieldsRefused = fieldsRefusal({ signature: signatureCheck, xfa: !!store.state.pages?.some(page => page.hasXfa) })
  const [refusedFields] = useState(() => new Latest(fieldsRefused))
  useEffect(() => refusedFields.set(fieldsRefused))
  const [search] = useState(() => new SearchSession({
    store, measure: measureLine(), documents: session,
    wholeWords: { load: () => loadWholeWords(browserStorage()), save: on => saveWholeWords(browserStorage(), on) },
  }))
  useSyncExternalStore(search.subscribe, search.getVersion)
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
  const closeSearch = useCallback(() => {
    views.closeSearch()
    focusOn(searchButtonRef.current)
  }, [views])

  const [redactionFill, setRedactionFill] = useDocumentState<Redaction['fill']>(session, 'black')
  // T39.12: a setting of this browser, not of the document.
  const [wordKeep, setWordKeepState] = useState(() => loadWordKeep(browserStorage()))
  const setWordKeep = useCallback((keep: typeof wordKeep) => setWordKeepState(saveWordKeep(browserStorage(), keep)), [])
  const [highlightFields, setHighlightFields] = useState(true)
  const [formInfo, setFormInfo] = useDocumentState<{ pages: DocumentPage[]; widgets: NativeWidget[]; unsupported: string[] } | null>(session, null)
  const [symbol, setSymbol] = useState('✓')
  const [strokeColor, setStrokeColor] = useState(SIGNATURE_INK.color)
  const [strokeWidth, setStrokeWidth] = useState(SIGNATURE_INK.width)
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
    // Gone (a dialog that was cancelled for the help, a menu entry): back to where the help is opened from.
    focusOn(helpOpener.current, { kind: 'helpOpener' })
  }, [])
  // Everything this browser keeps lies encrypted in the vault (T39.1).
  const { vault, leftovers, ask: vaultAsk, requestVault, passkeyKey } = useVault()
  const vaultKind = vault.state.kind
  // The remembered signature of this browser, read again whenever the vault opens or closes.
  const [signatureMemory] = useState(() => new SignatureMemory(vaultSignatureStorage(vault), broadcastSignatureSignal()))
  useSyncExternalStore(signatureMemory.subscribe, signatureMemory.getVersion)
  const vaultOpen = vaultKind === 'open', leftoversKind = leftovers.state.kind
  const leftoversVersion = leftovers.getVersion()
  const vaultContext = useMemo(() => ({ vault, moved: leftoversVersion }), [vault, leftoversVersion])
  useEffect(() => { void signatureMemory.load() }, [signatureMemory, vaultOpen, leftoversKind])
  useEffect(() => signatureMemory.connect(), [signatureMemory])
  // Own details (T39.3): read whenever the vault opens or closes; offered in fields only while it is open.
  const [ownDetails] = useState(() => new DetailsSession(vault))
  const detailsState = useSyncExternalStore(ownDetails.subscribe, ownDetails.getState)
  const vaultId = vault.handle?.id ?? null
  useEffect(() => { void ownDetails.refresh() }, [ownDetails, vaultId])
  const detailList: readonly Detail[] = useMemo(() => detailsState.kind === 'ready' ? detailsState.details : [], [detailsState])
  const [detailsOpen, setDetailsOpen] = useState(false)
  const openDetails = useCallback(async () => {
    if (!await requestVault()) return
    await ownDetails.refresh()
    setDetailsOpen(true)
  }, [ownDetails, requestVault])
  const [currentPage, setCurrentPage] = useDocumentState(session, 0)
  const [shapeStyle,setShapeStyle] = useState<ShapeStyle>({fill:null,strokeColor:'#2455c7',strokeWidth:3})
  const [markerStyle,setMarkerStyle] = useState<ShapeStyle>({fill:null,strokeColor:'#ffe34d',strokeWidth:24})
  const [eraserRadius, setEraserRadius] = useState(8)
  const [error, setError] = useState<string | null>(null)
  // Gone while open (the browser deleted it): the document stays, and the person learns it is no longer saved.
  useEffect(() => vault.onLost(() => setError(t.vault.lost)), [vault])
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
  const [textStyle, setTextStyle] = useDocumentState<TextStyle>(session, DEFAULT_TEXT_STYLE)
  // Its size (T25.5) and font (T26.14) follow the text around it until chosen by hand.
  const [textSource, setTextSource] = useDocumentState<TextSource>(session, SURROUNDING)
  const takeTextStyle = useCallback((style: TextStyle, chosen: { size: boolean; font: boolean }) => {
    setTextStyle(style)
    if (chosen.size || chosen.font) setTextSource(source => ({ size: chosen.size ? 'chosen' : source.size, font: chosen.font ? 'chosen' : source.font }))
  }, [setTextSource, setTextStyle])
  // Text ändern opened by its key starts on the page's first paragraph (T25.5).
  const [sourceByKey, setSourceByKey] = useState(false)
  const phoneLayout = usePhoneLayout()
  const keysAtHand = useKeysAtHand()
  const [foilChoice, setFoilChoice] = useState<FoilPanelChoice>(() =>
    ({ open: initialFoilPanel(browserStorage(), window.innerWidth), phone: isPhoneLayout() }))
  // Crossing the phone width starts the panel over: a sheet starts closed, a desktop panel as remembered.
  const foilOpen = foilPanelOpen(foilChoice, phoneLayout, browserStorage(), window.innerWidth)
  const foilButtonRef = useRef<HTMLButtonElement>(null)
  /** What Strg+C or Strg+X took (T36): in this tab's memory only, across documents. */
  const objectClipboard = useMemo(() => new ObjectClipboard(), [])
  /** An export, a redaction or a page rebuild runs (one that a pasted PDF before it started, say): pictures and PDFs that
   *  arrive meanwhile wait for its end (T36). */
  const working = useCallback(() => !session.free, [session])
  /** Pictures and pasted PDFs arrive one after another, so two quick ones are both set, in order. */
  const arrivalOrder = useMemo(() => new InOrder(), [])
  /** Pastes onto the same point step aside. */
  const pasteSteps = useMemo(() => new PasteSteps(), [])
  /** The mouse over the window (client point; null once it left or for touch) and the spot last chosen on free paper. */
  const pointerRef = useRef<{ x: number; y: number } | null>(null)
  const chosenSpotRef = useRef<{ pageId: string; point: StrokePoint; sameDocument: () => boolean } | null>(null)
  /** The pasted PDF being inserted, named in its problem; the first new page, shown once the pages are drawn. */
  const pdfPasteRef = useRef<string | null>(null)
  // Scanning (T39.10): where the pages go while the dialog is open, and the recognition to offer once they are drawn.
  const [scanTarget, setScanTarget] = useState<ScanTarget | null>(null)
  const [ocrRange, setOcrRange] = useState<string | null>(null)
  const ocrAfterScan = useRef<{ first: number; count: number; name?: string } | null>(null)
  const revealPageRef = useRef<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const imageInputRef = useRef<HTMLInputElement>(null)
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
  // „Text ändern“ (T29.5): its drafts and their checks; unchecked drafts come before the document's history.
  const [sourceSession] = useState(() => new SourceTextSession(store, { original: () => session.original, now: () => Date.now(), documents: session, restored: () => session.takeSourceDrafts() }))
  useSyncExternalStore(sourceSession.subscribe, sourceSession.getVersion)
  const sourceDrafts = sourceSession.foilItems()
  const undoStep = sourceSession.historyTarget(false), redoStep = sourceSession.historyTarget(true)
  /** Leaves „Text ändern“ the way its finish button does (checks first, asks before dropping open changes). */
  const leaveSource = useCallback(() => sourceSession.finish(), [sourceSession])
  // „Folie abheben“ shows changed pages as they were before: composed from their earlier source.
  const [lift] = useState(() => new FoilLift(async pages => {
    const original = session.original
    if (!original) throw new MessageError(msg('app.noDocument'))
    const bytes = await composePages(new Uint8Array(original), store.state.pageSources ?? [], pages, { secure: isSecure(store.state) })
    return loadPdf(session.draft?.name ?? 'Original', bytes)
  }, session))
  useSyncExternalStore(lift.subscribe, lift.getVersion)
  const lifted = isLifted(lift.state)
  // „Text ändern“ shows its page in its own scroller with the same padding, so „Breite“ fits it alike.
  const scrollerBox = useCallback(() => workspaceRef.current?.querySelector<HTMLElement>('.pages, .source-scroller') ?? null, [])
  const pageElement = useCallback((index: number) => scrollerBox()?.querySelector<HTMLElement>(`.page[data-page-index="${index}"]`) ?? null, [scrollerBox])
  // The view onto the pages (T29.6): the zoom and its fit, the reading position, jumps to a place on a page.
  const [viewport] = useState(() => new Viewport())
  useLayoutEffect(() => viewport.connect({
    scroller: () => measureScroller(scrollerBox()),
    page: index => { const page = pageElement(index); return page?.offsetHeight ? screenRectOf(page.getBoundingClientRect()) : null },
    pages: () => Array.from(scrollerBox()?.querySelectorAll<HTMLElement>('.page[data-page-index]') ?? [], page =>
      ({ index: Number(page.dataset.pageIndex), box: screenRectOf(page.getBoundingClientRect()) })),
    viewedPage: () => views.viewedPage,
    pageWidths: () => (store.state.pages ?? []).map(page => pageSize(page).width),
    scrollTo: (left, top) => scrollerBox()?.scrollTo({ left, top }),
    scrollSteadily: top => { const scroller = scrollerBox(); if (scroller) scrollSteadily(scroller, top) },
    placeTop: (wanted, now) => {
      const scroller = scrollerBox()
      return scroller ? placePageTop(wanted, now, { top: scroller.scrollTop, max: scroller.scrollHeight - scroller.clientHeight }).top : 0
    },
    reveal: (index, block) => pageElement(index)?.scrollIntoView({ block }),
    frame: run => { const frame = requestAnimationFrame(run); return () => cancelAnimationFrame(frame) },
  }), [pageElement, scrollerBox, store, viewport, views])
  const zoom = useSyncExternalStore(viewport.subscribe, viewport.getZoom)
  /** The page the reader sees most of and where its top edge stands on screen (T27.3). */
  const pageInView = useCallback(() => viewport.pageInView(), [viewport])
  const visiblePageIndex = useCallback(() => pageInView().index, [pageInView])
  /** „Suche öffnen“ (T34.4), the one rule: Text ändern ends first, with its own questions; the search starts at the page in view. */
  const openSearch = useCallback(() => {
    if (views.main === 'sourceText') { void leaveSource().then(left => { if (left) views.openSearch(views.viewedPage) }); return }
    views.openSearch(visiblePageIndex()); selectSingle(null)
  }, [leaveSource, selectSingle, views, visiblePageIndex])
  // The editor mode (T29.4): tool, picker or signing step, ready stamp or signature, the tool keys' hint and hold.
  const [mode] = useState(() => new EditorMode<HeldSelection>({
    views,
    facts: () => ({
      document: !!session.pdf, busy: session.busy, pages: session.pageView.kind, lifted: isLifted(lift.state),
      redactionsPending: (store.state.redactions?.length ?? 0) > 0, hasPages: !!store.state.pages?.length,
      fieldsRefused: refusedFields.value,
    }),
    select: id => selectSingle(id),
    pageInView,
    holdTextSelection: () => holdTextSelection(viewport.zoom),
    savedSignature: () => !!signatureMemory.saved,
    pickImage: () => imageInputRef.current?.click(),
    leaveSourceText: leaveSource,
    settings: { loadRecent: () => loadRecentTool(browserStorage()), saveRecent: id => { saveRecentTool(browserStorage(), id) } },
    now: () => performance.now(),
    documents: session,
  }))
  const { tool, panel, stamp, signature: readySignature, pageChange: pendingPageChange, hint: toolHint, recent: recentTool } =
    useSyncExternalStore(mode.subscribe, () => mode.state)
  // A document found signed after its tool was chosen: „Formularfeld“ hands over to „Auswählen“.
  useEffect(() => { if (tool === 'field' && fieldsRefused) mode.settle('select') }, [fieldsRefused, mode, tool])
  const picker = panel.kind === 'picker' ? panel.picker : null
  const signFlow = panel.kind === 'signing' ? panel.step : 'idle'
  const cropActive = pendingPageChange !== null
  /** Stable: the page manager reports its open crop from an effect that depends on this callback. */
  const onPageChange = useCallback((change: PendingPageChange | null) => mode.pageChange(change), [mode])
  const takeSnapshot = useCallback(() => session.snapshot(), [session])
  const onViewedPage = useCallback((index: number) => { views.rememberPage(index) }, [views])
  const onSourcePage = useCallback((index: number) => { views.rememberPage(index); setSourcePage(index) }, [views])
  const closeSource = useCallback((top?: number) => views.closeMain(top), [views])

  const { pdf, activeDraftId, loadingDraftId, busy, pagesStale: pageBusy, pageView: pageState, original: originalBytes } = session
  // Consent to „Neu laden“ covers this document as edited now; a switch or an edit before the takeover is asked about again.
  // Work outside a document holds the new version back too: a reload would lose it (Gemini review 6).
  const openWork: OpenWork = {
    document: !!pdf || !!loadingDraftId, scanning: !!scanTarget, opening: session.running('opening'), password: !!passwordRequest,
    details: detailsOpen, vault: !!vaultAsk || vaultKind === 'unlocking', question: !!confirmRequest,
    leftovers: leftoversKind === 'moving' || leftoversKind === 'deleting',
  }
  // Read by the update session's stand at consent and at takeover, after render (Codex r4 4).
  const currentWork = useRef(openWork)
  useLayoutEffect(() => { currentWork.current = openWork })
  const appUpdate = useAppUpdate(session, workOpen(openWork), {
    stand: () => workStand({ generation: session.generation, store, sourceText: sourceSession, work: currentWork.current }),
    // What is typed, and a fitting „Text ändern“ paragraph, goes into the document before asking (Gemini 5).
    settle: async () => { store.typed.commitAll(); await sourceSession.takeFitting() },
    failed: problem => setError(problem instanceof LeaveFailedError ? leaveFailure() : errorText(problem, t.app.main.draftNotSaved)),
  })
  const redactionBusy = session.running('redacting'), openingFile = session.running('opening')
  const sizeWarning = (originalBytes?.byteLength ?? 0) > DRAFT_SIZE_WARN_BYTES
  const {
    device, drafts, draftsError, draftsLoaded, manual, autoSave, heldForPages, savePending, saver, forgetDraft,
    pauseSaving, reportDraftProblem, persistActiveDraft, onManualSave: saveOnDevice, onDraftsMenuOpen,
  } = useDeviceSave(store, session, vault, sourceSession, why => askConfirm(why === 'noVault' ? {
    title: t.vault.unsavedTitle,
    message: t.vault.unsavedMessage,
    confirmLabel: t.vault.unsavedConfirm,
    danger: true,
  } : {
    title: t.app.main.unsavedTitle,
    message: t.app.main.unsavedMessage,
    confirmLabel: t.app.main.unsavedConfirm,
    danger: true,
  }))
  /** „Jetzt speichern“ and Strg+S: without an open vault it is set up or unlocked first (T39.1). */
  const onManualSave = useCallback(async () => { if (await requestVault()) await saveOnDevice() }, [requestVault, saveOnDevice])
  // Old drafts moved into the vault belong in „Zuletzt bearbeitet“.
  useEffect(() => { if (vaultOpen && leftoversKind !== 'moving') void device.load() }, [device, vaultOpen, leftoversKind])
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
    }).catch(problem => { if (!cancelled) setError(errorText(problem, t.app.main.formsUnreadable)) })
    return () => { cancelled = true }
  }, [originalBytes, documentPages, documentSources, setFormInfo])
  useEffect(() => {
    if (!originalBytes || !documentPages?.length) return
    // An answer for the document before a switch does not count for the next one.
    let cancelled = false
    const generation = session.generation
    // Every file of the document counts, as in the export (outputSignature); asked again when pages come or go.
    const key = sourcesKey(documentPages)
    void outputSignature(originalBytes, documentSources ?? [], documentPages).then(answer => {
      if (!cancelled && session.generation === generation) setSignatureHeld({ key, answer })
    })
    return () => { cancelled = true }
  }, [originalBytes, documentSources, documentPages, session, setSignatureHeld])
  const { checkExport, prepareExport, prepareImages, deliverExport, canShare } = useExportFlow(store, session, pageBusy)
  const loadText = useMemo(() => pdf ? textOf(pdf).text : NO_DOCUMENT_TEXT, [pdf])
  const [fieldKind, setFieldKind] = useState<FieldKind>('text')
  const fieldSuggestions = useFieldSuggestions({ store, pdf: pdf ?? null, original: originalBytes, nativeWidgets, signature: signatureCheck,
    formsKnown: !documentPages?.some(needsNativeFormInspection) || formInfo?.pages === documentPages })
  // The pending redactions own every edit of the areas, their measurement, the dry run, applying and the repair (T29.2).
  const [pending] = useState(() => new PendingRedactions(store, {
    prepare: (state, signal, onStep) => session.draft ? prepareRedaction(new Uint8Array(session.draft.bytes), state, browserRedactionEnv({ signal }), onStep) : null,
    begin: () => session.begin('redacting'),
    applyWithView: (command, still) => session.applyWithView(command, still),
    documents: session,
  }))
  /** What page objects can do (T32.2): every move, nudge, delete and carry goes through here, foil and pending areas alike. */
  const [objects] = useState(() => new PageObjects(store, pending))
  /** What is chosen after an action (T32.3), taken over here and nowhere else. „Auswählen“ belongs to one page: it ends when the choice moves on. */
  const settle = useCallback(({ after }: ActionResult, via?: ActionVia) => {
    if (after.kind === 'same') return
    const onPage = after.kind === 'chosen' ? store.state.pages?.[after.pageIndex]?.id : undefined
    // A removal from a page ends it; an empty textbox or note that takes itself away does not (it names no page).
    const removedFromPage = after.kind === 'none' && (after.pageIndex !== undefined || !after.removed)
    const placed = after.kind === 'chosen' && !!after.placed
    setPicking(current => current.kind === 'on' && (removedFromPage || placed || (onPage !== undefined && current.pageId !== onPage)) ? NOT_PICKING : current)
    setSelection(current => selectionAfter(current, after))
    focusOn(focusGoalOf({ kind: 'action', after, via }, store.state.overlays))
  }, [store])
  /** Objects onto another page (T31.2): one step, then chosen on the target page with the focus, like a jump from the foil list. */
  const pageCarry = useMemo<PageCarry>(() => ({
    store,
    objects,
    settle,
    carry(ids, pageIndex, options = {}) {
      const page = store.state.pages?.[pageIndex], layer = objects.layerOf(ids)
      if (!page || !layer) return false
      const result = objects.carry(ids, pageIndex, { at: options.at, measured: options.measured ?? measuredBoxes(store, ids, viewport.getZoom()) })
      if (result.after.kind !== 'chosen') return false
      settle(result)
      const size = pageSize(page), moved = result.after.ids
      const box = options.reveal ? objects.boxOf(moved) : null
      if (box) viewport.showPoint(pageIndex, pageToText({ x: (box.left + box.right) / 2, y: (box.top + box.bottom) / 2 }, size.height))
      return true
    },
  }), [store, objects, settle, viewport])
  useSyncExternalStore(pending.subscribe, pending.getVersion)
  useEffect(() => pending.connect(), [pending])
  useEffect(() => { pending.showText(pdf ? loadText : null) }, [pending, pdf, loadText])
  const redaction = pending.snapshot
  // A failure stays as the page view (T35.2): said with „Erneut versuchen“, and undo leads back.
  useEffect(() => session.refreshPages(problem => console.warn(t.app.main.pagesNotUpdated, problem)), [documentPages, session])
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
  const { locks: textLocks, known: textLocksKnown } = useTextLocks(store.state, originalBytes, storeVersion)
  // T28.4: the first edit that locks a paragraph in this document is said once, quietly.
  // `state` null: nothing seen yet in this document; the first locks seen decide where the watch starts.
  const [lockWatch, setLockWatch] = useDocumentState<{ locks: TextLocks | null; state: LockNotice | null; shown: boolean }>(session, { locks: null, state: null, shown: false })
  const seenLocks = textLocksKnown ? textLocks : null
  if (lockWatch.locks !== seenLocks) {
    const next = watchLocks(lockWatch.state ?? lockNoticeFor(store.state.overlays.length > 0 || !!store.state.redactions?.length), seenLocks)
    setLockWatch({ locks: seenLocks, state: next.state, shown: keepsLockNote(lockWatch.shown, next.page, seenLocks) })
  }
  // „Text ändern“ shows the locks itself: opening it ends the note.
  if (sourceTextOpen && lockWatch.shown) setLockWatch(watch => ({ ...watch, shown: false }))
  const lockNoteShown = lockWatch.shown
  const closeLockNote = useCallback(() => setLockWatch(watch => ({ ...watch, shown: false })), [setLockWatch])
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

  const onOpenFile = useCallback(
    async (file: File, madeHere = false) => {
      passwordPending.current?.(null)
      setError(null)
      setNotice(null)
      try {
        if (!await session.openFile(file, { askPassword, madeHere })) return false
        void persistActiveDraft().catch((problem) => reportDraftProblem(problem, 'newNotSaved'))
        return true
      } catch (problem) {
        setError(openFailure(file.name, problem, session.draft !== null))
        return false
      }
    },
    [askPassword, persistActiveDraft, reportDraftProblem, session],
  )

  /** Scanned pages: a new PDF, or inserted pages in one undo step; afterwards text recognition for exactly them, if wanted. */
  const deliverScan = async ({ file, how, count, recognize }: ScanDelivery) => {
    const range = (first: number) => count === 1 ? String(first + 1) : `${first + 1}-${first + count}`
    if (how === 'new') {
      // Kept the shown document, or the opening failed: the scanned pages stay in the dialog (Gemini review 1).
      if (!await onOpenFile(file, true)) throw new MessageError(msg('scan.notOpened'))
      if (recognize) { setOcrRange(range(0)); ocrAfterScan.current = { first: 0, count, name: file.name } }
      return
    }
    const gap = scanTarget && scanTarget.kind !== 'new' ? scanTarget.gap : store.state.pages?.length ?? 0
    if (!await pagesSession.insert({ kind: 'file', file }, gap)) throw new MessageError(msg('scan.finishFailed'))
    if (recognize) { setOcrRange(range(gap)); ocrAfterScan.current = { first: gap, count } }
  }

  const onOpenDraft = useCallback(
    async (id: string) => {
      if (session.loadingDraftId) return
      setError(null)
      setNotice(null)
      try {
        // Locked or reset (also in another tab) while it opens: the decrypted draft does not show (Codex 3, Gemini 15).
        const still = vault.openedAs()
        const outcome = await session.openDraft(id, {
          read: () => saver.load(id),
          still,
        })
        if (outcome === 'missing') {
          forgetDraft(id)
          setError(t.app.main.draftMissing)
        }
      } catch (problem) {
        setError(problem instanceof LeaveFailedError ? leaveFailure() : t.app.main.draftNotOpened)
      }
    },
    [forgetDraft, saver, session, vault],
  )

  const onDeleteDraft = useCallback(
    async (id: string) => {
      const draft = drafts.find((item) => item.id === id)
      const name = draftNames(drafts).get(id) ?? draft?.name ?? t.confirm.draftFallbackName
      const closes = id === session.activeDraftId
      if (draft && !await askConfirm({
        title: t.confirm.deleteDraftTitle,
        subject: t.confirm.deleteDraftSubject(name, draftDetails(draft)),
        message: t.confirm.deleteDraftMessage(closes),
        confirmLabel: t.confirm.deleteDraftConfirm,
        danger: true,
      })) return false
      const isActive = id === session.activeDraftId
      // Only the state the person decided on: their own for the open draft, the listed one otherwise (Codex review 4).
      const remove = () => saver.remove(id, isActive ? 'own' : draft?.revision)
      try {
        if (isActive) {
          const closed = await session.deleteDraft({
            pauseSaving,
            remove,
            // Keeps edits made during the confirmation/DB round trip.
            save: () => void persistActiveDraft().catch((saveProblem) =>
              reportDraftProblem(saveProblem, 'notSaved'),
            ),
          })
          if (!closed) return false
        } else await remove()
        forgetDraft(id)
        setNotice(t.app.main.draftDeleted(name))
        // The document is closed: land on the start page's list of drafts.
        if (isActive) setFocusRecent(count => count + 1)
        return true
      } catch (problem) {
        if (problem instanceof DraftConflictError) {
          // Another tab saved it since: nothing is deleted, the list shows the newer state to decide on again.
          setError(t.app.main.draftChangedNotDeleted)
          void device.load()
        } else reportDraftProblem(problem, 'notDeleted')
        return false
      }
    },
    [askConfirm, device, drafts, forgetDraft, pauseSaving, persistActiveDraft, reportDraftProblem, saver, session],
  )

  const appTitle = t.meta.title
  // Without the file name: the title lands unencrypted in the browser history and in synced tabs (Claude 5, Gemini 15).
  useEffect(() => { document.title = appTitle }, [appTitle])

  // Release the worker document when the app goes away. React may take the effects down and set them up again at once with the
  // same session (Strict Mode in the dev server, Fast Refresh): only an app still gone after that releases it, so a file chosen
  // in between still opens (T37).
  // A focus asked for in the old document does not land in the new one (T37).
  useEffect(() => session.onDocument(documentReplaced), [session])

  const mounted = useRef(0)
  useEffect(() => {
    mounted.current += 1
    return () => {
      mounted.current -= 1
      queueMicrotask(() => {
        if (mounted.current > 0) return
        passwordPending.current?.(null)
        session.dispose()
      })
    }
  }, [session])

  /** Setzen (T33.2): with the active tool at a spot, or what a gesture, a picture or a paste made, as one named step. The tool
   *  hands over as it should (E1); what was set is chosen and takes the focus. */
  const place = useCallback((tool: PlaceTool, what: { at: PlaceSpot; settings?: Partial<PlaceSettings> } | { made: Made }): ActionResult => {
    let result: ActionResult
    if ('made' in what) result = objects.place(tool, what.made)
    else {
      const pins = store.state.overlays.filter(isComment).filter(comment => comment.pageId === what.at.pageId)
      try {
        const armed = tool === 'stamp' && stamp ? { picture: renderStampImage(stamp.lines, stamp.design.color), text: stamp.design.text } : undefined
        result = objects.placeAt(tool, what.at, {
          textStyle, symbol, shapeStyle, markerStyle, redactionFill, pins, seen: seenPin(zoom, touchPins()),
          stamp: armed, signature: readySignature ?? undefined, fieldKind, ...what.settings,
        })
      } catch (problem) {
        if (tool !== 'stamp') throw problem
        setError(errorText(problem, t.app.main.stampNotPlaced))
        return { done: false, after: { kind: 'same' } }
      }
    }
    if (!result.done) return result
    const next = toolAfterPlacing(tool)
    if (next) mode.settle(next.tool, { keep: next.keep })
    settle(result)
    if (tool === 'signature') setNotice(t.app.main.signaturePlaced)
    else if (tool === 'symbol' && 'at' in what && what.at.via === 'key') setNotice(t.app.main.symbolPlaced)
    return result
  }, [fieldKind, markerStyle, mode, objects, readySignature, redactionFill, settle, shapeStyle, stamp, store, symbol, textStyle, zoom])

  /** A picture picked, dropped or pasted: read in turn with the others, then decided anew with the state of that moment (a
   *  lifted foil is laid back, a lock is said, a document or page gone away meanwhile drops it in silence). */
  /** One more problem in the line, after those already said (several pasted files each say theirs). */
  const addProblem = useCallback((text: string) => setError(before => before ? `${before} ${text}` : text), [])

  /** `among`: one of several pasted files; its problem is added to the others' and names it. */
  const onImportImage = useCallback((file: File, targetPage?: number, dropPoint?: { x: number; y: number }, among = false): Promise<void> => {
    const pageIndex = targetPage ?? visiblePageIndex()
    const page = store.state.pages?.[pageIndex]
    if (!session.pdf || !page) return Promise.resolve()
    // The document, not its view: applying a redaction and redrawing pages swap the view of the same document.
    const { sameDocument } = session.watch()
    // Where it goes is taken at the press: the page with the largest visible area, the middle of what is seen of it.
    const size = pageSize(page)
    const rect = pageElement(pageIndex)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const center = dropPoint ?? (rect && view ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 })
    if (!among) setError(null)
    const problem = (text: string) => among ? addProblem(`${file.name}: ${text}`) : setError(text)
    return arrivalOrder.run(async () => {
      try {
        const source = await importImage(file)
        // Read during an export or a redaction it waits for the end and is decided then (T36).
        const way = await whenLanded(() => imageLanding({ sameDocument: sameDocument(), working: working(), pageThere: !!store.state.pages?.some(candidate => candidate.id === page.id) }, mode.objectArrival()), () => session.whenFree())
        if (way.kind === 'refused') problem(say(way.reason))
        if (way.kind !== 'set') return
        if (way.landed) lift.land()
        const image = { ...source, ...initialImageGeometry(source.pixelWidth, source.pixelHeight, size, center), kind: 'image' as const, id: createId(), pageId: page.id }
        place('image', { made: { kind: 'overlay', overlays: [image] } })
      } catch (failure) {
        if (sameDocument()) problem(errorText(failure, t.app.main.imageNotLoaded))
      }
    })
  }, [addProblem, arrivalOrder, lift, mode, pageElement, place, scrollerBox, session, store, visiblePageIndex, working, zoom])

  /** The page and page point under a client point, if it lies on a page. */
  const pageAt = (x: number, y: number): PageAt | null => {
    const element = document.elementFromPoint(x, y)?.closest<HTMLElement>('.pages .page[data-page-index]')
    const pageIndex = element ? Number(element.dataset.pageIndex) : -1
    const page = store.state.pages?.[pageIndex], rect = pageElement(pageIndex)?.getBoundingClientRect()
    if (!page || !rect) return null
    return { pageIndex, point: screenToPagePoint(x - rect.left, y - rect.top, pageSize(page).height, zoom) }
  }

  /** Where a paste goes (T36): under the mouse, else the spot chosen last, else the middle of what is seen of the page in view. */
  const currentPasteSpot = () => {
    const pages = store.state.pages ?? []
    const index = visiblePageIndex(), page = pages[index]
    const rect = pageElement(index)?.getBoundingClientRect(), view = scrollerBox()?.getBoundingClientRect()
    const size = page ? pageSize(page) : { width: 0, height: 0 }
    const middle = rect && view && visibleArea(rect, view) > 0 ? visibleCenter(rect, view, zoom, size.height) : { x: size.width / 2, y: size.height / 2 }
    const pointer = pointerRef.current ? pageAt(pointerRef.current.x, pointerRef.current.y) : null
    const chosen = chosenSpotRef.current
    return pasteSpot(pointer, chosen && { pageId: chosen.pageId, point: chosen.point, sameDocument: chosen.sameDocument() }, pages.map(item => item.id), { pageIndex: index, point: middle })
  }

  /** Pasted files in their order: pictures onto the page, PDFs as pages after the page of the spot (with the page manager
   *  open after the page chosen there), the same way as „Seiten einfügen“. Each one that fails says so; the rest come. */
  const pasteFiles = (files: readonly File[], arrival: ObjectArrival) => {
    setError(null)
    const spot = currentPasteSpot()
    const pages = store.state.pages ?? [], target = pages[spot.pageIndex]
    let gap = pdfGap(spot.pageIndex, pageManagerOpen ? { open: true, chosen: views.viewedPage ?? null } : { open: false }, pages.length)
    for (const file of files) {
      const use = fileUse(file)
      if (use === 'none') { addProblem(`${file.name}: ${t.app.main.nothingToPaste}`); continue }
      if (use === 'image') {
        if (arrival.kind === 'locked') { addProblem(`${file.name}: ${say(arrival.reason)}`); continue }
        if (target) void onImportImage(file, spot.pageIndex, pasteSteps.next(target.id, spot.point), true)
        continue
      }
      const watch = session.watch()
      void arrivalOrder.run(async () => {
        // The locks of „Seiten einfügen“, with the state when its turn comes (after an export or a redaction it waited for);
        // a lifted foil is laid back, as for everything that arrives.
        const way = await whenLanded(() => pdfLanding({ sameDocument: watch.sameDocument(), working: working() }, lockReason({
          pages: session.pageView.kind, pendingPageChange: mode.state.pageChange, redactionsPending: (store.state.redactions?.length ?? 0) > 0,
          pagesOpen: false, hasPages: true, lifted: false,
        }, 'managePages')), () => session.whenFree())
        if (way.kind === 'refused') addProblem(`${file.name}: ${say(way.reason)}`)
        if (way.kind !== 'insert') return
        if (isLifted(lift.state)) lift.land()
        const before = store.state.pages?.length ?? 0
        pdfPasteRef.current = file.name
        try {
          if (await pagesSession.insert({ kind: 'file', file }, gap)) gap += (store.state.pages?.length ?? 0) - before
        } finally { pdfPasteRef.current = null }
      })
    }
  }

  const pasteTaken = (owner: KeyOwner) => owner.kind !== 'dialog' && owner.kind !== 'field' && owner.kind !== 'sourceText' && mode.objectArrival().kind !== 'absent'

  /** Strg+V (T36): our objects, files (pictures, PDFs) or text at the paste spot; fields, notes, dialogs, menus, Text ändern
   *  and the table view keep the browser's own paste. */
  const pasteFrom = (event: ClipboardEvent, data: DataTransfer, owner: KeyOwner) => {
    if (!pasteTaken(owner)) return
    const arrival = mode.objectArrival()
    const content = objectClipboard.read(data, Array.from(data.files))
    event.preventDefault()
    setNotice(null)
    // PDFs are pages: they may come with the page manager open; everything else meets the lock first.
    if (content.kind === 'files') { pasteFiles(content.files, arrival); return }
    if (arrival.kind === 'locked') { setError(say(arrival.reason)); return }
    if (content.kind === 'none') { queueMicrotask(() => setNotice(t.app.main.nothingToPaste)); return }
    const spot = currentPasteSpot()
    const page = store.state.pages?.[spot.pageIndex]
    if (!page) return
    const target = { pageId: page.id, page: pageSize(page), centre: pasteSteps.next(page.id, spot.point), fieldsRefused: refusedFields.value }
    const made = content.kind === 'objects' ? objectClipboard.paste(target) : { kind: 'placed' as const, overlays: [pastedText(content.text, target, textStyle)], left: 0 }
    if (made.kind === 'refused') { setError(say(made.reason)); return }
    if (made.kind === 'bound') { queueMicrotask(() => setNotice(t.app.main.pasteStaysOnPage)); return }
    if (arrival.kind === 'land') lift.land()
    place('paste', { made: { kind: 'overlay', overlays: made.overlays } })
    if (made.left) queueMicrotask(() => setNotice(t.app.main.pasteStaysOnPage))
  }

  /** Strg+C and Strg+X on chosen foil objects (pending areas stay out, as with Duplizieren). Marked text, fields and dialogs
   *  keep the browser's copy; in a chosen textbox's own field a caret alone copies the box. */
  const copied = (owner: KeyOwner, target: Element | null, cut: boolean) => {
    if (owner.kind === 'dialog' || owner.kind === 'sourceText' || sourceTextOpen) return null
    const chosen = selectedIds(selection)
    const field = target instanceof HTMLTextAreaElement && target.closest('.textbox') && target.selectionStart === target.selectionEnd ? target : null
    if (owner.kind === 'field' && (cut || !field || chosen.length !== 1)) return null
    if (owner.kind !== 'object' && owner.kind !== 'field' && !(window.getSelection()?.isCollapsed ?? true)) return null
    if (!chosen.length || objects.layerOf(chosen) !== 'overlay') return null
    return { chosen, items: store.state.overlays.filter(item => chosen.includes(item.id)).map(item => field && isTextbox(item) ? { ...item, text: field.value } : item) }
  }
  const copyFrom = (event: ClipboardEvent, data: DataTransfer, owner: KeyOwner, target: Element | null) => {
    const cut = event.type === 'cut'
    const what = copied(owner, target, cut)
    if (!what) return
    const { chosen, items } = what
    if (cut) {
      // Strg+X deletes: only where Delete may, else the reason (or nothing, where there are no tools at all).
      const answer = mode.availability()
      if (answer.kind !== 'available' || busy || pageBusy) {
        event.preventDefault()
        if (answer.kind === 'locked') setError(say(answer.reason))
        return
      }
    }
    event.preventDefault()
    objectClipboard.copy(items, items[0].pageId, data)
    if (cut) settle(objects.remove(chosen, 'cut'), 'key')
  }

  useEffect(() => {
    // The focus decides, as for keys; a key's clipboard event may be sent to the body or a text selection instead.
    const ownerOf = (event: Event) => {
      const target = document.activeElement && document.activeElement !== document.body ? document.activeElement : event.target instanceof Element ? event.target : null
      return { target, owner: keyOwner(focusFacts(target)) }
    }
    const onClipboard = (event: ClipboardEvent) => {
      const data = event.clipboardData
      if (!data || !pdf || event.defaultPrevented) return
      const { target, owner } = ownerOf(event)
      if (event.type === 'paste') pasteFrom(event, data, owner)
      else copyFrom(event, data, owner, target)
    }
    // Safari offers Cmd+C, Cmd+X and Cmd+V outside a text field only when the page says it takes them, in these events
    // (Chromium sends them for its context menu only). Said only where the copy, cut or paste that follows is the app's.
    const offer = (event: Event) => {
      if (!pdf || event.defaultPrevented) return
      const { target, owner } = ownerOf(event)
      if (event.type === 'beforepaste' ? pasteTaken(owner) : copied(owner, target, event.type === 'beforecut')) event.preventDefault()
    }
    const kinds = ['copy', 'cut', 'paste'] as const, offers = ['beforecopy', 'beforecut', 'beforepaste'] as const
    for (const kind of kinds) document.addEventListener(kind, onClipboard)
    for (const kind of offers) document.addEventListener(kind, offer)
    return () => {
      for (const kind of kinds) document.removeEventListener(kind, onClipboard)
      for (const kind of offers) document.removeEventListener(kind, offer)
    }
  })

  // Where the mouse is, and the spot last chosen by a press on free paper (T36).
  useEffect(() => {
    const moved = (event: PointerEvent) => { pointerRef.current = event.pointerType === 'touch' ? null : { x: event.clientX, y: event.clientY } }
    const left = (event: PointerEvent) => { if (!event.relatedTarget) pointerRef.current = null }
    const pressed = (event: PointerEvent) => {
      if (!event.isPrimary || event.button !== 0 || pressOf(event, { tool }).kind !== 'paper') return
      const at = pageAt(event.clientX, event.clientY), page = at && store.state.pages?.[at.pageIndex]
      if (at && page) chosenSpotRef.current = { pageId: page.id, point: at.point, sameDocument: session.watch().sameDocument }
    }
    document.addEventListener('pointermove', moved, true)
    document.addEventListener('pointerdown', pressed, true)
    document.addEventListener('pointerout', left, true)
    return () => {
      document.removeEventListener('pointermove', moved, true)
      document.removeEventListener('pointerdown', pressed, true)
      document.removeEventListener('pointerout', left, true)
    }
  })

  // The page flows report here while the page manager is closed (a pasted PDF, T36); the open manager takes them over.
  const pagesTold = useRef<(outcome: PagesOutcome) => void>(() => undefined)
  useEffect(() => {
    pagesTold.current = outcome => {
      const said = saidOf(outcome)
      if (outcome.kind === 'done' && outcome.what === 'insert') {
        setNotice(said.text)
        revealPageRef.current = outcome.first ?? null
        return
      }
      if (!said.problem) return
      const text = outcome.kind === 'failed' ? errorText(outcome.error, said.text) : said.text
      addProblem(pdfPasteRef.current ? `${pdfPasteRef.current}: ${text}` : text)
    }
  })
  useLayoutEffect(() => {
    if (pageManagerOpen) return
    const screen: PagesScreen = {
      snapshot: () => session.snapshot(),
      download: () => undefined,
      pending: change => mode.pageChange(change),
      told: outcome => pagesTold.current(outcome),
    }
    pagesSession.attach(screen)
    return () => pagesSession.detach(screen)
  }, [mode, pageManagerOpen, pagesSession, session])

  // Global shortcuts. While a textarea is focused, it keeps its own editing
  // keys (Escape goes to the box's grip there, see TextboxView).
  useKeys('late', KEY_ORDER.editor, (event, owner) => {
      const target = event.target as HTMLElement
      if (owner.kind === 'dialog') return
      // In Text ändern, Strg+F searches like in the editor: the mode ends first (with its own questions).
      if (sourceTextOpen && pdf && !busy && !pageBusy && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault()
        openSearch()
        return
      }
      // Pages that could not be rebuilt: undo and redo stay, they lead back (T35.2).
      if (pageState.kind === 'failed' && !sourceTextOpen && !busy && owner.kind !== 'field' && (event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase()
        if (key === 'z' || key === 'y') { event.preventDefault(); if (key === 'y' || event.shiftKey) store.redo(); else store.undo() }
        return
      }
      if (sourceTextOpen || busy || pageBusy || (pageManagerOpen && cropActive)) return
      if (pdf && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==='f') {
        event.preventDefault();openSearch();return
      }
      // A lifted foil is only looked at: Escape lays it back, nothing else edits.
      if (lifted) {
        if (event.key === 'Escape' && owner.kind !== 'field') {
          event.preventDefault()
          lift.land()
          // The banner goes with its button: the focus goes back to the way the foil was lifted.
          if (target.closest('.lift-banner') || target === document.body) focusLiftAgain(foilButtonRef.current)
        }
        return
      }
      const shortcut = (event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey ? event.key.toLowerCase() : null
      // Strg+A selects everything on the page (T26.16); in the page's text it still selects the text.
      if (shortcut === 'a' && owner.kind !== 'field' && !target.closest('.textLayer, [role="toolbar"]')) {
        const own = target.closest<HTMLElement>('.pages .page[data-page-index]')
        const page = store.state.pages?.[own ? Number(own.dataset.pageIndex) : visiblePageIndex()]
        if (!page) return
        event.preventDefault()
        const items = selectableItems(store.state.overlays, store.state.redactions)
        const marksOnly = !items.some(item => item.pageId === page.id && item.layer === 'overlay')
        const layer = marksOnly || (selectionLayer(store, selection) === 'redaction' && selection.kind !== 'none') ? 'redaction' : 'overlay'
        mode.settle('select', { keep: layer === 'redaction' ? 'redact' : undefined })
        setSelection(selectAll(items, page.id, layer))
        return
      }
      if (owner.kind === 'field') return
      if (event.key === 'Escape') {
        // A grip or group frame goes with the selection: the focus stays on the page (T28.1). What stays drawn, a pin
        // or the object itself, keeps it.
        const page = reachesChosen(owner, selectedIds(selection)) ? target.closest('.pages .page') : null
        // The page's focus anchor depends on the tool, so the switch is drawn before the focus moves.
        flushSync(() => mode.settle('select', { select: null }))
        window.getSelection()?.removeAllRanges()
        if (page && !(target.isConnected && target === document.activeElement)) keepFocusOnPage(page)
        return
      }
      // Arrows, Delete and Alt+Bild↓/Bild↑ reach what is chosen while it, or its group's frame, has the focus: one intent each (T32.2).
      const chosenIds = selectedIds(selection)
      if (chosenIds.length && reachesChosen(owner, chosenIds)) {
        if (event.altKey && (event.key === 'PageDown' || event.key === 'PageUp')) {
          event.preventDefault()
          const next = objects.pageIndexOf(chosenIds) + (event.key === 'PageDown' ? 1 : -1)
          if (next >= 0 && next < (store.state.pages?.length ?? 0)) pageCarry.carry(chosenIds, next, { reveal: true })
          return
        }
        if (event.key === 'Delete' || event.key === 'Backspace') {
          event.preventDefault()
          settle(objects.remove(chosenIds), 'key')
          return
        }
        // Pending areas keep Ctrl/⌘ + arrow for the browser, as they did before T32.2.
        const step = objects.layerOf(chosenIds) === 'redaction' && (event.ctrlKey || event.metaKey) ? null : arrowStep(event)
        if (step) {
          event.preventDefault()
          objects.nudge(chosenIds, step)
          return
        }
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
  })

  const lock = (action: LockedAction) => lockReason({
    pages: pageState.kind, pendingPageChange, redactionsPending: redactions.length > 0, pagesOpen: pageManagerOpen, hasPages: !!documentPages?.length, lifted,
  }, action)
  const commandLock = (command: BarCommand) => reasonOf(mode.availability(command))

  /** One path for bar clicks, „Mehr“ and single keys, so all three behave alike; the mode makes the switch. */
  const runCommand = useCallback((command: BarCommand, via: 'pointer' | 'key'): CommandOutcome => {
    const outcome = mode.command(command, via)
    if (outcome.kind === 'absent' || outcome.kind === 'locked') return outcome
    // Another tab or tool puts the phone's foil sheet away (T25.4); a focus inside the sheet goes to the chosen tab.
    if (phoneLayout && foilOpen) {
      setFoilChoice({ open: false, phone: true })
      if (document.activeElement?.closest('#foil-panel')) focusOn({ kind: 'command', command }, foilButtonRef.current)
    }
    if (outcome.kind === 'opened') setSourceByKey(outcome.byKey)
    return outcome
  }, [foilOpen, mode, phoneLayout])

  /** A signature from the pad or the memory waits for a click on a page or Enter. */
  const armSignature = useCallback((signature: Signature) => {
    mode.armSignature(signature)
    setNotice(t.app.main.signatureReady)
  }, [mode])
  /** „Tresor zurücksetzen …“: everything encrypted in this browser goes, after asking (docs/unumkehrbare-aktionen.md). */
  const resetVault = useCallback(async () => {
    // The vault asked about; one set up meanwhile in another tab is not deleted by this answer.
    const asked = vault.vaultId
    if (!await askConfirm({
      title: t.vault.resetTitle,
      message: t.vault.resetMessage,
      confirmLabel: t.vault.resetConfirm,
      danger: true,
    })) return
    if (await vault.reset(asked)) setNotice(t.vault.resetDone)
  }, [askConfirm, vault])
  const leftoverWords = useMemo(() => {
    if (leftovers.state.kind !== 'present' && leftovers.state.kind !== 'moving' && leftovers.state.kind !== 'deleting') return null
    const { drafts: old, signature, stamps } = leftovers.state.leftover
    return [old.length ? t.vault.leftoverDrafts(old.length) : null, signature ? t.vault.leftoverSignature : null, stamps ? t.vault.leftoverStamps(stamps) : null]
      .filter(Boolean).join(', ')
  }, [leftovers.state])
  const encryptLeftovers = useCallback(async () => {
    if (!await requestVault()) return
    const handle = vault.handle
    if (handle) await leftovers.encrypt(handle)
    if (leftovers.state.kind === 'none') setNotice(t.vault.leftoversMoved)
  }, [leftovers, requestVault, vault])
  const deleteLeftovers = useCallback(async () => {
    if (!leftoverWords || !await askConfirm({
      title: t.vault.deleteLeftoversTitle,
      message: t.vault.deleteLeftoversMessage(leftoverWords),
      confirmLabel: t.vault.deleteLeftoversConfirm,
      danger: true,
    })) return
    if (await leftovers.deleteAll()) setNotice(t.vault.leftoversDeleted)
  }, [askConfirm, leftoverWords, leftovers])
  const deleteSavedSignature = useCallback(async () => {
    mode.signStep(null)
    if (!await askConfirm({
      title: t.app.main.deleteSignatureTitle,
      message: t.app.main.deleteSignatureMessage,
      confirmLabel: t.app.main.deleteSignatureConfirm,
      danger: true,
    })) return
    await signatureMemory.remove()
    if (signatureMemory.state.kind === 'none') setNotice(t.app.main.signatureDeleted)
  }, [askConfirm, mode, signatureMemory])

  const placingTool = mode.placing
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
    if (tool === 'signature' || tool === 'stamp') {
      place(tool, { at: { pageId: page.id, page: size, point: center, via: 'key' } })
      return
    }
    if (!isPlaceableTool(tool)) return
    const held = mode.takeHeldSelection()
    const spot = tool === 'text' ? textSpot({
      middle: center, pageSize: size, glyphs, lines,
      view: seen ? pageView(rect, view, zoom) : { left: 0, top: 0, right: size.width, bottom: size.height },
      selection: (element && rect ? selectedTextEnd(element, rect, zoom) : null) ?? (held?.pageIndex === index ? held.end : null),
    }) : null
    const point = spot?.point ?? center
    // Like a click (T26.14): a new textbox takes the size and font of the text around the spot it lands on.
    const style = newTextStyle(textStyle, textSource, surroundingStyle(glyphs, { x: point.x, y: size.height - point.y }))
    const { done } = place(tool, { at: { pageId: page.id, page: size, point, via: 'key' }, settings: { textStyle: style } })
    if (done && spot) { window.getSelection()?.removeAllRanges(); setNotice(say(textSpotNotice(spot.at, index + 1))) }
  }, [loadText, mode, pageElement, place, scrollerBox, store, textSource, textStyle, tool, visiblePageIndex, zoom])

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

  useKeys('late', KEY_ORDER.shortcuts, (event, owner) => {
      const target = event.target instanceof HTMLElement ? event.target : null
      // The page, an object on it without its own controls (a shape just set), or the active tool's button.
      const onPlace = !target || target === document.body || target.matches('.toolbar .bar-tasks [aria-pressed="true"]') ||
        (!!target.closest('.pages') && !target.closest(`button, a[href], ${EDITABLE}`))
      const action = resolveShortcut(event, {
        documentOpen: !!pdf && !busy,
        tools: mode.availability().kind,
        typing: owner.kind === 'field',
        blocked: owner.kind === 'dialog',
        modal: !!document.querySelector('dialog:modal'),
        textBoxSelected: !!selectedId && store.state.overlays.some(overlay => overlay.id === selectedId && isTextbox(overlay)),
        singleKeys: singleKeys.on,
        placing: placingTool && onPlace,
      })
      if (!action) return
      // A letter or „?“ right after a press on the page is text that found no field; F1 is never text.
      if (action.type === 'command' || (action.type === 'help' && event.key !== 'F1')) {
        if (mode.letterPressed() === 'held') {
          event.preventDefault()
          return
        }
      }
      event.preventDefault()
      if (event.repeat) return
      if (action.type === 'save') {
        // The text being typed is saved with the rest (TypedText, T34.2); the field keeps the focus.
        void onManualSave()
      } else if (action.type === 'help') openHelp(action.topic)
      else if (action.type === 'place') void placeByKey(target)
      else {
        const outcome = runCommand(action.command, 'key')
        if (outcome.kind === 'locked') explainLockedKey(action.command, say(outcome.reason))
      }
  })
  // A press on the page may be meant to open a field or a note: letters typed next are not tool keys. Esc, Tab or a press elsewhere free them.
  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('.tool-switch-note')) return
      mode.pressed(!!target?.closest('.pages'))
    }
    // Typing on keeps the hold, so a word typed after the click never turns into tools; a pause ends it.
    const onKeyDown = (event: KeyboardEvent): void => mode.keyTyped(event.key, !event.ctrlKey && !event.metaKey && !event.altKey)
    window.addEventListener('pointerdown', onPointerDown, true)
    const stopKeys = keyRouter.add({ phase: 'early', order: KEY_ORDER.hold, handle: onKeyDown })
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true)
      stopKeys()
    }
  }, [mode])
  // The hint goes after a few seconds, but not while the pointer rests on it or its button has the focus.
  useEffect(() => {
    if (toolHint.kind === 'none') return
    let timer = 0
    const later = () => {
      timer = window.setTimeout(() => {
        if (document.querySelector('.tool-switch-note:is(:hover, :focus-within)')) later()
        else mode.clearHint()
      }, TOOL_HINT_MS)
    }
    later()
    return () => window.clearTimeout(timer)
  }, [mode, toolHint])
  const undoToolKey = useCallback(() => {
    if (mode.undoSwitch())
      focusOn(focusGoalOf({ kind: 'switchUndone' }, []))
  }, [mode])
  // Another tab of this browser changed the setting: follow it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === SINGLE_KEYS_KEY) setSingleKeys(loadSingleKeys(browserStorage())) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  const jumpToPage = useCallback((index: number) => {
    if (viewport.jumpToPage(index)) setCurrentPage(index)
  }, [setCurrentPage, viewport])
  // „Danach Text erkennen“ after a scan (T39.10): the recognition dialog opens once the scanned pages are drawn.
  useEffect(() => {
    const wanted = ocrAfterScan.current
    if (!wanted || !pdf || pageState.kind !== 'shown' || (wanted.name && pdf.fileName !== wanted.name) || (documentPages?.length ?? 0) < wanted.first + wanted.count) return
    ocrAfterScan.current = null
    views.openDialog('ocr', wanted.first)
  })
  // The first pasted page is shown once the pages are drawn anew.
  useEffect(() => {
    const id = revealPageRef.current
    const index = id && pageState.kind === 'shown' ? documentPages?.findIndex(page => page.id === id) ?? -1 : -1
    if (index < 0) return
    revealPageRef.current = null
    jumpToPage(index)
  }, [documentPages, jumpToPage, pageState.kind])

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
  }, [ghostResting, restGhost, setCurrentPage, visiblePageIndex])
  useEffect(() => () => cancelAnimationFrame(scrollFrame.current), [])

  // Pages laid out at a new zoom: the reading place held for it goes back to the top of the view.
  useLayoutEffect(() => viewport.drawn(), [viewport, zoom])
  /** Opening the foil panel on a narrow desktop fits the page into the room left, unless it was zoomed in past the width on purpose; closing gives that zoom back. */
  const fitForPanel = useCallback((open: boolean) => viewport.panel(open, () => {
    const panel = document.querySelector<HTMLElement>('.editor-body > .foil-panel')
    if (!panel?.parentElement) return null
    // Below 1024 px the page rail gives its room to the open panel (app.css).
    const rail = panel.parentElement.querySelector<HTMLElement>(':scope > .page-rail')
    const railRoom = rail && window.matchMedia(RAIL_YIELDS).matches ? rail.offsetWidth : 0
    return parseFloat(getComputedStyle(panel.parentElement).getPropertyValue('--foil-panel-w')) - panel.offsetWidth - railRoom
  }), [viewport])
  const fitWidth = useCallback(() => viewport.fitWidth(), [viewport])
  // A newly opened document that is wider than the screen (phones) starts fitted to its width, measured from the laid-out
  // scroller before the first page paints at the wrong size. The same document loaded again keeps its fit.
  useLayoutEffect(() => viewport.loaded(pdf ?? null, activeDraftId), [activeDraftId, documentPages, pdf, viewport])

  // Crossing the phone width fits the page again: narrower only shrinks, wider undoes a phone fit.
  useEffect(() => {
    const phone = window.matchMedia(`(max-width: ${PHONE_WIDTH}px)`)
    let frame = 0
    const change = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => viewport.phoneChanged(phone.matches))
    }
    phone.addEventListener('change', change)
    return () => { phone.removeEventListener('change', change); cancelAnimationFrame(frame) }
  }, [viewport])

  // A fitted page is fitted again when its room changes (window, panel, rail), in „Text ändern“ too; a zoom set by hand stays (T23.6).
  const refit = useRef(() => {})
  const sourceRefit = useRef<ParagraphRefit | null>(null)
  useLayoutEffect(() => {
    refit.current = () => {
      if (pageManagerOpen || tableOpen) return
      // A paragraph zoomed in „Text ändern“ stays zoomed, fitted to the new width (T26.14).
      viewport.roomChanged(sourceTextOpen ? sourceRefit.current : null)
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


  const onSearchJump = useCallback((hit: SearchHit) => {
    if (!hit.polygons[0]?.length) return
    const panel = workspaceRef.current?.querySelector<HTMLElement>('.search-window')?.getBoundingClientRect()
    viewport.showPoint(hit.pageIndex, polygonCenter(hit.polygons[0]), { panel: panel && screenRectOf(panel), start: 'now' })
  }, [viewport])

  // Before the first frame where possible: back from Text ändern the page stands where that view left it (T26.9).
  useLayoutEffect(() => {
    const index = views.returnPage
    if (index === null || pageManagerOpen || sourceTextOpen || tableOpen || pageBusy || !pdf) return
    return viewport.returnTo(index, views.handedTop, () => views.returned())
  }, [pageManagerOpen, sourceTextOpen, tableOpen, pageBusy, pdf, viewport, views])

  const jumpToIssue = useCallback((issue: TextIssue) => {
    setExportDialogOpen(false)
    views.showDocument()
    mode.settle('select', { select: issue.overlayId })
    viewport.revealPage(issue.pageIndex, 'center')
  }, [mode, viewport, views])
  /** Selects what the page can select and brings its place into view. It reads the pages and zoom as they are now,
   *  so it can go on after Text ändern has ended. */
  const showItem = useCallback((item: FoilItem) => {
    lift.land()
    const page = store.state.pages?.[item.pageIndex]
    if (!page) return
    const selectable = item.target.type === 'redaction' ? item.target.id
      : item.target.type === 'overlay' && item.target.ids.length === 1 && item.kind !== 'watermark' ? item.target.ids[0] : null
    // A drawing is chosen as a whole, like a press on one of its lines (T27.7).
    const drawing = item.kind === 'ink' && item.target.type === 'overlay' ? item.target.ids : null
    mode.settle('select', { keep: item.kind === 'comment' ? 'comment' : undefined, ...(drawing ? {} : { select: selectable }) })
    if (drawing) { setPicking(NOT_PICKING); setSelection(selectIds(drawing)) }
    // The focus goes along to the object, so the arrow keys move it (T28.1); a comment opens its note, the phone's sheet keeps it.
    focusOn(focusGoalOf({ kind: 'jumped', what: item.kind === 'ink' ? 'ink' : item.kind === 'comment' ? 'comment' : 'other', id: selectable, pageIndex: item.pageIndex, phone: isPhoneLayout() }, store.state.overlays))
    viewport.showPoint(item.pageIndex, pageToText(item.at, pageSize(page).height))
  }, [lift, mode, store, viewport])
  /** From the foil list to the edit; from Text ändern only once it has ended. */
  const jumpToItem = useCallback((item: FoilItem) => {
    if (item.target.type === 'draft') { sourceSession.openDraft(item.target.key); return }
    if (item.kind === 'watermark' && views.main !== 'sourceText') { lift.land(); views.openDialog('watermark', item.pageIndex); return }
    if (views.main !== 'sourceText') { showItem(item); return }
    void leaveSource().then(left => { if (left && views.main !== 'sourceText') showItem(item) })
  }, [leaveSource, lift, showItem, sourceSession, views])
  /** „Als Textfeld darüberlegen“ from Text ändern: the new textbox, selected in the document. */
  const laidOver = useCallback((id: string) => mode.backToDocument('select', id), [mode])
  /** „Kommentar #2 zeigen“ from Text ändern (which has ended): the edit selected in the document, a comment with its note open and its pin focused. */
  const showEdit = useCallback((id: string) => {
    const item = foil.find(entry => entry.target.type === 'redaction' ? entry.target.id === id : entry.target.type === 'overlay' && entry.target.ids.includes(id))
    if (!item) return
    jumpToItem(item)
    if (item.kind !== 'comment') return
    // The pin comes with its page, which waits for the PDF worker after the view switch.
    focusOn({ kind: 'object', id })
  }, [foil, jumpToItem])
  /** A page Text ändern cannot change: continue with the text tool on it. */
  const textToolOn = useCallback((pageIndex: number) => {
    mode.backToDocument('text', null)
    viewport.revealPage(pageIndex, 'start')
  }, [mode, viewport])
  const removeLabel = useCallback((item: FoilItem): string | null => {
    if (item.kind === 'comment') return t.app.main.removeComment(item.number ?? 0)
    // „Zeichnung löschen“ is the drawing bar's button for all drawings; the panel removes this one (T28.3).
    if (item.kind === 'ink') return t.app.main.removeDrawing
    if (item.target.type === 'overlay' || item.target.type === 'redaction') return t.app.main.removeNamed(sayText(item.title))
    return null
  }, [])
  const removeItem = useCallback((item: FoilItem) => {
    if (lift.state.kind !== 'laid') return
    const ids = item.target.type === 'redaction' ? [item.target.id] : item.target.type === 'overlay' ? item.target.ids : null
    if (ids) settle(objects.remove(ids, 'foilPanel'), 'list')
  }, [lift, objects, settle])
  const toggleFoil = useCallback((open: boolean) => {
    setFoilChoice({ open, phone: isPhoneLayout() })
    if (!isPhoneLayout()) fitForPanel(open)
    if (window.innerWidth > PHONE_WIDTH) saveFoilPanel(browserStorage(), open)
    // A phone sheet takes the focus while open and gives it back to its counter.
    else focusOn(open ? { kind: 'foilSheet' } : foilButtonRef.current)
  }, [fitForPanel])
  const toggleLift = useCallback(() => {
    if (lift.state.kind !== 'laid') { lift.land(); return }
    mode.settle('select', { select: null })
    window.getSelection()?.removeAllRanges()
    lift.lift(store.state.pages, session.original)
    // A phone sheet would hide the original and the way back (T25.4): it closes. On every width the banner takes the focus (T26.13).
    if (phoneLayout && foilOpen) setFoilChoice({ open: false, phone: true })
    focusOn(focusGoalOf({ kind: 'lifted' }, []))
  }, [foilOpen, lift, mode, phoneLayout, session, store])
  /** „Folie wieder auflegen“ in the banner: the banner goes, the focus goes back to the foil's switch or counter. */
  const landFromBanner = useCallback(() => {
    lift.land()
    focusLiftAgain(foilButtonRef.current)
  }, [lift])
  useEffect(() => () => lift.reset(), [lift])
  /** Text from search or a selection becomes pending areas: one command, nothing applied yet. */
  const toolsLock = reasonOf(mode.availability())
  const textRedactLock = toolsLock ?? (redactionBusy ? t.app.main.redactionRunning : null)
  const markText = useCallback((targets: RedactionTarget[]) => pending.markText(targets, redactionFill), [pending, redactionFill])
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
  const chooseMade = useCallback((made: readonly { id: string; pageId: string }[]) => {
    if (!made[0]) return
    setSelection(selectIds(made.filter(item => item.pageId === made[0].pageId).map(item => item.id)))
    focusOn(focusGoalOf({ kind: 'made', ids: made.map(item => item.id) }, []))
  }, [])
  const redactSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const marks = markText(targets.map(target => wordKeep === 'initials' ? { ...target, keep: wordKeep } : target)), added = marks.length
      window.getSelection()?.removeAllRanges()
      // The button goes with the selection: the areas are chosen, so a fill reaches all of them.
      chooseMade(marks)
      setNotice(added
        ? t.app.main.marked(added)
        : t.app.main.alreadyMarked)
    }).catch(() => setError(t.app.main.selectionNotMarked))
  }, [markText, selectedTargets, chooseMade, wordKeep])
  /** „Markieren“ at a selection: one Textmarker per selected line, as one command. */
  const markSelection = useCallback(() => {
    void selectedTargets()?.then(targets => {
      if (!targets) return
      const markers = targets.flatMap(target => bandMarkers(selectionBands(target.polygons), target.pageId, target.size.height, markerStyle))
      window.getSelection()?.removeAllRanges()
      if (!markers.length) return
      place('markText', { made: { kind: 'overlay', overlays: markers } })
    }).catch(() => setError(t.app.main.selectionNotHighlighted))
  }, [selectedTargets, markerStyle, place])
  /** „Zeile/Wort ganz abdecken“: every area that cuts text grows over its lines and words, as one command. */
  const coverCutLines = useCallback(() => {
    void pending.cover().catch(() => setError(t.app.main.pageTextUnreadable))
  }, [pending])
  // From the export: undo the redaction just applied; the module covers the cut words once the restored pages show.
  const repairRedaction = useCallback(() => {
    setExportDialogOpen(false)
    pending.repair()
  }, [pending])
  const repaired = redaction.phase.kind === 'repaired'
  useEffect(() => {
    if (repaired) focusOn(focusGoalOf({ kind: 'repaired' }, []))
  }, [repaired])
  const onApplyRedactions = async () => {
    const draft = session.draft
    if (!draft || redactionBusy || pageBusy) return
    setError(null)
    const outcome = await pending.apply()
    if (outcome.kind === 'applied') {
      mode.settle(outcome.newText.length ? 'text' : 'select', { select: outcome.newText[0]?.id ?? null })
      focusOn(focusGoalOf({ kind: 'applied', ids: outcome.newText.map(item => item.id) }, store.state.overlays))
    }
    else if (outcome.kind === 'failed' && session.draft === draft) setError(outcome.message ? plainProblem(outcome.message, t.app.main.nothingRedacted).text : t.app.main.redactionFailed)
  }

  const visibleSave = manualFor(manual, activeDraftId)
  const lastSavedAt = drafts.find(draft => draft.id === activeDraftId)?.updatedAt
  const savedTime = lastSavedAt === undefined ? null : saveTime(lastSavedAt)
  const vaultLine = vaultKind === 'open' ? 'open' : vaultKind === 'none' || (vault.state.kind === 'failed' && !vault.state.method) ? 'none' : 'locked'
  const saveLine = saveStatus({ manual: visibleSave.kind === 'none' ? null : visibleSave.kind, auto: autoSaveFor(autoSave, activeDraftId), time: savedTime, heldForPages, pending: savePending, vault: vaultLine,
    edited: exportChange(store.state, store.canUndo, session.draft?.asOpened) !== 'unchanged' })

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
    { label: t.fileMenu.open, onSelect: () => fileInputRef.current?.click() },
    { label: t.fileMenu.scan, detail: t.fileMenu.scanDetail, lock: lock('managePages'), onSelect: () => setScanTarget({ kind: 'either', gap: visiblePageIndex() + 1 }) },
    { label: t.fileMenu.drafts, onSelect: () => {}, drafts: true },
    { label: t.details.open, onSelect: () => void openDetails() },
    { label: visibleSave.kind === 'saving' ? t.fileMenu.saving : t.fileMenu.save, onSelect: () => void onManualSave(), disabled: visibleSave.kind === 'saving',
      detail: t.fileMenu.saveDetail, ...(showsKeys ? { keys: { shown: t.fileMenu.saveKeys, aria: 'Control+S' } } : {}) },
    { label: t.fileMenu.pages, checked: pageManagerOpen, lock: lock('managePages'),
      onSelect: () => mode.togglePages() },
    { label: t.fileMenu.info, lock: lock('documentDialog'), onSelect: () => views.openDialog('info', visiblePageIndex()) },
    { label: t.fileMenu.labels, lock: lock('documentDialog'), onSelect: () => views.openDialog('labels', visiblePageIndex()) },
    { label: t.fileMenu.watermark, lock: lock('documentDialog'), onSelect: () => views.openDialog('watermark', visiblePageIndex()) },
    ...(showsKeys ? [{ label: t.fileMenu.shortcuts, onSelect: () => setShortcutsOpen(true) }] : []),
    // Phones (T28.6): no row of its own over the tabs, so at most two bars stand at the bottom with form fields too.
    ...(highlightToggle && phoneLayout ? [{ label: t.fileMenu.highlightFields, checked: highlightFields, detail: t.fileMenu.highlightFieldsDetail,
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
    onBackToDocument: () => mode.togglePages(),
    backLock: lock('leavePages'),
    picker,
    onPicker: next => mode.openPicker(next),
    symbol,
    onSymbol: next => { setSymbol(next); mode.takeSymbol() },
    onStamp: chosen => mode.takeStamp(chosen),
    search: {
      open: searchOpen, lock: lock('search'),
      onToggle: () => {
        if (!searchOpen || sourceTextOpen) { openSearch(); return }
        views.toggleSearch(visiblePageIndex()); selectSingle(null)
      },
    },
    zoom: { value: zoom, visible: documentView || sourceTextOpen, onOut: () => viewport.zoomOut(), onIn: () => viewport.zoomIn(), onFit: fitWidth },
    history: {
      undoDisabled: !undoStep,
      redoDisabled: !redoStep,
      lock: lock('history'),
      onUndo: () => sourceSession.stepHistory(false),
      onRedo: () => sourceSession.stepHistory(true),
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
        mode.signStep(null)
        if (restore) focusOn(focusGoalOf({ kind: 'signing' }, []))
      },
      onSetSaved: () => {
        if (!signatureMemory.saved) return
        armSignature(signatureMemory.saved)
        // The menu is gone: back on „Unterschreiben“, where Enter sets the signature.
        focusOn(focusGoalOf({ kind: 'signing' }, []))
      },
      onNew: () => mode.signStep('pad'),
      onDelete: () => void deleteSavedSignature(),
    },
    onHelp: () => openHelp(null),
  } : null

  const foilShown = (documentView && !pageBusy) || (!!pdf && sourceTextOpen)
  /** Skip links for long documents: every page is a stop, so the panel and the status line would come far behind. */
  const skipTo = (goal: FocusGoal) => (event: MouseEvent) => {
    event.preventDefault()
    const target = goalElement(goal)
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
      {saveLine.problem && <button type="button" className="save-retry"
        onClick={() => { if (heldForPages) session.retryPages(); else void onManualSave() }}>{t.app.main.retry}</button>}
      {vaultLine !== 'open' && <button type="button" className="save-retry vault-open" onClick={() => void requestVault()}>
        {vaultLine === 'none' ? t.vault.setUp : t.vault.unlock}</button>}
      {appUpdate.state.kind === 'ready' && <span className="app-update">{t.appUpdate.ready}
        <button type="button" className="save-retry" data-tip={t.appUpdate.reloadTip} onClick={() => void appUpdate.apply()}>{t.appUpdate.reload}</button></span>}
    </p>
    <details className="save-details">
      <summary data-tip={t.app.main.saveDetailsTip}><span className="save-details-label">{t.app.main.saveDetails}</span><Icon name="chevron-up" size={16} /><Icon name="info" size={18} className="save-details-info" /></summary>
      <p>{phoneLayout && saveLine.at && <span className="save-details-time">{t.app.main.lastSaved(saveLine.at)}</span>}{t.app.main.draftsEncrypted}
        {/* Phones: the note stands under the head, the link with it (in the head row it lay over the file name). */}
        {phoneLayout && <span className="save-details-more"><HelpLink topic="datenschutz" /></span>}</p>
      {!phoneLayout && <HelpLink topic="datenschutz" />}
    </details>
  </>

  const helpOpen = help.kind === 'open'
  const helpPanel = helpOpen && <HelpPanel open={help} singleKeys={singleKeys.on} onClose={closeHelp} onShortcuts={() => setShortcutsOpen(true)} />

  return (
    <OpenHelpContext.Provider value={openHelp}>
    <VaultContext.Provider value={vaultContext}><DetailsContext.Provider value={detailList}>
    <PendingRedactionsContext.Provider value={pending}>
    <PageCarryContext.Provider value={pageCarry}>
    <div className="app" onDragOverCapture={event=>{if(event.dataTransfer.types.includes('Files')){event.preventDefault();event.dataTransfer.dropEffect='copy'}}}
      onDropCapture={event=>{
        const files=Array.from(event.dataTransfer.files)
        if(!files.length)return
        if(exportDialogOpen){event.preventDefault();event.stopPropagation();return}
        const pdfFiles=files.filter(file=>file.type==='application/pdf'||/\.pdf$/i.test(file.name))
        if(!pdfFiles.length && (event.target as HTMLElement).closest('.page') && files.every(file=>/^image\/(png|jpeg)$/.test(file.type)))return
        event.preventDefault();event.stopPropagation()
        if(busy||pageBusy||cropActive)return
        if(files.length!==1||pdfFiles.length!==1){setError(t.app.main.dropOnePdf);return}
        void onOpenFile(pdfFiles[0])
      }}>
      {pdf && <div className="skip-links" inert={exportDialogOpen || busy}>
        {/* On phones the panel is a sheet: the link goes to its counter. */}
        {foilShown && <a href="#foil-panel" onClick={skipTo({ kind: 'foilPanel' })}>{t.app.main.skipFoil}</a>}
        <a href="#draft-save-status" onClick={skipTo({ kind: 'saveStatus' })}>{t.app.main.skipStatus}</a>
      </div>}
      <TopBar inert={exportDialogOpen || busy} document={barDocument} help={{ open: helpOpen, onOpen: () => { if (helpOpen) closeHelp(); else openHelp(null) } }} searchButtonRef={searchButtonRef} foilButtonRef={foilButtonRef}
        saveStatus={phoneLayout ? saveStatusLine : undefined}
        drafts={{
          drafts, activeDraftId, loadingDraftId, error: draftsError, onMenuOpen: onDraftsMenuOpen,
          onOpenDraft: id => void onOpenDraft(id), onDeleteDraft, onNewPdf: () => fileInputRef.current?.click(),
          vault: vaultLine === 'open' ? undefined : { note: vaultLine === 'none' ? t.vault.noneNote : t.vault.lockedNote,
            action: vaultLine === 'none' ? t.vault.setUp : t.vault.unlock, onAction: () => void requestVault() },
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
      {pdf&&!pageManagerOpen&&!lifted&&(tool==='redact'||redactions.length>0)&&<RedactionBar marks={redactions} fill={chosenMarks[0]?.fill??redactionFill} onFill={fill=>{setRedactionFill(fill);pending.recolor(chosenMarks.map(m=>m.id),fill)}} selected={chosenMarks.length>0} chosen={chosenMarks.map(m=>m.id)} onRemove={()=>settle(objects.remove(chosenMarks.map(m=>m.id)))} onClear={()=>{pending.clear();mode.settle('select',{select:null})}} onApply={()=>void onApplyRedactions()} busy={redactionBusy||pageBusy} confirming={redaction.phase.kind==='confirming'} onConfirming={open=>pending.confirm(open)} run={redaction.run} plan={redaction.plan} impact={redaction.impact} cut={redaction.cut.count} cutKind={redaction.cut.kind} onCoverLines={coverCutLines} onCoverResidues={()=>pending.coverResidues()} notice={redaction.notice}
        onFindWords={() => { if (!searchOpen) openSearch() }} onFindSensitive={() => views.openDialog('sensitive', visiblePageIndex())} wordKeep={wordKeep} onWordKeep={setWordKeep}/>}
      {redactionBusy&&<p role="status" className="redaction-notice">{t.app.main.redactionApplying}</p>}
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
      {signatureCheck === 'signed' && <p role="status" className="hint">{t.app.main.signedDocument}</p>}
      {sizeWarning && !error && (
        <p role="status" className="hint">
          <Icon name="warning" size={18} className="status-icon" />{t.app.main.largeFile}
        </p>
      )}
      {pdf && openingFile && <OpeningStatus className="hint" onCancel={() => { session.cancelOpening(); focusOn({ kind: 'page', pageIndex: 0 }) }} />}
      <p className="visually-hidden" role="status">{notice}</p>
      <p className="visually-hidden selection-announcement" aria-live="polite">{announced}</p>
      {keyHint.region}
      {pdf && <ToolSwitchNote hint={toolHint} onUndo={undoToolKey} />}
      {pdf && <LockNote shown={lockNoteShown} onMore={() => { closeLockNote(); openHelp('text-aendern') }} onClose={closeLockNote} />}
      <TooltipLayer />
      {!pdf && <div className="start-body">
        <StartPage drafts={drafts} draftsLoaded={draftsLoaded} draftsError={draftsError} loadingDraftId={loadingDraftId}
          openingFile={openingFile} problem={error} notice={notice} focusRecent={focusRecent} onOpenPdf={() => fileInputRef.current?.click()} onCancelOpening={() => session.cancelOpening()}
          onScan={() => setScanTarget({ kind: 'new' })}
          onOpenDraft={id => void onOpenDraft(id)} onDeleteDraft={onDeleteDraft}
          vault={vault.state} onVault={() => void requestVault()} onLockVault={() => vault.lock()} onDetails={() => void openDetails()} onResetVault={() => void resetVault()}
          leftovers={leftovers.state} leftoverWords={leftoverWords} onEncryptLeftovers={() => void encryptLeftovers()} onDeleteLeftovers={() => void deleteLeftovers()} />
        {helpPanel}
      </div>}
      {pdf && <div className="editor-body">
      {pdf && documentView && !pageBusy && pageCount > 0 && <PageRail pdf={pdf} pageCount={pageCount} current={Math.min(currentPage, pageCount - 1)}
        sizes={documentPages?.map(page => pageSize(page)) ?? null} onJump={jumpToPage} notes={railNotes} />}
      {pdf && sourceTextOpen && pageCount > 0 && <PageRail pdf={pdf} pageCount={pageCount} current={Math.min(sourcePage, pageCount - 1)}
        sizes={documentPages?.map(page => pageSize(page)) ?? null} onJump={index => sourceSession.showPageAt(index)} notes={railNotes} />}
      <div className="workspace" ref={workspaceRef} inert={exportDialogOpen || busy}>
        {pdf && searchOpen && !pageManagerOpen && !pageBusy && <SearchWindow pdf={pdf} session={search} onClose={closeSearch} onJump={onSearchJump}
          redactLock={textRedactLock} onRedact={addTextRedactions} wordKeep={wordKeep} onWordKeep={setWordKeep}/>}
        {pdf && pageManagerOpen && originalBytes && <PagesManager nativeWidgets={nativeWidgets} pdf={pdf} store={store} session={pagesSession} snapshot={takeSnapshot} busy={pageBusy} failed={pageState.kind === 'failed'} onPendingChange={onPageChange} initialPage={views.viewedPage} onPage={onViewedPage}
          onScan={gap => setScanTarget({ kind: 'insert', gap })} originalSize={originalBytes.byteLength} />}
        {pdf && sourceTextOpen && originalBytes && <SourceTextPanel store={store} original={originalBytes} zoom={zoom} onZoom={viewport.setZoom} refit={sourceRefit} initialPage={views.viewedPage} initialTop={views.handedTop.kind === 'at' ? views.handedTop.top : undefined} onPage={onSourcePage} onClose={closeSource}
          session={sourceSession} confirm={askConfirm} onTextbox={laidOver} onTextTool={textToolOn} onShowEdit={showEdit} focusFirst={sourceByKey} />}
        {pdf && tableOpen && documentPages && <TablePanel pdf={pdf} pages={documentPages} fileName={pdf.fileName} initialPage={views.viewedPage} blocked={() => lock('export')} onClose={() => views.closeMain()} />}
        {!pageManagerOpen && !sourceTextOpen && !tableOpen && <>
        {pageState.kind === 'building' && <p role="status" className="hint">{t.app.main.pagesUpdating}</p>}
        {pdf && !pageBusy && (
          <DrawingToolbar workspaceRef={workspaceRef} tool={tool} color={strokeColor} width={strokeWidth}
            eraserRadius={eraserRadius} onColor={setStrokeColor} onWidth={setStrokeWidth} onEraserRadius={setEraserRadius}
            canClear={overlays.some(o => isStroke(o) || isMarker(o))}
            onClear={() => { if (store.state.overlays.some(o => isStroke(o) || isMarker(o))) store.dispatch(clearDrawing(store.state.overlays)) }} />
        )}
        {pdf && !pageBusy && shapeBarSubject && <ShapeToolbar
          workspaceRef={workspaceRef} subject={shapeBarSubject}
          onStyle={(kind, next) => { if (kind === 'marker') setMarkerStyle(next); else setShapeStyle(next) }} />}
        {formInfo?.pages === documentPages && !!formInfo?.unsupported.length && <p className="hint" role="status">{t.app.main.unsupportedFields(formInfo.unsupported.join(', '))}</p>}
        {tool === 'signature' && readySignature && !lifted && <div className="lift-banner signature-ready">
          <SignaturePreview signature={readySignature} height={24} />
          <span><span className="on-pointer">{t.app.main.signatureClick}</span><span className="on-touch">{t.app.main.signatureTap}</span>
            <small>{t.app.main.signatureEnter}</small></span>
          <button type="button" onClick={() => mode.settle('select')}>{t.common.cancel}</button>
        </div>}
        {pdf && !pageBusy && !lifted && documentPages && tool !== 'signature' && <FieldBanner session={fieldSuggestions.session} store={store} tool={tool}
          pageId={documentPages[currentPage]?.id} pageIndex={currentPage} pageHeight={documentPages[currentPage] ? pageSize(documentPages[currentPage]).height : 0}
          kind={fieldKind} onKind={setFieldKind} />}
        {lifted && <div className="lift-banner" role="status">
          <Icon name="eye" size={18} />
          <span>{lift.state.kind === 'lifting' ? t.app.main.originalLoading : t.app.main.originalShown}
            {lift.state.kind === 'lifted' && lift.state.problem && <small>{say(lift.state.problem)}</small>}</span>
          <button type="button" onClick={landFromBanner}>{t.app.main.layFoilBack}</button>
        </div>}
        <div className="pages" ref={pagesRef} onScroll={onPagesScroll} data-rebuilding={redactionBusy || undefined} aria-busy={redactionBusy || undefined}>
        {pdf && !pageBusy &&
          (documentPages ?? Array.from({length:pdf.pageCount},(_,index)=>({id:String(index)}))).map((page,index) => {
            const notes = documentPages ? notesOf(pageSize(documentPages[index]), page.id) : undefined
            return (
            <VirtualPage
              // Per opened document, not per draft id: a conflict copy moves the id, and the pages (and what is typed) stay.
              key={`${session.generation}-${page.id}`}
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
              searchHits={searchOpen?search.state.hits.filter(hit=>hit.pageIndex===index):[]}
              activeSearchHit={searchOpen?search.activeHit:undefined}
              redactionFill={redactionFill}
              nativeWidgets={nativeWidgets}
              highlightFields={highlightFields}
              onFormError={setError}
              pageIndex={index}
              pageId={page.id}
              zoom={zoom}
              tool={tool}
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
              onPlace={place}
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
              areaText={redaction.area}
              fieldKind={fieldKind}
              fieldSuggestions={fieldSuggestions}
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
        lifted={false} onJump={jumpToItem} removeLabel={item => (item.target.type === 'draft' ? t.app.main.discardDraft(sayText(item.detail)) : null)}
        onRemove={item => { if (item.target.type === 'draft') sourceSession.discard(item.target.key) }} />}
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
                {t.fileMenu.highlightFields}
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
      {exportDialogOpen && <ExportDialog originalName={session.draft?.name ?? pdf?.fileName ?? t.app.main.exportFallback} change={exportChange(store.state, store.canUndo, session.draft?.asOpened)} summary={[redactedPagesSummary(documentPages ?? []), foilSummary(foil)].filter(Boolean).join(' · ')} notExported={openDraftsNote(sourceTextOpen ? sourceDrafts.length : Object.keys(session.draft?.sourceDrafts ?? {}).length)} confidential={isSecure(store.state)} redaction={redactionCheck(documentPages ?? [])} onRepairRedaction={pending.canRepair ? repairRedaction : undefined} onCancel={()=>{setExportDialogOpen(false);focusIfLost(focusGoalOf({ kind: 'exportClosed' }, []))}} onCheck={checkExport} onJump={jumpToIssue} onPrepare={prepareExport} onImages={prepareImages} pageCount={documentPages?.length ?? 0} onDeliver={deliverExport} canShare={canShare}/> }
      {documentDialog === 'info' && originalBytes && <DocumentInfoDialog original={originalBytes} redacted={isSecure(store.state)} edit={store.state.metadata} onApply={edit => store.dispatch(setMetadataCommand(store.state.metadata, edit))} onClose={() => views.closeDialog()} />}
      {documentDialog === 'labels' && pdf && <PageLabelsDialog pdf={pdf} store={store} onClose={() => views.closeDialog()} />}
      {documentDialog === 'watermark' && pdf && <WatermarkDialog pdf={pdf} store={store} startPage={views.viewedPage} onClose={() => views.closeDialog()} />}
      {documentDialog === 'sensitive' && pdf && documentPages && <SensitiveDialog pdf={pdf} pages={documentPages} wordKeep={wordKeep} onWordKeep={setWordKeep} lock={textRedactLock}
        onMark={targets => { const added = addTextRedactions(targets); setNotice(added ? t.app.main.marked(added) : t.app.main.alreadyMarked); return added }} onClose={() => views.closeDialog()} />}
      {documentDialog === 'ocr' && pdf && <OcrDialog pdf={pdf} store={store} initialPage={views.viewedPage} initialRange={ocrRange ?? undefined} onClose={() => { setOcrRange(null); views.closeDialog() }} />}
      {scanTarget && <ScanDialog target={scanTarget} onDeliver={deliverScan} confirm={askConfirm} onClose={() => setScanTarget(null)} />}
      {passwordRequest && <PasswordDialog key={passwordEpoch} request={passwordRequest} documentOpen={!!pdf}/>}
      {signFlow === 'pad' && pdf && <SignatureDialog
        loadProblem={signatureMemory.state.kind === 'failed' && signatureMemory.state.action === 'load' ? signatureMemory.state.message : null}
        onClose={() => mode.signStep(null)}
        onSet={(signature, remember) => {
          // Remembered only in the vault: set up or unlocked first if needed; without it the save says so.
          if (remember) void requestVault().then(() => signatureMemory.save(signature))
          armSignature(signature)
        }} />}
      {detailsOpen && <DetailsDialog details={ownDetails} onDone={saved => { setDetailsOpen(false); if (saved) setNotice(t.details.saved) }} />}
      {vaultAsk && <VaultDialog vault={vault} purpose={vaultAsk.purpose} passkeyKey={passkeyKey} onDone={vaultAsk.resolve} onReset={() => void resetVault()} />}
      {confirmRequest && <ConfirmDialog request={confirmRequest} />}
      {shortcutsOpen && <ShortcutsDialog setting={singleKeys} onSingleKeys={on => setSingleKeys(saveSingleKeys(browserStorage(), on))} onClose={() => setShortcutsOpen(false)} />}
    </div>
    </PageCarryContext.Provider>
    </PendingRedactionsContext.Provider>
    </DetailsContext.Provider></VaultContext.Provider>
    </OpenHelpContext.Provider>
  )
}
