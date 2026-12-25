import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Dropzone from './components/Dropzone'
import EnginePicker from './components/EnginePicker'
import LanguageMismatch from './components/LanguageMismatch'
import LanguagePicker from './components/LanguagePicker'
import Library from './components/Library'
import NetworkPanel from './components/NetworkPanel'
import Reader from './components/Reader'
import SetupDialog from './components/SetupDialog'
import StoragePanel from './components/StoragePanel'
import UiLanguageMenu from './components/UiLanguageMenu'
import ThemeMenu from './components/ThemeMenu'
import { useI18n } from './i18n'
import {
  OfflineContext,
  cachedLibrary,
  offlineSupported,
  rememberLibrary,
  sendHeldMarks,
  useOfflineStore,
} from './offline'
import {
  ApiError,
  cancelJob,
  detectLanguage,
  errorMessageKey,
  getHealth,
  getLanguages,
  getLibrary,
  pollJob,
  uploadPdf,
  type Health,
  type Job,
  type Language,
  type LibraryPaper,
} from './api'

const LS_ENGINE = 'paper-translator.engine'
const ANTHROPIC_KEY = 'paper-translator.anthropicKey'
const LS_REMEMBER_KEY = 'paper-translator.rememberAnthropicKey'

/**
 * Puts the Anthropic key in exactly one place: sessionStorage by default, so
 * closing the tab clears it, or localStorage when "remember" is ticked. The
 * other store is always emptied, so unticking really does forget it.
 */
function storeAnthropicKey(key: string, remember: boolean) {
  try {
    const [keep, drop] = remember ? [localStorage, sessionStorage] : [sessionStorage, localStorage]
    if (key) keep.setItem(ANTHROPIC_KEY, key)
    else keep.removeItem(ANTHROPIC_KEY)
    drop.removeItem(ANTHROPIC_KEY)
    if (remember) localStorage.setItem(LS_REMEMBER_KEY, '1')
    else localStorage.removeItem(LS_REMEMBER_KEY)
  } catch {}
}

type Phase = 'idle' | 'uploading' | 'translating' | 'done' | 'error'

/** What the error screen shows: the backend's text, and its code if any. */
interface Failure {
  message: string
  code?: string | null
}

const asFailure = (e: unknown): Failure => ({
  message: e instanceof Error ? e.message : String(e),
  code: e instanceof ApiError ? e.code : null,
})

