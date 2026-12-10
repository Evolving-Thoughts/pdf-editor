// The signature pad (T22.5) as one explicit state: what is drawn and typed, the choices beside it,
// and one phase, so that preparing never takes a second start or a stray edit. Framework-free (ADR-004).
import type { StrokePoint } from './model'
import { SIGNATURE_INKS } from './signature'
import { msg, type Msg } from '../i18n'

export type PadTab = 'draw' | 'type'
/** Two stroke widths for drawing; the width travels inside the signature (`lineWidth`). */
export type PadLine = 'fine' | 'bold'
export const PAD_LINES: { id: PadLine; label: Msg; units: number }[] = [
  { id: 'fine', label: msg('objects.signature.fine'), units: 4 },
  { id: 'bold', label: msg('objects.signature.bold'), units: 7 },
]
export type PadPhase =
  | { kind: 'editing' }
  | { kind: 'drawing'; pointerId: number; points: StrokePoint[] }
  /** „Setzen“ was pressed: the signature is being made (a typed name needs its font). */
  | { kind: 'preparing' }
  | { kind: 'failed'; message: Msg }

export interface PadState {
  tab: PadTab
  /** Finished strokes in pad units, y downwards. */
  strokes: StrokePoint[][]
  name: string
  color: string
  line: PadLine
  /** „Auf diesem Gerät merken“: off until chosen. */
  remember: boolean
  phase: PadPhase
}

export type PadEvent =
  | { type: 'tab'; tab: PadTab }
  | { type: 'start'; pointerId: number; point: StrokePoint }
  | { type: 'move'; pointerId: number; points: StrokePoint[] }
  | { type: 'end'; pointerId: number }
  | { type: 'cancel'; pointerId: number }
  | { type: 'clear' }
  | { type: 'name'; name: string }
  | { type: 'color'; color: string }
  | { type: 'line'; line: PadLine }
  | { type: 'remember'; remember: boolean }
  | { type: 'prepare' }
  | { type: 'failed'; message: Msg }

export type PadStatus = 'empty' | 'drawing' | 'drawn' | 'typed' | 'preparing' | 'failed'

export const initialPad = (): PadState =>
  ({ tab: 'draw', strokes: [], name: '', color: SIGNATURE_INKS[0].color, line: 'fine', remember: false, phase: { kind: 'editing' } })

const hasContent = (state: PadState) => (state.tab === 'draw' ? state.strokes.length > 0 : state.name.trim().length > 0)

export function padStatus(state: PadState): PadStatus {
  if (state.phase.kind !== 'editing') return state.phase.kind
  if (!hasContent(state)) return 'empty'
  return state.tab === 'draw' ? 'drawn' : 'typed'
}

const EDITING: PadPhase = { kind: 'editing' }

export function padReducer(state: PadState, event: PadEvent): PadState {
  const { phase } = state
  if (phase.kind === 'preparing') return event.type === 'failed' ? { ...state, phase: { kind: 'failed', message: event.message } } : state
  switch (event.type) {
    case 'start':
      return phase.kind === 'drawing' || state.tab !== 'draw' ? state : { ...state, phase: { kind: 'drawing', pointerId: event.pointerId, points: [event.point] } }
    case 'move':
      return phase.kind === 'drawing' && phase.pointerId === event.pointerId ? { ...state, phase: { ...phase, points: [...phase.points, ...event.points] } } : state
    case 'end':
      return phase.kind === 'drawing' && phase.pointerId === event.pointerId ? { ...state, strokes: [...state.strokes, phase.points], phase: EDITING } : state
    case 'cancel':
      return phase.kind === 'drawing' && phase.pointerId === event.pointerId ? { ...state, phase: EDITING } : state
    case 'tab':
      return phase.kind === 'drawing' ? state : { ...state, tab: event.tab, phase: EDITING }
    case 'clear':
      return { ...state, strokes: [], phase: EDITING }
    case 'name':
      return { ...state, name: event.name, phase: phase.kind === 'drawing' ? phase : EDITING }
    case 'color':
      return SIGNATURE_INKS.some(ink => ink.color === event.color) ? { ...state, color: event.color } : state
    case 'line':
      return PAD_LINES.some(line => line.id === event.line) ? { ...state, line: event.line } : state
    case 'remember':
      return { ...state, remember: event.remember }
    case 'prepare':
      return phase.kind !== 'drawing' && hasContent(state) ? { ...state, phase: { kind: 'preparing' } } : state
    case 'failed':
      return state
  }
}
