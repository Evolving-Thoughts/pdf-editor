// Der Arbeitsstand: everything of the app that is more than what is on screen – the document and its sessions, the vault, saving
// on the device. It lives above the display (Root), so a component that throws takes the display away and not the work.
import { useEffect, useRef } from 'react'
import { checkedSignature } from '../core/pdf/signedSources'
import { fieldsRefusal } from '../core/formFields/fields'
import { loadPdf } from '../core/pdf/loadPdf'
import { browserRedactionEnv } from '../core/pdf/redactionEnv'
import { prepareRedaction } from '../core/pdf/redactDocument'
import { browserClaimPorts, DraftClaims } from '../core/persistence/draftClaims'
import { broadcastSignatureSignal, vaultSignatureStorage } from '../core/persistence/signatureStore'
import { SignatureMemory } from '../core/signatureMemory'
import { LeftoverSession } from '../core/vault/leftovers'
import { browserLegacyPorts } from '../core/vault/legacy'
import { browserPasskey } from '../core/vault/passkey'
import { broadcastVaultSignal, keepStorage, VaultSession } from '../core/vault/vault'
import { openVaultDb } from '../core/vault/vaultDb'
import { Workspace } from '../core/workspace'
import { t } from '../i18n'
import { exposeSavedDrafts, withDevHooks } from './devHooks'
import { Latest } from './latest'
import { measureLine } from './measureLine'
import { holdTextSelection, type HeldSelection } from './objectFocus'
import { pagesPorts } from './pagesFlow'
import { browserStorage, loadRecentTool, saveRecentTool } from './recentTool'
import { loadWholeWords, saveWholeWords } from './searchPreference'
import { unloadQuestion } from './unloadQuestion'
import { createDeviceSave } from './useDeviceSave'

/** What the work asks of the display; while there is none, nothing is chosen, picked or agreed to. */
interface Screen {
  selectSingle(id: string | null): void
  pickImage(): void
  /** Whether a document with unsaved changes may be left anyway. */
  confirmUnsaved(why: 'failed' | 'noVault'): Promise<boolean>
  notice(text: string): void
}
export const NO_SCREEN: Screen = { selectSingle: () => undefined, pickImage: () => undefined, confirmUnsaved: async () => false, notice: () => undefined }

/** What went with the display and cannot be shown again. */
export interface CrashLoss { field: boolean; scan: boolean }

export class AppCore {
  readonly screen = new Latest<Screen>(NO_SCREEN)
  // Everything this browser keeps lies encrypted in the vault (T39.1).
  readonly vault = new VaultSession({ open: () => openVaultDb(), passkey: browserPasskey('PDF-Editor'), signal: broadcastVaultSignal(), keepStorage })
  readonly leftovers = new LeftoverSession(browserLegacyPorts())
  /** The remembered signature of this browser, read again whenever the vault opens or closes. */
  readonly signatureMemory = new SignatureMemory(vaultSignatureStorage(this.vault), broadcastSignatureSignal())
  /** Set after each render of the display; a fresh workspace has no document, so no signature answer yet. */
  readonly refusedFields = new Latest(fieldsRefusal({ signature: checkedSignature(null, []), xfa: false }))
  /** Every session of the editor lives in the framework-free workspace (ADR-002/ADR-004). */
  readonly workspace = new Workspace<HeldSelection>({
    load: withDevHooks(loadPdf),
    loadOriginal: loadPdf,
    pages: pagesPorts,
    search: { measure: measureLine(), wholeWords: { load: () => loadWholeWords(browserStorage()), save: on => saveWholeWords(browserStorage(), on) } },
    prepareRedaction: (bytes, state, signal, onStep) => prepareRedaction(bytes, state, browserRedactionEnv({ signal }), onStep),
    mode: {
      select: id => this.screen.value.selectSingle(id),
      holdTextSelection,
      savedSignature: () => !!this.signatureMemory.saved,
      pickImage: () => this.screen.value.pickImage(),
      fieldsRefused: () => this.refusedFields.value,
      settings: { loadRecent: () => loadRecentTool(browserStorage()), saveRecent: id => { saveRecentTool(browserStorage(), id) } },
      now: () => performance.now(),
    },
  })
  readonly device = createDeviceSave(this.workspace, this.vault, why => this.screen.value.confirmUnsaved(why))

  /** Ein PDF, ein schreibender Tab: the shown draft is held for as long as it is open, also while the display is down; another
   *  tab asks before it opens it. Null until connected. */
  claims: DraftClaims | null = null
  connectClaims(): () => void {
    const { session } = this.workspace, { locks, channel } = browserClaimPorts()
    /** Saved here and closed, because the person works on it in another tab now. Closed only once saved: what could not
     *  be saved stays open here (taken without asking: it is saved beside, as soon as it can be). */
    const handOver = async (id: string, taken: boolean, givenUp: () => boolean = () => false) => {
      if (id !== session.activeDraftId) return true
      if (session.busy) return false
      const name = session.draft?.name ?? t.confirm.draftFallbackName
      const saved = await this.device.handOver()
      if (id !== session.activeDraftId) return true
      if (!saved || session.busy || givenUp()) {
        if (taken) this.screen.value.notice(t.app.main.takenUnsaved(name))
        return false
      }
      session.close()
      this.screen.value.notice(t.app.main.handedOver(name))
      return true
    }
    const claims = this.claims = new DraftClaims(locks, channel, { leave: (id, givenUp) => handOver(id, false, givenUp), lost: id => void handOver(id, true) })
    const follow = () => claims.follow(session.activeDraftId)
    follow()
    const stop = session.subscribe(follow)
    return () => { stop(); claims.dispose(); if (this.claims === claims) this.claims = null }
  }

  /** The display is about to go down with its components: open paragraph drafts stay with the document. Answers what is lost. */
  hold(): CrashLoss {
    return { scan: unloadQuestion.holds('scan'), field: this.workspace.sourceText.survive().field }
  }

  /** It is down, the cleanup of its effects still to come: what is typed goes into the document, and what waits to be saved is
   *  written now. */
  rescue() {
    const { store } = this.workspace
    // A field whose text cannot be taken in must not keep the rest from being saved.
    try { store.typed.commitAll() } catch (problem) { console.warn(problem) }
    this.device.flush()
  }

  /** Before the display is drawn again: the document at the page last seen, without tool, dialog or lifted foil, so that what
   *  failed is not on screen at once. */
  calm() {
    const { views, mode, lift, pending } = this.workspace
    lift.reset()
    if (pending.snapshot.phase.kind === 'confirming') pending.confirm(false)
    mode.pageChange(null)
    mode.settle('select')
    views.restart()
  }
}

/** Connects the work to the browser for as long as the app is open, whether or not its display stands. */
export function useAppCore(core: AppCore) {
  const { vault, leftovers, workspace, device } = core
  useEffect(() => {
    void vault.start()
    void leftovers.check()
    const stopHook = exposeSavedDrafts(vault), stop = vault.connect()
    return () => { stop(); stopHook() }
  }, [vault, leftovers])
  useEffect(() => device.connect(workspace.session), [device, workspace])
  useEffect(() => core.connectClaims(), [core])

  // Release the worker document when the app goes away. React may take the effects down and set them up again at once with the
  // same session (Strict Mode in the dev server, Fast Refresh): only an app still gone after that releases it, so a file chosen
  // in between still opens (T37).
  const mounted = useRef(0)
  useEffect(() => {
    mounted.current += 1
    return () => {
      mounted.current -= 1
      queueMicrotask(() => { if (mounted.current === 0) workspace.dispose() })
    }
  }, [workspace])
}
