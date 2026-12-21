/** The last message in the head of „Text ändern“ and the paragraph or text spot it is about, if any (T26.9). */
/** `checked`: it says a change was checked and taken over („Geprüft · passt“), which comes in with its own motion. */
export type HeadNotice = { kind: 'none' } | { kind: 'said'; text: string; about: string | null; checked?: true }
export const NO_NOTICE: HeadNotice = { kind: 'none' }
export const said = (text: string, about: string | null = null): HeadNotice => ({ kind: 'said', text, about })
/** „Geprüft · passt …“: a new one each time a check passes, so it comes in once (`useAppear`). */
export const saidChecked = (text: string): HeadNotice => ({ kind: 'said', text, about: null, checked: true })
export const noticeText = (notice: HeadNotice) => (notice.kind === 'said' ? notice.text : '')
/** A paragraph or text spot is opened: a message about exactly that one stays, any other belonged to the one before (T25.2). */
export const noticeOnOpen = (notice: HeadNotice, id: string): HeadNotice => (notice.kind === 'said' && notice.about === id ? notice : NO_NOTICE)
