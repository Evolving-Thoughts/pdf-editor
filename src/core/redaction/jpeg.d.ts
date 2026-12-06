// The JPEG decoder that ships with pdfjs-dist (no types of its own). Only what the remover uses.
declare module 'pdfjs-dist/image_decoders/pdf.image_decoders.mjs' {
  export class JpegImage {
    constructor(options?: { colorTransform?: number })
    width: number
    height: number
    numComponents: number
    parse(data: Uint8Array): void
    getData(options: { width: number; height: number; forceRGB?: boolean; forceRGBA?: boolean; isSourcePDF?: boolean }): Uint8ClampedArray
  }
}
