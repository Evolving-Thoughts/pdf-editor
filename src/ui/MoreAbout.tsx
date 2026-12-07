import { Icon } from './Icon'

/** „Mehr dazu“ under an everyday sentence: the technical name or reason, for whoever wants it (T26.14). */
export function MoreAbout({ children }: { children: string | null | undefined }) {
  if (!children) return null
  return (
    <details className="more-about">
      <summary>Mehr dazu<Icon name="chevron-down" size={14} /></summary>
      <p>{children}</p>
    </details>
  )
}
