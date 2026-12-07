/** The last message in the head of „Text ändern“ and the paragraph or text spot it is about, if any (T26.9). */
export type HeadNotice = { kind: 'none' } | { kind: 'said'; text: string; about: string | null }
export const NO_NOTICE: HeadNotice = { kind: 'none' }
export const said = (text: string, about: string | null = null): HeadNotice => ({ kind: 'said', text, about })
export const noticeText = (notice: HeadNotice) => (notice.kind === 'said' ? notice.text : '')
/** A paragraph or text spot is opened: a message about exactly that one stays, any other belonged to the one before (T25.2). */
export const noticeOnOpen = (notice: HeadNotice, id: string): HeadNotice => (notice.kind === 'said' && notice.about === id ? notice : NO_NOTICE)
