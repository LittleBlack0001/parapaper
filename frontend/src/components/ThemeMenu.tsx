import { useI18n } from '../i18n'
import { useThemePref, type ThemePref } from '../theme'

const ICONS: Record<ThemePref, string> = {
  // Half-filled circle: follows the device.
  system: 'M12 3a9 9 0 1 0 0 18V3Z M12 3a9 9 0 1 1 0 18',
  // Sun.
  light:
    'M12 3v2m0 14v2m9-9h-2M5 12H3m15.364-6.364-1.414 1.414M7.05 16.95l-1.414 1.414m12.728 0-1.414-1.414M7.05 7.05 5.636 5.636M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
  // Moon.
  dark: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z',
}

const ORDER: ThemePref[] = ['system', 'light', 'dark']

/**
 * Light / dark / follow-the-device.
 *
 * `compact` is a single icon button that cycles, for the crowded reader
 * header; otherwise a labelled menu matching the interface-language picker.
 */
export default function ThemeMenu({ compact = false }: { compact?: boolean }) {
  const { t } = useI18n()
  const [pref, setPref] = useThemePref()
  const label = (p: ThemePref) => t(`theme.${p}` as const)

  const icon = (
    <svg
      className={compact ? 'h-4 w-4' : 'h-3.5 w-3.5 text-slate-400'}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path strokeLinecap="round" strokeLinejoin="round" d={ICONS[pref]} />
    </svg>
  )

  if (compact) {
    const next = ORDER[(ORDER.indexOf(pref) + 1) % ORDER.length]
    return (
      <button
        onClick={() => setPref(next)}
        title={`${t('theme.label')}:${label(pref)}`}
        aria-label={`${t('theme.label')}:${label(pref)}`}
        className="rounded p-1.5 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 coarse:min-h-[44px] coarse:min-w-[44px] coarse:p-3"
      >
        {icon}
      </button>
    )
  }

  return (
    <label className="flex items-center gap-1.5">
      <span className="sr-only">{t('theme.label')}</span>
      {icon}
      <select
        value={pref}
        onChange={(e) => setPref(e.target.value as ThemePref)}
        title={t('theme.label')}
        className="cursor-pointer rounded border-none bg-transparent py-0.5 pl-0 pr-5 text-xs text-slate-500 outline-none hover:text-slate-800 focus:text-slate-800"
      >
        {ORDER.map((p) => (
          <option key={p} value={p}>
            {label(p)}
          </option>
        ))}
      </select>
    </label>
  )
}
