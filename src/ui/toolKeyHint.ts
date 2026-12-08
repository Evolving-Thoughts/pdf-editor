import type { Tool } from '../core/editorMode'
import { commandForTool, taskName } from './tools'
import { t } from '../i18n'

export const heldText = (): string => t.app.toolNote.held

/** The tool's name as the bar shows it on this device (T27.4). */
const toolLabel = (tool: Tool, phone: boolean) => {
  const command = commandForTool(tool)
  return command ? taskName(command, phone) : null
}

/** What the hint says after a tool key switched tools. */
export function switchedText(to: Tool, phone = false): string {
  const label = toolLabel(to, phone)
  return label ? t.app.toolNote.chosen(label) : t.app.toolNote.backToSelect
}

export function undoName(from: Tool, phone = false): string {
  const label = toolLabel(from, phone)
  return label ? t.app.toolNote.undoTo(label) : t.app.toolNote.undoToSelect
}
