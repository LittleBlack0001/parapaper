import { useState } from 'react'
import { useI18n } from '../i18n'
import { saveDeeplKey } from '../api'

/**
 * First-run screen, shown when no DeepL key is configured.
 *
 * The app is useless without a key, and the previous behaviour — a warning
 * banner telling you to edit a .env file — assumes the reader is comfortable
 * with a terminal. This walks through getting one instead, and the key is
 * checked against DeepL before being saved so a typo surfaces here rather than
 * as a failed translation ten minutes later.
 */
export default function SetupDialog({
  onDone,
  canSetKey = true,
}: {
  onDone: () => void
  /**
   * False in a container. The backend refuses to write the key there — it
   * would land inside the image and vanish on the next rebuild — so step 3
   * gives the environment-variable route instead of a box that always fails.
   */
  canSetKey?: boolean
}) {
  const { t } = useI18n()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async () => {
    const trimmed = key.trim()
    if (!trimmed || busy) return
    setBusy(true)
    setError(null)
    try {
      await saveDeeplKey(trimmed)
      setKey('')
      onDone()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const looksFree = key.trim().endsWith(':fx')

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="max-h-full w-full max-w-lg overflow-auto rounded-2xl bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-semibold text-slate-900">{t('setup.title')}</h2>
        <p className="mt-1 text-sm text-slate-600">{t('setup.intro')}</p>

        <ol className="mt-4 space-y-3">
          <Step n={1} title={t('setup.step1')}>
            <a
              href="https://www.deepl.com/pro-api"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
            >
              {t('setup.openDeepl')}
              <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 6H5.25A2.25 2.25 0 0 0 3 8.25v10.5A2.25 2.25 0 0 0 5.25 21h10.5A2.25 2.25 0 0 0 18 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25" />
              </svg>
            </a>
            <p className="mt-1.5 text-xs text-slate-500">{t('setup.step1Note')}</p>
          </Step>

          <Step n={2} title={t('setup.step2')}>
            <p className="text-xs text-slate-500">{t('setup.step2Note')}</p>
          </Step>

          <Step n={3} title={canSetKey ? t('setup.step3') : t('setup.step3Env')}>
            {!canSetKey ? (
              <>
                <p className="text-xs text-slate-500">{t('setup.envNote')}</p>
                <pre className="mt-1.5 overflow-x-auto rounded-lg bg-[#0f172a] px-3 py-2 font-mono text-[11px] leading-relaxed text-[#f1f5f9]">
                  <code>{'DEEPL_API_KEY=your-key-here\n\ndocker compose up -d'}</code>
                </pre>
              </>
            ) : (
            <input
              type="password"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && submit()}
              placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx"
              autoComplete="off"
              spellCheck={false}
              aria-label={t('setup.keyLabel')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs outline-none focus:border-sky-500"
            />
            )}
            {canSetKey && looksFree && (
              <p className="mt-1 text-xs text-emerald-600">{t('setup.freeKeyOk')}</p>
            )}
          </Step>
        </ol>

        {error && (
          <p role="alert" className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </p>
        )}

        <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
          {t('setup.privacy')}
        </p>

        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onDone}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('setup.later')}
          </button>
          {canSetKey && (
            <button
              onClick={submit}
              disabled={!key.trim() || busy}
              className="rounded-lg bg-sky-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-40"
            >
              {busy ? t('setup.checking') : t('setup.save')}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function Step({
  n,
  title,
  children,
}: {
  n: number
  title: string
  children: React.ReactNode
}) {
  return (
    <li className="flex gap-3">
      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-700">
        {n}
      </span>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 text-sm font-medium text-slate-800">{title}</p>
        {children}
      </div>
    </li>
  )
}
