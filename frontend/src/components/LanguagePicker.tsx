import { useI18n } from '../i18n'
import type { Language } from '../api'

interface Props {
  languages: Language[]
  source: string
  target: string
  onSource: (id: string) => void
  onTarget: (id: string) => void
  disabled?: boolean
}

export default function LanguagePicker({
  languages,
  source,
  target,
  onSource,
  onTarget,
  disabled,
}: Props) {
  const { t } = useI18n()
  const same = source === target

  const swap = () => {
    onSource(target)
    onTarget(source)
  }

  return (
    <div className="mb-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label={t('lang.source')} value={source} onChange={onSource} languages={languages} disabled={disabled} />

        <button
          onClick={swap}
          disabled={disabled}
          title={t('lang.swap')}
          aria-label={t('lang.swap')}
          className="mb-0.5 rounded-lg border border-slate-300 p-1.5 text-slate-500 hover:bg-slate-50 hover:text-slate-800 disabled:opacity-40"
        >
          <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.6} viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5" />
          </svg>
        </button>

        <Field label={t('lang.target')} value={target} onChange={onTarget} languages={languages} disabled={disabled} />
      </div>

      {same && (
        <p className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800">
          {t('lang.sameNotice')}
        </p>
      )}
    </div>
  )
}

function Field({
  label,
  value,
  onChange,
  languages,
  disabled,
}: {
  label: string
  value: string
  onChange: (id: string) => void
  languages: Language[]
  disabled?: boolean
}) {
  return (
    <label className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="text-xs font-medium text-slate-500">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-500 disabled:opacity-50"
      >
        {languages.map((l) => (
          <option key={l.id} value={l.id}>
            {l.label}
          </option>
        ))}
      </select>
    </label>
  )
}
