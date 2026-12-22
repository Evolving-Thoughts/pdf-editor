/** Spaces of a certain width, as word processors and phones put them between number and unit; few fonts have them. */
const FIXED_SPACES = /[\u2000-\u200a\u202f\u205f\u3000]/g

/** Text as a PDF font can write it: „u“ and a combining „̈“ become the letter „ü“, special spaces an ordinary one. */
export const writableText = (text: string) => text.normalize('NFC').replace(FIXED_SPACES, ' ')

// Zero-width characters and writing directions, which come along when text is pasted.
const UNSEEN = /[\u200b-\u200f\u202a-\u202e\u2060-\u2064\u2066-\u2069\ufeff]/g

/** Text as it is drawn: without what has no shape, and with an ordinary hyphen for the one that never breaks. */
export const drawableText = (text: string) => writableText(text).replace(UNSEEN, '').replace(/\u2011/g, '-')
