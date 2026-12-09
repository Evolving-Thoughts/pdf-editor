import { useEffect } from 'react'
import type { EditorStore } from '../core/editorStore'

/** While text is typed into a textbox or note, the foil panel names it with what is typed, before it is committed as one command. */
export function useTypedPreview(store: EditorStore, id: string, typing: boolean, draft: string) {
  useEffect(() => { if (typing) store.typed.set(id, draft) }, [typing, draft, id, store])
  useEffect(() => { if (typing) return () => store.typed.clear(id) }, [typing, id, store])
}
