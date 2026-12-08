import { useEffect, useRef, useState } from 'react'
import { searchHelp, type HelpTopic } from '../core/help'
import { helpFor, HELP_EXTRA_TEXT } from './helpContent'
import { useHelpWording } from './device'
import { HelpFigure } from './HelpFigure'
import { Icon } from './Icon'
import { ShortcutTables } from './ShortcutTables'
import { LanguageSwitch } from './LanguageSwitch'

/** What the help shows when it opens: its start, or one section („Mehr dazu“, „?“). `request` rises with every opening,
 *  so opening the same section again brings it back into view. */
export interface HelpRequest { topic: HelpTopic | null; request: number }

/** „Hilfe“ (T26.17): short guides beside the page (phones: a sheet), searchable, so the work stays in view. Not modal: the
 *  page can still be used; Esc closes it and App returns the focus to where it was. */
export function HelpPanel({ open, singleKeys, onClose, onShortcuts }: {
  open: HelpRequest
  singleKeys: boolean
  onClose: () => void
  onShortcuts: () => void
}) {
  const [query, setQuery] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const body = useRef<HTMLDivElement>(null)
  // In the words of this device (T27.4). „?“ asks for the keys by a key, so they are there even where no mouse is.
  const wording = useHelpWording()
  const sections = helpFor(open.topic === 'tastenkuerzel' ? { ...wording, keys: true } : wording)
  const shown = searchHelp(sections, query, HELP_EXTRA_TEXT)
  const searching = query.trim().length > 0

  const show = (topic: HelpTopic) => showSection(body.current, topic)
  // Every opening clears the search, so the asked-for section is there to land on.
  const [cleared, setCleared] = useState(open.request)
  if (cleared !== open.request) {
    setCleared(open.request)
    setQuery('')
  }
  useEffect(() => {
    if (open.topic) showSection(body.current, open.topic)
    else title.current?.focus()
  }, [open.request, open.topic])

  return (
    <aside id="help-panel" className="help-panel" aria-labelledby="help-title"
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        if (event.target instanceof HTMLInputElement && event.target.value) { event.preventDefault(); setQuery(''); return }
        onClose()
      }}>
      <div className="help-head">
        <h2 id="help-title" ref={title} tabIndex={-1}><Icon name="help" />Hilfe</h2>
        <LanguageSwitch className="help-language" />
        <button type="button" className="help-close" aria-label="Hilfe schließen" aria-keyshortcuts="Escape" data-tip="Schließen" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="help-search">
        <Icon name="search" size={18} />
        <input type="search" value={query} onChange={event => { setQuery(event.target.value); if (body.current) body.current.scrollTop = 0 }} aria-label="In der Hilfe suchen" aria-describedby="help-found"
          placeholder="Suchen, z. B. Unterschrift" enterKeyHint="search" autoComplete="off" spellCheck={false} />
      </div>
      <p id="help-found" className="help-found" role="status">
        {!searching ? '' : shown.length === 0 ? 'Nichts gefunden. Versuch ein anderes Wort, etwa „Unterschrift“ oder „Passwort“.'
          : shown.length === 1 ? '1 Abschnitt passt.' : `${shown.length} Abschnitte passen.`}
      </p>
      <div className="help-body" ref={body}>
        {!searching && <nav className="help-toc" aria-label="Abschnitte der Hilfe">
          <ul>
            {sections.map(section => <li key={section.id}>
              <a href={`#help-${section.id}`} onClick={event => { event.preventDefault(); show(section.id) }}>{section.title}</a>
            </li>)}
          </ul>
        </nav>}
        {shown.map(section => (
          <section key={section.id} id={`help-${section.id}`} className="help-section" aria-labelledby={`help-${section.id}-title`}>
            <div className="help-section-head">
              <HelpFigure topic={section.id} />
              <h3 id={`help-${section.id}-title`} tabIndex={-1}>{section.title}</h3>
            </div>
            <p>{section.body}</p>
            {section.points.length > 0 && <ul className="help-points">{section.points.map(point => <li key={point}>{point}</li>)}</ul>}
            {section.extra === 'shortcuts' && <>
              <button type="button" className="help-action" onClick={onShortcuts}>Einzeltasten-Kürzel einstellen …</button>
              <ShortcutTables singleKeys={singleKeys} />
            </>}
          </section>
        ))}
      </div>
    </aside>
  )
}

/** Brings a section to the top of the help and puts the focus on its heading, so a screen reader starts reading there. */
function showSection(body: HTMLElement | null, topic: HelpTopic) {
  const heading = body?.querySelector<HTMLElement>(`#help-${topic}-title`)
  if (!heading) return
  // Only the help scrolls: scrollIntoView would also move the app under the sticky bar.
  const section = heading.closest('section') ?? heading
  body!.scrollTop += section.getBoundingClientRect().top - body!.getBoundingClientRect().top - 4
  heading.focus({ preventScroll: true })
}
