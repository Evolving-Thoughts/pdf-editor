// What the screen does with the vault (T39.1) and what lies in it: the remembered signature read again as the vault opens or
// closes, the own details (T39.3), the old unencrypted data, and „Tresor zurücksetzen“ (docs/unumkehrbare-aktionen.md).
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { DetailsSession, type Detail } from '../core/profile'
import type { SignatureMemory } from '../core/signatureMemory'
import type { Workspace } from '../core/workspace'
import { t } from '../i18n'
import type { ConfirmQuestion } from './ConfirmDialog'
import type { HeldSelection } from './objectFocus'
import type { useVault } from './useVault'

export interface VaultActionsScreen {
  workspace: Workspace<HeldSelection>
  vaulting: Pick<ReturnType<typeof useVault>, 'vault' | 'leftovers' | 'requestVault'>
  signatureMemory: SignatureMemory
  askConfirm(question: ConfirmQuestion): Promise<boolean>
  setNotice(text: string | null): void
  setError(text: string | null): void
}

export function useVaultActions(inputs: VaultActionsScreen) {
  const { workspace: { mode }, vaulting: { vault, leftovers, requestVault }, signatureMemory, askConfirm, setNotice, setError } = inputs
  const vaultKind = vault.state.kind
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
  const closeDetails = useCallback(() => setDetailsOpen(false), [])
  const openDetails = useCallback(async () => {
    if (!await requestVault()) return
    await ownDetails.refresh()
    setDetailsOpen(true)
  }, [ownDetails, requestVault])
  // Gone while open (the browser deleted it): the document stays, and the person learns it is no longer saved.
  useEffect(() => vault.onLost(() => setError(t.vault.lost)), [setError, vault])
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
  }, [askConfirm, setNotice, vault])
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
  }, [leftovers, requestVault, setNotice, vault])
  const deleteLeftovers = useCallback(async () => {
    if (!leftoverWords || !await askConfirm({
      title: t.vault.deleteLeftoversTitle,
      message: t.vault.deleteLeftoversMessage(leftoverWords),
      confirmLabel: t.vault.deleteLeftoversConfirm,
      danger: true,
    })) return
    if (await leftovers.deleteAll()) setNotice(t.vault.leftoversDeleted)
  }, [askConfirm, leftoverWords, leftovers, setNotice])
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
  }, [askConfirm, mode, setNotice, signatureMemory])
  return {
    vaultKind, vaultOpen, leftoversKind, vaultContext, ownDetails, detailList, detailsOpen, closeDetails, openDetails,
    resetVault, leftoverWords, encryptLeftovers, deleteLeftovers, deleteSavedSignature,
  }
}
