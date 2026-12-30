// The entries of „Datei“ for an open document, in their order.
import type { EditorMode } from '../core/editorMode'
import type { EditorViews } from '../core/editorViews'
import type { LockedAction, lockReason } from '../core/locks'
import { t } from '../i18n'
import type { FileMenuItem } from './FileMenu'

export interface FileMenuChoices {
  lock(action: LockedAction): ReturnType<typeof lockReason>
  views: Pick<EditorViews, 'openDialog'>
  mode: Pick<EditorMode, 'togglePages'>
  visiblePageIndex(): number
  pageManagerOpen: boolean
  saving: boolean
  /** No vault yet: nothing is saved by itself, and saving begins with setting it up. */
  noVault: boolean
  /** Shortcuts are shown (a keyboard at hand). */
  showsKeys: boolean
  /** „Felder hervorheben“ belongs in the menu: native fields shown, on a phone. */
  highlightEntry: boolean
  highlightFields: boolean
  onOpen(): void
  onScan(gap: number): void
  onDetails(): void
  onSave(): void
  onShortcuts(): void
  onHighlightFields(): void
}

export function useFileMenu(choices: FileMenuChoices): FileMenuItem[] {
  const { lock, views, mode, visiblePageIndex, pageManagerOpen, saving, showsKeys, highlightEntry, highlightFields } = choices
  return [
    { label: t.fileMenu.open, onSelect: choices.onOpen },
    { label: t.fileMenu.scan, detail: t.fileMenu.scanDetail, lock: lock('managePages'), onSelect: () => choices.onScan(visiblePageIndex() + 1) },
    { label: t.fileMenu.drafts, onSelect: () => {}, drafts: true },
    { label: t.details.open, onSelect: choices.onDetails },
    { label: saving ? t.fileMenu.saving : t.fileMenu.save, onSelect: choices.onSave, disabled: saving,
      detail: choices.noVault ? t.fileMenu.saveDetailNoVault : t.fileMenu.saveDetail, ...(showsKeys ? { keys: { shown: t.fileMenu.saveKeys, aria: 'Control+S' } } : {}) },
    { label: t.fileMenu.pages, checked: pageManagerOpen, lock: lock('managePages'),
      onSelect: () => mode.togglePages() },
    { label: t.fileMenu.info, lock: lock('documentDialog'), onSelect: () => views.openDialog('info', visiblePageIndex()) },
    { label: t.fileMenu.labels, lock: lock('documentDialog'), onSelect: () => views.openDialog('labels', visiblePageIndex()) },
    { label: t.fileMenu.watermark, lock: lock('documentDialog'), onSelect: () => views.openDialog('watermark', visiblePageIndex()) },
    ...(showsKeys ? [{ label: t.fileMenu.shortcuts, onSelect: choices.onShortcuts }] : []),
    // Phones (T28.6): no row of its own over the tabs, so at most two bars stand at the bottom with form fields too.
    ...(highlightEntry ? [{ label: t.fileMenu.highlightFields, checked: highlightFields, detail: t.fileMenu.highlightFieldsDetail,
      lock: lock('highlightFields'), onSelect: choices.onHighlightFields }] : []),
  ]
}
