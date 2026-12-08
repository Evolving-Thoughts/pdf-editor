import type { Tool } from '../core/editorMode'
import { commandForTool, taskName } from './tools'

export const HELD_TEXT = 'Kein Feld offen – Buchstaben wechseln gerade kein Werkzeug. Esc gibt sie frei.'

/** The tool's name as the bar shows it on this device (T27.4). */
const toolLabel = (tool: Tool, phone: boolean) => {
  const command = commandForTool(tool)
  return command ? taskName(command, phone) : null
}

/** What the hint says after a tool key switched tools. */
export function switchedText(to: Tool, phone = false): string {
  const label = toolLabel(to, phone)
  return label ? `${label} gewählt` : 'Zurück zum Auswählen'
}

export function undoName(from: Tool, phone = false): string {
  const label = toolLabel(from, phone)
  return label ? `Rückgängig: zurück zu ${label}` : 'Rückgängig: zurück zum Auswählen'
}
