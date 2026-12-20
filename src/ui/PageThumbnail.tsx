import { useEffect, useRef, useState, type ReactNode } from 'react'
import { watchNear } from './nearView'

/** Keep the existing thumbnail footprint, but render only near the scroll viewport. */
export function PageThumbnail({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [visible, setVisible] = useState(false)
  useEffect(() => {
    const element = ref.current
    if (!element) return
    return watchNear(element, element.closest('.page-manager-list'), '100px 0px', setVisible)
  }, [])
  return <span ref={ref} className="page-miniature" aria-hidden="true">{visible ? children : null}</span>
}
