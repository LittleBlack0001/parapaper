import { useI18n } from '../i18n'
import type { Language } from '../api'

interface Props {
  filename: string
  chosen: string
  detected: string
  languages: Language[]
  /** Adopt the detected language and translate. */
  onFix: () => void
  /** Keep the chosen language anyway. */
  onProceed: () => void
  onCancel: () => void
}

/**
 * Shown when the document does not look like the chosen source language.
 *
 * This exists because the failure is silent and expensive: DeepL bills the full
 * document, ignores the wrong source hint, and — when the document is already
 * in the target language — returns it unchanged. You pay tens of thousands of
 * characters for nothing. Detection can misread mixed-script papers, so this
 * asks rather than blocks.
 */
export default function LanguageMismatch({
  filename,
  chosen,
  detected,
  languages,
  onFix,
  onProceed,
  onCancel,
}: Props) {
  const { t } = useI18n()
  const label = (id: string) => languages.find((l) => l.id === id)?.label ?? id
  const wouldBeWasted = detected === chosen ? false : true

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-xl bg-white p-5 shadow-xl"
      >
        <p className="text-sm font-semibold text-slate-900">{t('mismatch.title')}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{filename}</p>

        <div className="mt-3 rounded-lg bg-slate-50 p-3 text-xs">
          <div className="flex justify-between gap-4">
            <span className="text-slate-500">{t('mismatch.youChose')}</span>
            <span className="font-medium text-slate-800">{label(chosen)}</span>
          </div>
          <div className="mt-1 flex justify-between gap-4">
            <span className="text-slate-500">{t('mismatch.looksLike')}</span>
            <span className="font-medium text-sky-700">{label(detected)}</span>
          </div>
        </div>

        {wouldBeWasted && (
          <p className="mt-3 text-xs text-amber-700">{t('mismatch.warning')}</p>
        )}

        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('coloradder.cancel')}
          </button>
          <button
            onClick={onProceed}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('mismatch.proceed')}
          </button>
          <button
            onClick={onFix}
            className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
          >
            {t('mismatch.useDetected', { lang: label(detected) })}
          </button>
        </div>
      </div>
    </div>
  )
}
