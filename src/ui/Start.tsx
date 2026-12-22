import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ComponentType } from 'react'
import { fileDrop } from '../core/fileDrop'
import type { HelpTopic } from '../core/help'
import { msg, sayText, t } from '../i18n'
import { earlyWishes } from './earlyWishes'
import { OpenHelpContext } from './helpContext'
import { StartPage } from './StartPage'
import { TopBar } from './TopBar'
import { useLocale } from './useLocale'
import './app.css'

const nothing = () => {}
const NO_REF = { current: null }
/** Kept here: the picker may still be open when this page has made way for the editor. */
let picker: HTMLInputElement | null = null

/** The start page at once, the editor with its PDF libraries behind it (they are most of the download). It looks and answers
 *  like the editor's own start page; what is asked for meanwhile waits in `earlyWishes`. */
export function Start({ load }: { load: () => Promise<{ default: ComponentType }> }) {
  useLocale()
  const [App, setApp] = useState<ComponentType | null>(null)
  const [failed, setFailed] = useState(false)
  const focused = useRef<{ tag: string; text: string } | null>(null)
  useEffect(() => {
    let gone = false
    load().then(part => {
      if (gone) return
      const active = document.activeElement
      focused.current = active && active !== document.body ? { tag: active.tagName, text: active.textContent ?? '' } : null
      setApp(() => part.default)
    }, () => { if (!gone) setFailed(true) })
    return () => { gone = true }
  }, [load])
  // The keyboard stays where it was: the same control of the editor's own start page.
  useLayoutEffect(() => {
    const was = focused.current
    if (!App || !was) return
    focused.current = null
    const same = [...document.querySelectorAll<HTMLElement>(`.app ${was.tag}`)].find(element => element.textContent === was.text)
    same?.focus({ preventScroll: true })
  }, [App])
  return App ? <App /> : <EarlyStartPage failed={failed} />
}

function EarlyStartPage({ failed }: { failed: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const wish = useSyncExternalStore(earlyWishes.subscribe, earlyWishes.current)
  // In the same step as the page appears: a file chosen right then finds its listener.
  useLayoutEffect(() => {
    const element = picker = input.current!
    // On the element itself, not through React: the answer may come after this page is gone.
    element.addEventListener('change', () => {
      const file = element.files?.[0]
      element.value = ''
      if (file) earlyWishes.ask({ kind: 'pdf', file })
    })
  }, [])
  const help = (topic: HelpTopic | null) => earlyWishes.ask({ kind: 'help', topic })
  return (
    <OpenHelpContext.Provider value={help}>
      <div className="app" onDragOverCapture={event => { if (event.dataTransfer.types.includes('Files')) { event.preventDefault(); event.dataTransfer.dropEffect = 'copy' } }}
        onDropCapture={event => {
          const drop = fileDrop(Array.from(event.dataTransfer.files), { exportOpen: false, onPage: false, busy: false })
          if (drop.kind === 'pass') return
          event.preventDefault(); event.stopPropagation()
          earlyWishes.ask(drop.kind === 'open' ? { kind: 'pdf', file: drop.file } : { kind: 'refused' })
        }}>
        <TopBar inert={false} document={null} help={{ open: false, onOpen: () => help(null) }} searchButtonRef={NO_REF} foilButtonRef={NO_REF}
          drafts={{ drafts: [], unreadable: 0, activeDraftId: null, loadingDraftId: null, error: null, open: null, onOpen: nothing, onOpenDraft: nothing, onDeleteDraft: async () => false, onNewPdf: nothing }}
          inputs={<input ref={input} type="file" accept="application/pdf" className="visually-hidden" tabIndex={-1} aria-hidden="true" />} />
        <div className="start-body">
          <StartPage drafts={[]} draftsUnreadable={0} draftsLoaded={false} draftsError={null} loadingDraftId={null} openingFile={!failed && wish?.kind === 'pdf'}
            loading={!failed && (wish?.kind === 'scan' || wish?.kind === 'help')}
            problem={failed ? sayText(msg('pages.appPartMissing')) : wish?.kind === 'refused' ? t.app.main.dropOnePdf : null} notice={null} focusRecent={0}
            onOpenPdf={() => picker?.click()} onCancelOpening={() => earlyWishes.drop()} onScan={() => earlyWishes.ask({ kind: 'scan' })}
            onOpenDraft={nothing} onDeleteDraft={async () => false} vault={{ kind: 'checking' }} onVault={nothing} onLockVault={nothing} onDetails={nothing} onResetVault={nothing}
            leftovers={{ kind: 'none' }} leftoverWords={null} onEncryptLeftovers={nothing} onDeleteLeftovers={nothing} />
        </div>
      </div>
    </OpenHelpContext.Provider>
  )
}
