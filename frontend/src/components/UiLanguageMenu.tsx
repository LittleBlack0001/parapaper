import { LOCALE_NAMES, UI_LOCALES, useI18n } from '../i18n'

/** Switches the language of the interface itself, not of the translation. */
export default function UiLanguageMenu() {
  const { locale, override, setOverride, t } = useI18n()

  return (
    <label className="flex items-center gap-1.5">
      <span className="sr-only">{t('app.uiLanguage')}</span>
      <svg
        className="h-3.5 w-3.5 text-slate-400"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M12 21a9 9 0 1 0 0-18m0 18a9 9 0 1 1 0-18m0 18c2.5 0 4.5-4 4.5-9s-2-9-4.5-9m0 18c-2.5 0-4.5-4-4.5-9s2-9 4.5-9M3.6 9h16.8M3.6 15h16.8"
        />
      </svg>
      <select
        value={override ?? 'auto'}
        onChange={(e) => setOverride(e.target.value === 'auto' ? null : e.target.value)}
        title={t('app.uiLanguage')}
        className="cursor-pointer rounded border-none bg-transparent py-0.5 pl-0 pr-5 text-xs text-slate-500 outline-none hover:text-slate-800 focus:text-slate-800"
      >
        {/* "Auto" is named in the detected language, so it reads correctly
            before any manual choice is made. */}
        <option value="auto">{t('app.uiAuto')}</option>
        {UI_LOCALES.map((id) => (
          <option key={id} value={id}>
            {LOCALE_NAMES[id] ?? id}
          </option>
        ))}
      </select>
      {!override && (
        <span className="whitespace-nowrap text-[10px] text-slate-400">{LOCALE_NAMES[locale] ?? locale}</span>
      )}
    </label>
  )
}
