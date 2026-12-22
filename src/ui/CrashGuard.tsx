// A component threw while drawing: React takes the whole display away. This page stands in for it, says where the changes are and
// draws the app again. The error itself stays in the browser's console; nothing about it is sent or stored.
import { Component, useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react'
import { t } from '../i18n'
import type { AppCore, CrashLoss } from './appCore'
import { useLocale } from './useLocale'
import './app.css'

type Display =
  | { kind: 'shown' }
  /** `lost` is known once the work was held. */
  | { kind: 'crashed'; lost: CrashLoss }

const NOTHING_LOST: CrashLoss = { field: false, scan: false }

export class CrashGuard extends Component<{ core: AppCore; children: ReactNode }, { display: Display; crashes: number }> {
  state: { display: Display; crashes: number } = { display: { kind: 'shown' }, crashes: 0 }

  static getDerivedStateFromError() { return { display: { kind: 'crashed', lost: NOTHING_LOST } satisfies Display } }

  componentDidCatch() { this.setState(({ crashes }) => ({ crashes: crashes + 1 })) }

  /** The last moment before React takes the fallen components down and they let go of what they hold. */
  getSnapshotBeforeUpdate(_props: unknown, { display }: { display: Display }): CrashLoss | null {
    return display.kind === 'shown' && this.state.display.kind === 'crashed' ? this.props.core.hold() : null
  }

  componentDidUpdate(_props: unknown, _state: unknown, lost: CrashLoss | null) {
    if (!lost) return
    this.props.core.rescue()
    this.setState({ display: { kind: 'crashed', lost } })
  }

  private readonly show = () => {
    this.props.core.calm()
    this.setState({ display: { kind: 'shown' } })
  }

  private readonly showWithoutLast = () => {
    this.props.core.workspace.store.undo()
    this.show()
  }

  render() {
    const { display, crashes } = this.state
    return display.kind === 'shown' ? this.props.children
      : <CrashPage core={this.props.core} lost={display.lost} again={crashes > 1} onShow={this.show} onShowWithoutLast={this.showWithoutLast} />
  }
}

function CrashPage({ core: { device, workspace: { store } }, lost, again, onShow, onShowWithoutLast }: {
  core: AppCore
  lost: CrashLoss
  /** It fell again after it was drawn anew. */
  again: boolean
  onShow: () => void
  onShowWithoutLast: () => void
}) {
  useLocale()
  useSyncExternalStore(device.subscribe, device.getVersion)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus() }, [])
  const words = t.crash
  return <main className="crash" aria-labelledby="crash-title">
    <h1 id="crash-title" ref={title} tabIndex={-1}>{again ? words.again : words.title}</h1>
    <p>{words.lede}</p>
    <p className="crash-standing" role="status">{words.standing[device.standing]}</p>
    {lost.field && <p>{words.lostField}</p>}
    {lost.scan && <p>{words.lostScan}</p>}
    {again && store.canUndo && <p>{words.lastStep}</p>}
    <div className="crash-actions">
      <button type="button" className="crash-show" onClick={onShow}>{words.show}</button>
      {again && store.canUndo && <button type="button" onClick={onShowWithoutLast}>{words.showWithoutLast}</button>}
      <button type="button" onClick={() => location.reload()}>{words.reload}</button>
    </div>
    <p className="crash-note">{words.note}</p>
  </main>
}
