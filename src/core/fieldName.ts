/** A field's name as a person can read it: government forms name fields by their place („form[0].Page2[0].Drucken[0]“), only the
 *  last part says something. */
export const shortFieldName = (name: string): string =>
  /\[\d+\]/.test(name) ? (name.split('.').at(-1) ?? name).replace(/\[\d+\]$/, '').replace(/_/g, ' ') || name : name
