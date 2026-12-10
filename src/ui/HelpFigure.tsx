import type { ReactNode } from 'react'
import type { HelpTopic } from '../core/help'
import { t } from '../i18n'

/** A small drawing per guide, from the pieces the app itself shows (T26.17): the white sheet, the dashed foil, a field, the
 *  numbered pin, the black bar. Paper stays white in the dark scheme, like the pages. Decorative: the text says it all. */
export function HelpFigure({ topic }: { topic: HelpTopic }) {
  return (
    <svg className="help-figure" viewBox="0 0 72 56" aria-hidden="true" focusable="false">
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">{FIGURES[topic]()}</g>
    </svg>
  )
}

const sheet = (x = 14, y = 4, width = 40, height = 48) => <rect className="sheet" x={x} y={y} width={width} height={height} rx="1.5" />

/** Functions, so the key's word follows the language. */
const FIGURES: Record<HelpTopic, () => ReactNode> = {
  ausfuellen: () => <>
    {sheet()}
    <path className="sheet-text" d="M20 12h26M20 18h20M20 42h16" />
    <rect className="foil-field" x="18" y="25" width="40" height="10" rx="1.5" />
    <path className="sheet-written" d="M22 30h20" />
    <path className="caret" d="M45 27.5v5" />
  </>,
  unterschreiben: () => <>
    {sheet()}
    <path className="sheet-text" d="M20 12h26M20 18h22M20 24h14" />
    <rect className="foil-sheet" x="16" y="30" width="44" height="18" rx="2" />
    <path className="sheet-signature" d="M21 43c3-5 5-10 7-10s-1 10 2 10 4-6 6-6 1 5 3 5 3-3 5-3" />
    <path className="sheet-line" d="M20 46h32" />
  </>,
  kommentieren: () => <>
    {sheet(8)}
    <path className="sheet-text" d="M14 12h26M14 18h22M14 24h26M14 30h18M14 36h24" />
    <path className="pin-lead" d="M36 21h18" />
    <circle className="pin" cx="33" cy="21" r="6" />
    <text className="pin-number" x="33" y="24">1</text>
    <rect className="note" x="54" y="14" width="16" height="16" rx="2" />
    <path className="note-text" d="M57 19.5h10M57 24.5h7" />
  </>,
  'text-aendern': () => <>
    {sheet()}
    <path className="sheet-text" d="M20 12h26M20 18h22M20 36h24M20 42h18" />
    <path className="sheet-written" d="M20 27h8" />
    <path className="old-word" d="M31 27h9" />
    <rect className="new-word" x="30" y="23" width="13" height="8" rx="1.5" />
    <path className="sheet-written" d="M33 27h7" />
    <path className="sheet-written" d="M46 27h4" />
  </>,
  schwaerzen: () => <>
    {sheet()}
    <path className="sheet-text" d="M20 12h26M20 18h14M20 30h26M20 36h20M20 42h24" />
    <path className="sheet-text" d="M20 24h6" />
    <rect className="bar" x="28" y="21.5" width="20" height="5" rx=".5" />
  </>,
  exportieren: () => <>
    <rect className="sheet" x="3" y="10" width="26" height="34" rx="1.5" />
    <path className="sheet-text" d="M7 17h16M7 22h13M7 36h12" />
    <rect className="foil-sheet" x="1" y="6" width="31" height="41" rx="2.5" />
    <rect className="foil-field" x="6" y="27" width="20" height="5" rx="1" />
    <path className="arrow" d="M35 27h8M40 24l3 3-3 3" />
    <rect className="sheet sheet-final" x="46" y="10" width="26" height="34" rx="1.5" transform="translate(-1 0)" />
    <path className="sheet-text" d="M49 17h16M49 22h13M49 36h12" />
    <path className="sheet-written" d="M49 29.5h17" />
  </>,
  datenschutz: () => <>
    <rect className="device" x="6" y="6" width="56" height="36" rx="3" />
    <path className="device" d="M26 50h16M34 42v8" />
    <rect className="sheet" x="24" y="11" width="20" height="26" rx="1" />
    <path className="sheet-text" d="M28 17h12M28 22h9M28 27h12" />
    <rect className="lock" x="48" y="30" width="16" height="13" rx="2.5" />
    <path className="lock-loop" d="M51.5 30v-3a4.5 4.5 0 0 1 9 0v3" />
  </>,
  tastenkuerzel: () => <>
    <rect className="key" x="4" y="8" width="22" height="18" rx="3" />
    <text className="key-label" x="15" y="20.5">F1</text>
    <rect className="key" x="4" y="32" width="30" height="18" rx="3" />
    <text className="key-label" x="19" y="44.5">{t.app.keys.ctrl}</text>
    <text className="key-plus" x="40" y="44.5">+</text>
    <rect className="key" x="46" y="32" width="20" height="18" rx="3" />
    <text className="key-label" x="56" y="44.5">Z</text>
  </>,
}
