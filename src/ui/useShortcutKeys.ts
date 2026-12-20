// Tool keys, Enter to place, Strg+S, F1 and „?“ (T29.3, entry `KEY_ORDER.shortcuts`), with the hold after a press on the page
// (`KEY_ORDER.hold`, T26.5), the hint after a tool key and the setting „Einzeltasten“ as another tab changes it.
import { useEffect } from 'react'
import { TOOL_HINT_MS, type BarCommand, type CommandOutcome, type ToolHint } from '../core/editorMode'
import type { HelpTopic } from '../core/help'
import { isTextbox } from '../core/model'
import type { PdfHandle } from '../core/pdf/loadPdf'
import type { Workspace } from '../core/workspace'
import { say } from '../i18n'
import { EDITABLE } from './focusPlace'
import { keyRouter, KEY_ORDER, useKeys } from './keyRouter'
import type { HeldSelection } from './objectFocus'
import { browserStorage } from './recentTool'
import { loadSingleKeys, SINGLE_KEYS_KEY, type SingleKeySetting } from './shortcutPreference'
import { resolveShortcut } from './shortcuts'

export interface ShortcutsScreen {
  workspace: Workspace<HeldSelection>
  pdf: PdfHandle | null
  busy: boolean
  selectedId: string | null
  singleKeys: SingleKeySetting
  setSingleKeys(setting: SingleKeySetting): void
  placingTool: boolean
  toolHint: ToolHint
  onManualSave(): Promise<void>
  openHelp(topic: HelpTopic | null): void
  placeByKey(target: HTMLElement | null): Promise<void>
  runCommand(command: BarCommand, via: 'pointer' | 'key'): CommandOutcome
  explainLockedKey(command: BarCommand, reason: string): void
}

export function useShortcutKeys(inputs: ShortcutsScreen) {
  const { workspace, pdf, busy, selectedId, singleKeys, setSingleKeys, placingTool, toolHint, onManualSave, openHelp, placeByKey, runCommand,
    explainLockedKey } = inputs
  const { store, mode } = workspace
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
  // Another tab of this browser changed the setting: follow it.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => { if (event.key === SINGLE_KEYS_KEY) setSingleKeys(loadSingleKeys(browserStorage())) }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [setSingleKeys])
}
