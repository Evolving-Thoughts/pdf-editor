import { useEffect, useLayoutEffect, useRef } from 'react'
import type { EditorStore } from '../core/editorStore'

/** While text is typed into a textbox or note, the foil panel names it with what is typed, before it is committed as one command.
 *  `commit` takes it into the document the way ending the typing does: saving (Strg+S, T34.2) asks for it. */
export function useTypedPreview(store: EditorStore, id: string, typing: boolean, draft: string, commit: () => void) {
  const commitRef = useRef(commit)
  useLayoutEffect(() => { commitRef.current = commit })
  useEffect(() => { if (typing) store.typed.set(id, draft, () => commitRef.current()) }, [typing, draft, id, store])
  useEffect(() => { if (typing) return () => store.typed.clear(id) }, [typing, id, store])
}
