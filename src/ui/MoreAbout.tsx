import type { HelpTopic } from '../core/help'
import { HelpLink } from './HelpLink'
import { Icon } from './Icon'
import { t } from '../i18n'

/** „Mehr dazu“ under an everyday sentence: the technical name or reason, for whoever wants it (T26.14), and the way on to the
 *  section of the help that explains it (T26.17). */
export function MoreAbout({ children, help }: { children: string | null | undefined; help: HelpTopic }) {
  if (!children) return null
  return (
    <details className="more-about">
      <summary>{t.common.moreAbout}<Icon name="chevron-down" size={14} /></summary>
      <p>{children}</p>
      <HelpLink topic={help} />
    </details>
  )
}
