// The image decoders that ship with pdfjs-dist (no types of its own). Only what the remover uses.
declare module 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs' {
  /** Reads JBIG2 and, with `fax`, CCITT fax data: a bit per pixel, rows filled to whole bytes. */
  export class Jbig2Image {
    static setOptions(options: { useWasm: boolean; useWorkerFetch: boolean; wasmUrl: string; handler: { sendWithPromise(action: string, data: { filename: string }): Promise<Uint8Array> } | null }): void
    static readonly instance: Jbig2Image
    decode(bytes: Uint8Array, width: number, height: number, globals: Uint8Array | null, fax?: { K: number; EndOfLine: boolean; EncodedByteAlign: boolean; BlackIs1: boolean; Columns: number; Rows: number }): Promise<Uint8Array>
  }
  export class JpegImage {
    constructor(options?: { colorTransform?: number })
    width: number
    height: number
    numComponents: number
    parse(data: Uint8Array): void
    getData(options: { width: number; height: number; forceRGB?: boolean; forceRGBA?: boolean; isSourcePDF?: boolean }): Uint8ClampedArray
  }
  /** `numComponents`: samples per pixel in the result; null or an error for what it cannot read. */
  export class JpxImage {
    static get instance(): { decode(bytes: Uint8Array, options: { numComponents: number }): Promise<Uint8Array | Uint8ClampedArray | null> }
  }
}
