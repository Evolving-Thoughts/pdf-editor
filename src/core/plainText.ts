/** Spaces of a certain width, as word processors and phones put them between number and unit; few fonts have them. */
const FIXED_SPACES = /[\u2000-\u200a\u202f\u205f\u3000]/g

/** Text as a PDF font can write it: „u“ and a combining „̈“ become the letter „ü“, special spaces an ordinary one. */
export const writableText = (text: string) => text.normalize('NFC').replace(FIXED_SPACES, ' ')
