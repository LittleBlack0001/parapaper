import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n'

export default function EnginePicker({
  engine,
  onEngine,
  anthropicKey,
  onAnthropicKey,
  rememberKey,
  onRememberKey,
  keyMissing,
  pendingFile,
  onContinue,
}: {
  engine: string
  onEngine: (e: string) => void
  anthropicKey: string
  onAnthropicKey: (k: string) => void
  rememberKey: boolean
  onRememberKey: (remember: boolean) => void
  /** A file was dropped with Claude picked and no key to use. */
  keyMissing: boolean
  /** Name of that held-back file once a key has been entered, else null. */
  pendingFile: string | null
  onContinue: () => void
}) {
  const { t } = useI18n()
  const keyInput = useRef<HTMLInputElement>(null)

  // A file was refused for want of a key: put the cursor where the key goes.
  useEffect(() => {
    if (keyMissing) keyInput.current?.focus()
  }, [keyMissing])

  return (
    <div className="mb-4">
      <p className="mb-1.5 text-xs font-medium text-slate-600">{t('engine.label')}</p>
      <div className="flex gap-2">
        {(['deepl', 'claude'] as const).map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onEngine(id)}
            className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              engine === id
                ? 'border-sky-500 bg-sky-50 text-sky-700'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            {t(id === 'deepl' ? 'engine.deepl' : 'engine.claude')}
          </button>
        ))}
      </div>

      {engine === 'claude' && (
        <div className="mt-3">
          <label
            htmlFor="anthropic-key"
            className="mb-1 block text-xs font-medium text-slate-600"
          >
            {t('engine.anthropicKey')}
          </label>
          <input
            id="anthropic-key"
            ref={keyInput}
            type="password"
            value={anthropicKey}
            onChange={(e) => onAnthropicKey(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && pendingFile) onContinue()
            }}
            placeholder={t('engine.anthropicKeyPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            aria-invalid={keyMissing}
            className={`w-full rounded-lg border px-3 py-2 font-mono text-xs outline-none ${
              keyMissing
                ? 'border-red-400 focus:border-red-500'
                : 'border-slate-300 focus:border-sky-500'
            }`}
          />
          {keyMissing && (
            <p role="alert" className="mt-1 text-xs font-medium text-red-700">
              {t('engine.keyRequired')}
            </p>
          )}
          {pendingFile && (
            <button
              type="button"
              onClick={onContinue}
              className="mt-2 max-w-full truncate rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
            >
              {t('engine.continueWith', { name: pendingFile })}
            </button>
          )}
          <p className="mt-1 text-xs text-slate-500">{t('engine.keyTransport')}</p>

          <label className="mt-2 flex items-start gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={rememberKey}
              onChange={(e) => onRememberKey(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0"
            />
            <span>
              <span className="font-medium">{t('engine.rememberKey')}</span>
              <span className="mt-0.5 block text-amber-700">{t('engine.rememberRisk')}</span>
            </span>
          </label>
        </div>
      )}
    </div>
  )
}
