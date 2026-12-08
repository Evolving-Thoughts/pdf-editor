import { useCallback, useEffect, useReducer, useRef, useState } from 'react'
import type { EditorStore } from '../core/editorStore'
import { createId } from '../core/model'
import { prepareRedaction } from '../core/pdf/redactDocument'
import { browserRedactionEnv } from '../core/pdf/redactionEnv'
import { IDLE, redactionRun } from '../core/redactionRun'

const FAILED = 'Die Schwärzung konnte nicht vorbereitet werden. Es wurde nichts angewendet.'

/**
 * The dry run behind the confirmation: starts when it opens, starts again when the
 * document changes (e.g. „Wort ganz abdecken“), and is dropped when it closes.
 */
export function useRedactionRun(store: EditorStore, version: number, bytes: () => Uint8Array | null) {
  const [confirming, setConfirming] = useState(false)
  const [run, send] = useReducer(redactionRun, IDLE)
  const running = useRef<AbortController | null>(null)
  const stop = useCallback(() => { running.current?.abort(); running.current = null }, [])
  useEffect(() => { send({ type: 'changed', version }) }, [version])
  useEffect(() => {
    if (!confirming) { stop(); send({ type: 'close' }); return }
    if (run.phase !== 'idle') return
    const original = bytes()
    if (!original || !store.state.redactions?.length) return
    stop()
    const controller = new AbortController(), runId = createId()
    running.current = controller
    send({ type: 'start', runId, version: store.getVersion() })
    prepareRedaction(original, store.state, browserRedactionEnv({ signal: controller.signal }), step => send({ type: 'step', runId, step })).then(
      result => send({ type: 'ready', runId, result }),
      problem => { if (!controller.signal.aborted) send({ type: 'fail', runId, message: problem instanceof Error && problem.message ? problem.message : FAILED }) },
    )
  }, [confirming, run.phase, store, bytes, stop])
  useEffect(() => stop, [stop])
  return { confirming, setConfirming, run }
}
