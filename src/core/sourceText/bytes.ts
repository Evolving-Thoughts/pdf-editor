/**
 * Small readers shared by the source-text editing and the redaction remover and font cleaner. The redaction verifier keeps
 * its own copies on purpose (ADR-005): it shares no logic with the remover but the content lexer.
 */
import { PDFName } from 'pdf-lib'

/** Bytes as text, one character per byte. Chunked: spreading a long array into fromCharCode exceeds the argument limit. */
export function latin1(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return text
}
/** Text as bytes, one byte per character (the low byte). */
export const bytesOf = (text: string) => Uint8Array.from(text, c => c.charCodeAt(0) & 255)

export const nameOf = (value: unknown) => value instanceof PDFName ? value.decodeText() : undefined

/** Type 1 decryption (eexec key 55665, charstrings 4330), dropping the first `skip` plain bytes. */
export function eexecDecrypt(data: Uint8Array, key: number, skip: number): Uint8Array {
  const out = new Uint8Array(Math.max(0, data.length - skip))
  let r = key
  for (let i = 0; i < data.length; i++) { const c = data[i]; if (i >= skip) out[i - skip] = c ^ (r >> 8); r = ((c + r) * 52845 + 22719) & 0xffff }
  return out
}