export default function App() {
  const { t } = useI18n()
  const [phase, setPhase] = useState<Phase>('idle')
  const [health, setHealth] = useState<Health | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [filename, setFilename] = useState('')
  const [uploadFraction, setUploadFraction] = useState(0)
  const [job, setJob] = useState<Job | null>(null)
  const [error, setError] = useState<Failure | null>(null)
  const [library, setLibrary] = useState<LibraryPaper[]>([])
  // Set when an upload turned out to be one we had already translated.
  const [reused, setReused] = useState(false)
  const [langs, setLangs] = useState<Language[]>([])
  const [source, setSource] = useState('en')
  const [target, setTarget] = useState('zh-hant')
  const [engine, setEngine] = useState<string>(() => {
    try { return localStorage.getItem(LS_ENGINE) || 'deepl' } catch { return 'deepl' }
  })
  const [rememberKey, setRememberKey] = useState<boolean>(() => {
    try {
      // A key saved before this option existed was already being remembered:
      // show the box ticked, so it can be seen and unticked, rather than
      // leaving it stored without saying so.
      return localStorage.getItem(LS_REMEMBER_KEY) === '1' || !!localStorage.getItem(ANTHROPIC_KEY)
    } catch { return false }
  })
  const [anthropicKey, setAnthropicKey] = useState<string>(() => {
    try {
      return localStorage.getItem(ANTHROPIC_KEY) || sessionStorage.getItem(ANTHROPIC_KEY) || ''
    } catch { return '' }
  })
  /** A dropped file held back because Claude was picked with no key to use. */
  const [keyBlocked, setKeyBlocked] = useState<File | null>(null)
  /** Pending upload held back because its language looks wrong. */
  const [mismatch, setMismatch] = useState<{ file: File; detected: string } | null>(null)
  /** Job id of the run in flight, so Cancel can actually stop it. */
  const runningJobRef = useRef<string | null>(null)
  /** First-run setup. Opens by itself when no key is configured. */
  const [setupOpen, setSetupOpen] = useState(false)
  /**
   * Whether the setup screen has been waved away this session.
   *
   * A ref, not state, and the distinction is the whole bug: dismissing calls
   * refreshHealth() in the same tick, so a callback holding a captured copy of
   * the state still saw "not dismissed" and reopened the dialog it had just
   * closed — which is why it took two presses of Later to shut. A ref always
   * reads the current value, and nothing here renders from it.
   */
  const setupDismissed = useRef(false)

  // Keeps a stale poll from a previous run overwriting current state.
  const runIdRef = useRef(0)
  const lastFileRef = useRef<File | null>(null)

  /** The computer cannot be reached; only papers kept on this device open. */
  const [offline, setOffline] = useState(false)
  const store = useOfflineStore(offline)

  const handleSetEngine = useCallback((e: string) => {
    setEngine(e)
    setKeyBlocked(null)
    try { localStorage.setItem(LS_ENGINE, e) } catch {}
  }, [])

  const handleSetAnthropicKey = useCallback((k: string) => {
    setAnthropicKey(k)
    storeAnthropicKey(k, rememberKey)
  }, [rememberKey])

  const handleSetRememberKey = useCallback((r: boolean) => {
    setRememberKey(r)
    storeAnthropicKey(anthropicKey, r)
  }, [anthropicKey])

  const refreshLibrary = useCallback(() => {
    getLibrary().then(
      (papers) => {
        setLibrary(papers)
        void rememberLibrary(papers)
      },
      // Keep what is on screen: a failed refresh usually means the connection
      // just dropped, and an empty shelf would be the wrong answer to that.
      () => {},
    )
  }, [])

  /** Show what is on the device, and stop offering what needs the computer. */
  const goOffline = useCallback(async () => {
    setOffline(true)
    setHealthError(null)
    setLibrary(await cachedLibrary())
  }, [])

  const unreachable = useCallback(
    (e: Error) => {
      if (offlineSupported()) void goOffline()
      // Without offline support (plain http) there is nothing to fall back to.
      // An unreachable server surfaces as the browser's own wording — Safari
      // says only "Load failed" — so say plainly what is wrong.
      else setHealthError(e instanceof TypeError ? t('error.unreachable') : e.message)
    },
    [goOffline, t],
  )

  /** Try the computer again; on success, catch up on what happened meanwhile. */
  const reconnect = useCallback(async (): Promise<boolean> => {
    try {
      const h = await getHealth()
      setHealth(h)
      setHealthError(null)
      setOffline(false)
      refreshLibrary()
      // Marks drawn while away go up as soon as the computer is back.
      void sendHeldMarks()
      return true
    } catch {
      return false
    }
  }, [refreshLibrary])

  // While offline, keep checking quietly: when the app is brought back to the
  // foreground, and every 20 s while it is on screen. The 'online' event below
  // only fires when the device itself regains a network, not when the computer
  // or the app on it comes back, so without this offline mode could outlast
  // the problem that caused it until someone thought to press Reconnect.
  useEffect(() => {
    if (!offline) return
    const tryAgain = () => {
      if (document.visibilityState === 'visible') void reconnect()
    }
    const timer = setInterval(tryAgain, 20_000)
    document.addEventListener('visibilitychange', tryAgain)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', tryAgain)
    }
  }, [offline, reconnect])

  useEffect(() => {
    const back = () => {
      if (offline) void reconnect()
    }
    const gone = () => {
      if (offlineSupported()) void goOffline()
    }
    window.addEventListener('online', back)
    window.addEventListener('offline', gone)
    return () => {
      window.removeEventListener('online', back)
      window.removeEventListener('offline', gone)
    }
  }, [offline, reconnect, goOffline])

  /**
   * The library plus papers kept here that it does not list — deleted on the
   * computer, or seen after the cached list was taken. The copy on the device
   * still opens, so it stays on the shelf rather than silently vanishing.
   */
  const shelf = useMemo(() => {
    const out = [...library]
    for (const p of store.kept.values()) {
      if (!out.some((x) => x.jobId === p.jobId)) out.push(p)
    }
    return out
  }, [library, store.kept])

  const refreshHealth = useCallback(
    () =>
      getHealth().then((h) => {
        setHealth(h)
        // Nothing works without a key, so offer to set one up straight away —
        // but only when DeepL is the selected engine; Claude uses a BYOK key.
        if (engine === 'deepl' && !h.deeplConfigured && !setupDismissed.current)
          setSetupOpen(true)
        return h
      }),
    [engine],
  )

  useEffect(() => {
    // One retry before calling it offline. A request aborted by a momentary
    // network change (seen as ERR_NETWORK_CHANGED, typical of a laptop waking
    // its Wi-Fi or a VPN adapter shifting) otherwise put the app into offline
    // mode while the computer was perfectly reachable.
    getHealth()
      .catch(() => new Promise((r) => setTimeout(r, 1500)).then(getHealth))
      .then((h) => {
        setHealth(h)
        if (engine === 'deepl' && !h.deeplConfigured) setSetupOpen(true)
        // Marks drawn offline in an earlier session that never got sent.
        void sendHeldMarks()
      })
      .catch(unreachable)
    // The menu and its defaults come from the backend (.env drives them).
    getLanguages().then(
      (m) => {
        setLangs(m.languages)
        setSource(m.defaultSource)
        setTarget(m.defaultTarget)
      },
      () => setLangs([]),
    )
    refreshLibrary()
  }, [refreshLibrary])

  /** Open an already-translated paper straight from the library. */
  const open = useCallback((paper: LibraryPaper) => {
    runIdRef.current++
    setFilename(paper.filename)
    setError(null)
    setReused(false)
    setJob({
      jobId: paper.jobId,
      status: 'done',
      progress: 1,
      stage: 'Done',
      filename: paper.filename,
      title: paper.title,
      error: null,
      // Carried through so a partly-translated paper still says so when it is
      // reopened later, not just on the run that produced it.
      warning: paper.warning,
      source: paper.source,
      target: paper.target,
      translated: paper.source !== paper.target,
      files: {
        mono: `/api/files/${paper.jobId}/mono`,
        dual: `/api/files/${paper.jobId}/dual`,
      },
    })
    setPhase('done')
  }, [])

  const translate = useCallback(async (file: File) => {
    const runId = ++runIdRef.current
    lastFileRef.current = file
    setFilename(file.name)
    setError(null)
    setJob(null)
    setReused(false)
    setMismatch(null)
    setUploadFraction(0)
    setPhase('uploading')

    try {
      const { jobId, reused: wasReused } = await uploadPdf(
        file, source, target,
        (f) => { if (runId === runIdRef.current) setUploadFraction(f) },
        engine,
        anthropicKey || undefined,
      )
      if (runId !== runIdRef.current) return

      runningJobRef.current = jobId
      setPhase('translating')
      const finished = await pollJob(jobId, (j) => {
        if (runId === runIdRef.current) setJob(j)
      })
      if (runId !== runIdRef.current) return

      runningJobRef.current = null
      if (finished.status === 'error') {
        setError({
          message: finished.error ?? 'Translation failed for an unknown reason.',
          code: finished.errorCode,
        })
        setPhase('error')
      } else {
        // The backend recognised the file and charged DeepL nothing.
        setReused(Boolean(wasReused))
        setPhase('done')
        refreshLibrary()
      }
    } catch (e) {
      if (runId !== runIdRef.current) return
      setError(asFailure(e))
      setPhase('error')
    }
  }, [refreshLibrary, source, target, engine, anthropicKey])

  /**
   * Entry point for a dropped file: check the language before committing.
   *
   * A Chinese document with English → Chinese selected is billed in full and
   * comes back untranslated, so it is worth a couple of hundred characters to
   * catch that first. Detection only ever warns — it can misread a mixed-script
   * paper, and blocking would then stop a legitimate translation.
   */
  /**
   * Claude is picked but there is no key — none typed here and none in the
   * server's .env. Caught before uploading, not left to the server: otherwise
   * the whole PDF goes up first, only to be refused.
   */
  const needsClaudeKey =
    engine === 'claude' &&
    source !== target &&
    !anthropicKey.trim() &&
    !health?.anthropicConfigured

  const start = useCallback(
    async (file: File) => {
      if (needsClaudeKey) {
        setKeyBlocked(file)
        return
      }
      setKeyBlocked(null)
      setFilename(file.name)
      setPhase('uploading')
      setUploadFraction(0)
      const detected = await detectLanguage(file)
      if (detected && detected !== source) {
        setMismatch({ file, detected })
        setPhase('idle')
        return
      }
      translate(file)
    },
    [source, translate, needsClaudeKey],
  )

  /** Carry on with the held-back file once a key has been entered. */
  const continueBlocked = useCallback(() => {
    const file = keyBlocked
    setKeyBlocked(null)
    if (file) start(file)
  }, [keyBlocked, start])

  const reset = useCallback(() => {
    runIdRef.current++
    // Tell the backend to stop: without this the worker kept translating —
    // and kept being billed — after the screen had moved on.
    if (runningJobRef.current) {
      cancelJob(runningJobRef.current)
      runningJobRef.current = null
    }
    setPhase('idle')
    setJob(null)
    setError(null)
    setFilename('')
    setUploadFraction(0)
    setReused(false)
    setMismatch(null)
    setKeyBlocked(null)
    refreshLibrary()
  }, [refreshLibrary])

  const retry = useCallback(() => {
    const file = lastFileRef.current
    if (!file) return
    if (needsClaudeKey) {
      // Back to the start screen, where the key field is.
      setError(null)
      setPhase('idle')
      setKeyBlocked(file)
      return
    }
    translate(file)
  }, [translate, needsClaudeKey])

  /** Proceed with the upload the mismatch dialog was holding back. */
  const acceptMismatch = useCallback(() => {
    const pending = mismatch
    setMismatch(null)
    if (pending) translate(pending.file)
  }, [mismatch, translate])

  /** Adopt the detected language, then translate. */
  const fixMismatch = useCallback(() => {
    const pending = mismatch
    setMismatch(null)
    if (!pending) return
    setSource(pending.detected)
    // translate() closes over `source`, so pass the corrected value explicitly
    // rather than relying on the state update landing first.
    void (async () => {
      const runId = ++runIdRef.current
      setFilename(pending.file.name)
      setError(null)
      setPhase('uploading')
      try {
        const { jobId, reused: r } = await uploadPdf(
          pending.file,
          pending.detected,
          target,
          (f) => runId === runIdRef.current && setUploadFraction(f),
          engine,
          anthropicKey || undefined,
        )
        if (runId !== runIdRef.current) return
        runningJobRef.current = jobId
        setPhase('translating')
        const done = await pollJob(jobId, (j) => runId === runIdRef.current && setJob(j))
        if (runId !== runIdRef.current) return
        runningJobRef.current = null
        if (done.status === 'error') {
          setError({ message: done.error ?? 'Translation failed.', code: done.errorCode })
          setPhase('error')
        } else {
          setReused(Boolean(r))
          setPhase('done')
          refreshLibrary()
        }
      } catch (e) {
        if (runId !== runIdRef.current) return
        setError(asFailure(e))
        setPhase('error')
      }
    })()
  }, [mismatch, target, refreshLibrary, engine, anthropicKey])

  const busy = phase === 'uploading' || phase === 'translating'

  // The reader takes over the whole viewport: the intro copy is irrelevant once
  // you are actually reading, and the panes need every pixel.
  if (phase === 'done' && job?.files) {
    const title = job.title || filename.replace(/\.pdf$/i, '')
    // What gets stored if this paper is kept: the library's own entry when
    // there is one, else built from the job that has just finished.
    const summary: LibraryPaper = shelf.find((p) => p.jobId === job.jobId) ?? {
      jobId: job.jobId,
      filename,
      title,
      createdAt: new Date().toISOString(),
      pages: 0,
      warning: job.warning ?? null,
      source: job.source,
      target: job.target,
    }
    return (
      <OfflineContext.Provider value={store}>
        <Reader
          jobId={job.jobId}
          filename={filename}
          title={title}
          onReset={reset}
          reused={reused}
          translated={job.translated}
          warning={job.warning}
          summary={summary}
        />
      </OfflineContext.Provider>
    )
  }

  return (
    <OfflineContext.Provider value={store}>
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <div className="mx-auto max-w-3xl px-4 py-10">
        <header className="mb-8 flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Parapaper</h1>
            {/* Was "Drop an English PDF … Chinese-only version" — stale since
                both languages became selectable. */}
            <p className="mt-1 text-sm text-slate-600">{t('app.tagline')}</p>
          </div>
          <div className="flex flex-col items-end gap-1">
            <UiLanguageMenu />
            <ThemeMenu />
          </div>
        </header>

        {healthError && (
          <Banner tone="red">
            <p>{healthError}</p>
            {/* Only reached without offline support: say how to get it. */}
            <p className="mt-1">{t('offline.needsHttps')}</p>
          </Banner>
        )}

        {offline && <OfflineBanner onRetry={reconnect} />}

        {!offline && health && engine === 'deepl' && !health.deeplConfigured && (
          <Banner tone="amber">
            <div className="flex flex-wrap items-center gap-3">
              <span className="flex-1">{t('setup.intro')}</span>
              <button
                onClick={() => setSetupOpen(true)}
                className="shrink-0 rounded-lg bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700"
              >
                {t('setup.reopen')}
              </button>
            </div>
          </Banner>
        )}

        <main className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {phase === 'idle' && (
            <>
              {offline ? (
                // Translating happens on the computer; offer only what works.
                <p className="rounded-xl border border-dashed border-slate-300 px-4 py-8 text-center text-sm text-slate-500">
                  {t('offline.noTranslate')}
                </p>
              ) : (
                <>
                  {langs.length > 0 && (
                    <LanguagePicker
                      languages={langs}
                      source={source}
                      target={target}
                      onSource={setSource}
                      onTarget={setTarget}
                    />
                  )}
                  <EnginePicker
                    engine={engine}
                    onEngine={handleSetEngine}
                    anthropicKey={anthropicKey}
                    onAnthropicKey={handleSetAnthropicKey}
                    rememberKey={rememberKey}
                    onRememberKey={handleSetRememberKey}
                    keyMissing={keyBlocked !== null && needsClaudeKey}
                    pendingFile={keyBlocked && !needsClaudeKey ? keyBlocked.name : null}
                    onContinue={continueBlocked}
                  />
                  <Dropzone onFile={start} maxUploadMb={health?.maxUploadMb ?? 50} />
                  <NetworkPanel />
                  <StoragePanel onPurged={refreshLibrary} />
                </>
              )}
              <Library papers={shelf} onOpen={open} onChanged={refreshLibrary} />
            </>
          )}

          {busy && (
            <Progress
              filename={filename}
              phase={phase}
              uploadFraction={uploadFraction}
              job={job}
              onCancel={reset}
            />
          )}

          {phase === 'error' && (
            <ErrorState filename={filename} failure={error!} onRetry={retry} onReset={reset} />
          )}
        </main>

        {setupOpen && engine === 'deepl' && (
          <SetupDialog
            canSetKey={health?.canSetKey !== false}
            onDone={() => {
              setSetupOpen(false)
              setupDismissed.current = true
              // Pick up the new key without a reload.
              refreshHealth().catch(() => {})
            }}
          />
        )}

        {mismatch && (
          <LanguageMismatch
            filename={mismatch.file.name}
            chosen={source}
            detected={mismatch.detected}
            languages={langs}
            onFix={fixMismatch}
            onProceed={acceptMismatch}
            onCancel={() => {
              setMismatch(null)
              setPhase('idle')
            }}
          />
        )}

        <footer className="mt-8 space-y-1 text-xs text-slate-500">
          <p>{t('footer.license')}</p>
          {/* AGPL §13: network users must be offered the source. */}
          <p>
            <a
              className="underline hover:text-slate-700"
              href="https://github.com/Byaidu/PDFMathTranslate"
              target="_blank"
              rel="noreferrer"
            >
              {t('footer.source')}
            </a>{' '}
            · {t('footer.rights')}
          </p>
        </footer>
      </div>
    </div>
    </OfflineContext.Provider>
  )
}

