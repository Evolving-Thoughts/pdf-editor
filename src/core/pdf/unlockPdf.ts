import { MessageError, msg } from '../../i18n'
import { DocumentProblem } from './documentBudget'
import { appPart } from './appPart'
import { PDFDocument } from 'pdf-lib'

export class PasswordRequiredError extends MessageError {
  constructor() {
    super(msg('pages.passwordRequired'))
    this.name = 'PasswordRequiredError'
  }
}
export class IncorrectPasswordError extends MessageError {
  constructor() {
    super(msg('pages.passwordWrong'))
    this.name = 'IncorrectPasswordError'
  }
}
/** Ordinary files retain their exact bytes. Never ignore encryption in the editor. */
export async function preparePdf(bytes: Uint8Array): Promise<Uint8Array> {
  const probe = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  })
  if (!probe.isEncrypted) return bytes
  // Public permission-protected forms often have an empty user password.
  // Actually decrypt them; ignoreEncryption is only a probe, never a working copy.
  try {
    return await unlockPdf(bytes, '')
  } catch (error) {
    if (error instanceof IncorrectPasswordError)
      throw new PasswordRequiredError()
    throw error
  }
}
/** Decrypt only a local working copy. The caller must disclose that draft/export
 * are unencrypted. No credential is stored in the model or persistence layer.
 * The fork is isolated here; the rest of the editor still uses upstream pdf-lib. */
export async function unlockPdf(
  bytes: Uint8Array,
  password: string,
): Promise<Uint8Array> {
  // Loaded on demand, also for every protected form with an empty password: a missing part is said as such (Claude r3 3).
  const { PDFDocument: DecryptDocument } = await appPart(() => import('@cantoo/pdf-lib'))
  try {
    const doc = await DecryptDocument.load(bytes.slice(), {
      password,
      updateMetadata: false,
      preserveXFA: true,
    })
    // Parsing decrypts strings, streams and object streams. Remove only the
    // encryption dictionary from the output trailer, not forms or appearances.
    doc.context.trailerInfo.Encrypt = undefined
    return await doc.save({ updateFieldAppearances: false })
  } catch (error) {
    if (
      error instanceof Error &&
      /password incorrect|needs password/i.test(error.message)
    )
      throw new IncorrectPasswordError()
    throw new DocumentProblem(msg('pages.decryptFailed'), { cause: error })
  }
}

/** Optional protected export. No password is added to any editor/draft data. */
export async function encryptPdf(
  bytes: Uint8Array,
  password: string,
): Promise<Uint8Array> {
  if (!password.length)
    throw new MessageError(msg('pages.exportPasswordEmpty'))
  try {
    const { PDFDocument: EncryptDocument } = await import('@cantoo/pdf-lib')
    const doc = await EncryptDocument.load(bytes.slice(), {
      updateMetadata: false,
      preserveXFA: true,
    })
    doc.encrypt({
      userPassword: password,
      ownerPassword: password,
      algorithm: 'AES-256',
      permissions: {
        printing: 'highResolution',
        modifying: true,
        copying: true,
        annotating: true,
        fillingForms: true,
        contentAccessibility: true,
        documentAssembly: true,
      },
    })
    return await doc.save({ updateFieldAppearances: false })
  } catch (error) {
    const failed = new MessageError(msg('pages.encryptFailed'))
    failed.cause = error
    throw failed
  }
}
