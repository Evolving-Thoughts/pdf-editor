import { LOCALES, dictionary, t } from '../i18n'
import { chooseLanguage, useLocale } from './useLocale'

/** DE | EN: each name in its own language, so a reader who cannot read the current one still finds theirs. */
export function LanguageSwitch({ className }: { className?: string }) {
  const locale = useLocale()
  return (
    <div className={`language-switch${className ? ` ${className}` : ''}`} role="group" aria-label={t.language.label}>
      {LOCALES.map(option => (
        <button key={option} type="button" lang={option} aria-pressed={option === locale} aria-label={dictionary(option).language[option]}
          onClick={() => chooseLanguage(option)}>
          {option.toUpperCase()}
        </button>
      ))}
    </div>
  )
}
