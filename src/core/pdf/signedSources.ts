// Whether the output is signed (T39.4, Review Codex r2 6): one rule for the tool „Formularfeld“, the suggestions and the
// export. Every file a page of the output comes from counts, the original, inserted PDFs and the source a corrected page
// stems from; one signed file makes the output signed, one that cannot be checked makes it unknown. Framework-free (ADR-004).
import type { SignatureCheck } from '../formFields/fields'
import type { DocumentPage, PageSource } from '../pages'
import { inspectStructures } from './preflight'

type Answer = Exclude<SignatureCheck, 'pending'>

/** Each file is read once: the original and page sources keep their bytes for the whole document. */
const known = new WeakMap<ArrayBufferLike, Promise<Answer>>()

function signatureOf(bytes: Uint8Array): Promise<Answer> {
  const whole = bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength
  let answer = whole ? known.get(bytes.buffer) : undefined
  if (!answer) {
    answer = inspectStructures(bytes).then(findings => {
      const state = findings.find(finding => finding.kind === 'signature')?.state
      return state === 'none' ? 'unsigned' : state === 'present' ? 'signed' : 'unknown'
    }, () => 'unknown' as const)
    if (whole) known.set(bytes.buffer, answer)
  }
  return answer
}

export async function outputSignature(original: Uint8Array | ArrayBuffer, sources: readonly PageSource[], pages: readonly Pick<DocumentPage, 'sourceId' | 'revisionOf'>[]): Promise<Answer> {
  const used = new Set(pages.flatMap(page => [page.sourceId, ...(page.revisionOf ? [page.revisionOf] : [])]))
  const inputs = [
    ...(used.has('original') ? [original instanceof Uint8Array ? original : new Uint8Array(original)] : []),
    ...sources.filter(source => used.has(source.id)).map(source => new Uint8Array(source.bytes)),
  ]
  const answers = await Promise.all(inputs.map(signatureOf))
  return answers.includes('signed') ? 'signed' : answers.includes('unknown') ? 'unknown' : 'unsigned'
}