function OfflineBanner({ onRetry }: { onRetry: () => Promise<boolean> }) {
  const { t } = useI18n()
  const [trying, setTrying] = useState(false)
  const [failed, setFailed] = useState(false)
  return (
    <Banner tone="amber">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex-1">
          {t('offline.banner')}
          {failed && <span className="ml-1 font-medium">{t('offline.stillAway')}</span>}
        </span>
        <button
          onClick={async () => {
            setTrying(true)
            setFailed(!(await onRetry()))
            setTrying(false)
          }}
          disabled={trying}
          className="shrink-0 rounded-lg bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700 disabled:opacity-60 coarse:min-h-[44px] coarse:px-4"
        >
          {trying ? t('offline.retrying') : t('offline.retry')}
        </button>
      </div>
    </Banner>
  )
}

function Banner({ tone, children }: { tone: 'red' | 'amber'; children: React.ReactNode }) {
  const tones = {
    red: 'border-red-200 bg-red-50 text-red-800',
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
  }
  return (
    <div role="alert" className={`mb-4 rounded-lg border px-4 py-3 text-sm ${tones[tone]}`}>
      {children}
    </div>
  )
}

function Progress({
  filename,
  phase,
  uploadFraction,
  job,
  onCancel,
}: {
  filename: string
  phase: Phase
  uploadFraction: number
  job: Job | null
  onCancel: () => void
}) {
  const { t } = useI18n()
  const uploading = phase === 'uploading'
  // During upload we always know the fraction. During translation pdf2zh
  // reports page progress; until the first tick arrives we show a bar with no
  // known width rather than a fake number.
  const fraction = uploading ? uploadFraction : job?.progress ?? null
  // Stage text comes from the backend and stays English — it names pdf2zh's
  // own phases, and localising it would mean shipping the message catalogue
  // to the server too.
  const label = uploading
    ? t('progress.uploading', { pct: Math.round(uploadFraction * 100) })
    : job?.stage ?? t('progress.starting')

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-4">
        <p className="truncate text-sm font-medium text-slate-700">{filename}</p>
        <button
          onClick={onCancel}
          className="shrink-0 text-xs text-slate-500 underline hover:text-slate-700"
        >
          {t('progress.cancel')}
        </button>
      </div>

      <div
        className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={fraction !== null ? Math.round(fraction * 100) : undefined}
      >
        {fraction !== null ? (
          <div
            className="h-full rounded-full bg-sky-500 transition-[width] duration-300"
            style={{ width: `${Math.max(2, fraction * 100)}%` }}
          />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-sky-400" />
        )}
      </div>

      <p className="mt-2 flex items-center gap-2 text-sm text-slate-600">
        <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-sky-500" />
        {label}
        {fraction !== null && !uploading && (
          <span className="text-slate-400">{Math.round(fraction * 100)}%</span>
        )}
      </p>

      {!uploading && <p className="mt-3 text-xs text-slate-500">{t('progress.firstRun')}</p>}
    </div>
  )
}

function ErrorState({
  filename,
  failure,
  onRetry,
  onReset,
}: {
  filename: string
  failure: Failure
  onRetry: () => void
  onReset: () => void
}) {
  const { t } = useI18n()
  // Known failures (a missing or rejected key) in the reader's language, and
  // re-translated if they switch language while it is on screen.
  const known = errorMessageKey(failure.code)
  const message = known ? t(known) : failure.message
  return (
    <div>
      <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3">
        <p className="text-sm font-medium text-red-800">{t('error.title')}</p>
        <p className="mt-1 truncate text-xs text-red-700">{filename}</p>
        {/* pdf2zh/DeepL errors are the actionable part — show them verbatim. */}
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-red-100/60 p-2 text-xs text-red-900">
          {message}
        </pre>
      </div>
      <div className="mt-4 flex gap-2">
        <button
          onClick={onRetry}
          className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-700"
        >
          {t('error.retry')}
        </button>
        <button
          onClick={onReset}
          className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          {t('error.chooseAnother')}
        </button>
      </div>
    </div>
  )
}
