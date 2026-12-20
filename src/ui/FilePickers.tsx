import type { RefObject } from 'react'

/** The hidden file inputs behind „PDF öffnen“ and „Bild einfügen“; a click on their ref opens the system's picker. */
export function FilePickers({ pdf, image, onPdf, onImage }: {
  pdf: RefObject<HTMLInputElement | null>
  image: RefObject<HTMLInputElement | null>
  onPdf: (file: File) => void
  onImage: (file: File) => void
}) {
  return <>
    <input
      ref={pdf}
      type="file"
      accept="application/pdf"
      className="visually-hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) onPdf(file)
      }}
    />
    <input
      ref={image}
      type="file"
      accept="image/png,image/jpeg"
      className="visually-hidden"
      tabIndex={-1}
      aria-hidden="true"
      onChange={(event) => {
        const file = event.target.files?.[0]
        event.target.value = ''
        if (file) onImage(file)
      }}
    />
  </>
}
