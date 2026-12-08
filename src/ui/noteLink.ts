/** Which comment the pointer and the keyboard are on (T26.6): its pin and its note in the column light up together. */
export interface NoteLink { hover: string | null; focus: string | null }
export const NO_LINK: NoteLink = { hover: null, focus: null }
export const isLinked = (link: NoteLink, id: string) => link.hover === id || link.focus === id

type Source = keyof NoteLink
/** The pointer (`hover`) or the keyboard focus (`focus`) comes onto a comment's pin or note. */
export const linkTo = (source: Source, id: string) => (link: NoteLink): NoteLink => link[source] === id ? link : { ...link, [source]: id }
/** … and leaves it again; leaving one it is no longer on changes nothing. */
export const unlink = (source: Source, id: string) => (link: NoteLink): NoteLink => link[source] === id ? { ...link, [source]: null } : link
