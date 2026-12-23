// Two small JPEG 2000 images out of the test files of PDF.js (github.com/mozilla/pdf.js, Apache License 2.0), as bare codestreams.
const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, 'base64'))
/** 128 × 64 pixels in grey, without loss (bug_jpx.pdf). */
export const greyJpx = bytes('/0//UQApAAAAAACAAAAAQAAAAAAAAAAAAAAAQAAAAEAAAAAAAAAAAAABBwEB/1IADAAAAAEAAAQEAAH/XAAEQED/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjT/VQAMAEAAAAEAAAABAP+QAAoAAAAAABsAAP+T34BQEVBUr/9/6Ylgf/+QAAoAAAAAAA4BAP+T/5AACgAAAAAADgIA/5P/kAAKAAEAAAAbAAH/k9+AUBFQVK//f+mJYH//2Q==')
/** 32 × 32 pixels in red, green and blue, without loss (jpx_numcomps.pdf). */
export const colourJpx = bytes('/0//UQAvAAAAAAAgAAAAIAAAAAAAAAAAAAAAIAAAACAAAAAAAAAAAAADBwEBBwEBBwEB/1IADAAAAAEABQQEAAH/XAATQEBISFBISFBISFBISFBISFD/ZAAlAAFDcmVhdGVkIGJ5IE9wZW5KUEVHIHZlcnNpb24gMi41LjD/kAAKAAAAAAIFAAH/k8fUBAhfx9QECF/D5wIBz8AIBD+n4AQEP8HzgYPnBQ+0BAEBzwfH2gYADQIRo+0DAAs9isfaCx9oLH4AoAT/PNffBNh3fS8G+dwVrsPqBgAiGghi/n+h9QMAA3/dXS4fz8BGfgJR+AiAEqzCjvCsFzQtASiD/vIiMEkQeYIU+LiVdQMBRkQn3Y91/38NeJUlstSkb9gSKzX24rAl3cHziwA2oZmuY6M1aOvE36D5xgA9pjRbENxTdyjAMX/PwNZ+BpD7ScAV2Jefjjru4Nk7Do8JbgCnpIdXIIMEyVEvxCitZJwWB4SGfbNb4DtRWVFKAJx34PvYuUeM3RXYl5+OOu7fgz02rYJRcx+6VMUBLOSmtIZt98VbGWR0qkID+7adeu5VxQ2czesB5QLNwl8V2Kk9VOS2d6r/SEHDfEbYg7iZKgHM/3cH5sA1D/8BJ2YjvCKMDdfA+QYAX6fHiKANsGDoBn3joHyDgJ2sKUEAwxgGA3RSLM1/x9pjH2mcPtFAIWwH6VAdV3LaDiy+WyWSyVQv+iPX5EtsarrEZE4IwES8Xl5eYYz3Ly8vMIsLl5eXlwDL79swUd+Dxp+NfgOABnatP0UVI1ihQt8YAbAJsQ5N9WNxHhwRyPqxuI8N+rp9WNxHhiTGOxzAmRHM0zxSsEn1R1XRxyJ//9k=')
/** The codestream as a JP2 file: its header boxes and the data. */
export function jp2(codestream: Uint8Array, headers: readonly (readonly [string, readonly number[]])[]): Uint8Array {
  const box = (type: string, data: readonly number[]) => { const n = data.length + 8; return [n >>> 24, n >>> 16 & 255, n >>> 8 & 255, n & 255, ...Buffer.from(type, 'latin1'), ...data] }
  const size = [...codestream.subarray(12, 16), ...codestream.subarray(8, 12)], colours = codestream[41]
  return Uint8Array.from([...box('jP  ', [0x0d, 0x0a, 0x87, 0x0a]), ...box('ftyp', [...Buffer.from('jp2 \0\0\0\0jp2 ', 'latin1')]),
    ...box('jp2h', [...box('ihdr', [...size, 0, colours, 7, 7, 0, 0]), ...headers.flatMap(([type, data]) => box(type, data))]), ...box('jp2c', [...codestream])])
}
