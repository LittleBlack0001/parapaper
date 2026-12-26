import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SourcePane from './SourcePane'
import EditableTitle from './EditableTitle'
import HomeButton from './HomeButton'
import SplitPane from "./SplitPane"
import Toolbar, { loadPalette } from './Toolbar'
import ThemeMenu from './ThemeMenu'
import { useI18n } from '../i18n'
import { useCoarsePointer, useNarrowViewport } from '../hooks/useCoarsePointer'
import {
  ApiError,
  errorMessageKey,
  fileUrl,
  getAnnotations,
  getBlocks,
  translateWord,
  type Annotations,
  type EraseMode,
  type ReaderBlock,
  type ReaderPage,
  type LibraryPaper,
  type ReaderWord,
  type Stroke,
  type Tool,
} from '../api'
import {
  heldMarks,
  holdMarks,
  recallGloss,
  rememberGloss,
  saveMarks,
  useOffline,
  type SaveResult,
} from '../offline'

/**
 * Drawing applies to the original PDF only, never to the translation.
 *
 * The translation is reflowing HTML, and freehand ink is fixed coordinates.
 * Anything that rewraps the text moves every paragraph below it — resizing the
 * split shifted paragraphs by tens of thousands of pixels when measured — so
 * marks could not stay on the passage they were drawn over. Ink there also had
 * no way out: the left pane's strokes burn into a real PDF, but a flowing pane
 * has no page to burn them into.
 *
 * Marking the translation properly means anchoring to the text itself (select
 * words, highlight them), which survives any reflow. Until that exists, the
 * pane stays read-only rather than offering marks that quietly wander off.
 */
interface Props {
  jobId: string
  filename: string
  title: string
  onReset: () => void
  /** True when this upload matched a paper we had already translated. */
  reused?: boolean
  /** False when source and target match: the right pane is a copy, not a translation. */
  translated?: boolean
  /**
   * Set when the job finished but the result is incomplete — DeepL gave up
   * part-way and the remaining paragraphs show their source text. Without
   * surfacing this the reader looks finished, and a half-English result reads
   * as bad translation rather than an interrupted one.
   */
  warning?: string | null
  /** What gets stored on the device if this paper is kept for offline. */
  summary: LibraryPaper
}

const ZOOM_STEPS = [0.75, 1, 1.25, 1.5, 2, 3]
const FONT_STEPS = [14, 16, 18, 20, 24, 30]
const HISTORY_DEPTH = 50

/** How long the pointer rests on a word before it is looked up. */
const HOVER_PAUSE_MS = 200

interface Gloss {
  word: string
  /** Null while it is being looked up, and when that failed (see `error`). */
  text: string | null
  error?: string
  x: number
  y: number
  /** Paragraph the hovered word belongs to, so the right pane can follow. */
  blockId: string | null
}

export default function Reader({
  jobId,
  filename,
  title,
  onReset,
  reused = false,
  translated = true,
  warning = null,
  summary,
}: Props) {
  const { t } = useI18n()
  const { offline, supported, kept, busy, keep } = useOffline()
  const isKept = kept.has(jobId)
  /** Where the marks stand: on the computer, or held here until it returns. */
  const [sync, setSync] = useState<SaveResult>('saved')
  const coarsePointer = useCoarsePointer()
  const narrow = useNarrowViewport()
  // Held locally so a rename shows instantly without waiting on a refetch.
  const [name, setName] = useState(title)
  const [renaming, setRenaming] = useState(false)
  useEffect(() => setName(title), [title])
  const [pages, setPages] = useState<ReaderPage[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [zoomIdx, setZoomIdx] = useState(1)
  const [fontIdx, setFontIdx] = useState(1)

  const [tool, setTool] = useState<Tool>('select')
  const [color, setColor] = useState(() => loadPalette()[0])
  const [size, setSize] = useState(4)
  const [straight, setStraight] = useState(false)
  // Whole-stroke by default: it is the quicker action and matches what the
  // eraser did before it had modes at all.
  const [eraseMode, setEraseMode] = useState<EraseMode>('stroke')
  const [ann, setAnn] = useState<Annotations>({ source: [], translation: [] })

  // Undo/redo history: snapshots of the whole annotation set. Strokes are small
  // and the depth is capped, so copying is cheaper than tracking inverse ops.
  const [past, setPast] = useState<Annotations[]>([])
  const [future, setFuture] = useState<Annotations[]>([])

  // These stay flat rather than nesting setState inside a setAnn updater:
  // StrictMode double-invokes updaters, so a setPast() hidden inside one would
  // push every edit onto the history twice and undo would need two presses.
  /** Any user edit goes through here so it lands on the undo stack. */
  const apply = useCallback(
    (next: (a: Annotations) => Annotations) => {
      setPast((p) => [...p, ann].slice(-HISTORY_DEPTH))
      setFuture([])
      setAnn(next)
    },
    [ann],
  )

  const undo = useCallback(() => {
    if (past.length === 0) return
    setAnn(past[past.length - 1])
    setPast((p) => p.slice(0, -1))
    setFuture((f) => [...f, ann])
  }, [past, ann])

  const redo = useCallback(() => {
    if (future.length === 0) return
    setAnn(future[future.length - 1])
    setFuture((f) => f.slice(0, -1))
    setPast((p) => [...p, ann])
  }, [future, ann])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'z') return
      e.preventDefault()
      if (e.shiftKey) redo()
      else undo()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [undo, redo])

  const [gloss, setGloss] = useState<Gloss | null>(null)

  const leftRefs = useRef(new Map<string, HTMLElement>())
  const rightRefs = useRef(new Map<string, HTMLElement>())
  const rightContentRef = useRef<HTMLDivElement>(null)
  const rightScrollRef = useRef<HTMLDivElement>(null)

  // Persist strokes, debounced — drawing fires far too often to PUT per point.
  //
  // The debounce needs a matching flush. Its cleanup runs on unmount too, so
  // drawing a stroke and leaving the reader inside the 600ms window used to
  // clear the timer and lose the stroke outright (confirmed: one drawn, none
  // saved). These refs let the unmount path send whatever is still pending.
  const firstSave = useRef(true)
  const pending = useRef<Annotations | null>(null)
  /**
   * Set when marks are loaded rather than drawn, so loading does not save.
   *
   * It used to: every open sent the marks straight back. Harmless online, but
   * offline that save fails and gets held — and a held copy of marks nobody
   * touched would later overwrite whatever had been drawn on the computer in
   * the meantime.
   */
  const loadedMarks = useRef(false)

  useEffect(() => {
    getBlocks(jobId).then(setPages, (e: Error) => setError(e.message))
    getAnnotations(jobId).then(
      (stored) => {
        // Marks drawn here while away, not yet on the computer, are the
        // newest; show them, and send them now if the computer is reachable.
        const held = heldMarks(jobId)
        loadedMarks.current = true
        setAnn(held ?? stored)
        if (held) void saveMarks(jobId, held).then(setSync)
      },
      () => {
        const held = heldMarks(jobId)
        if (held) {
          loadedMarks.current = true
          setAnn(held)
          setSync('held')
        }
      },
    )
  }, [jobId])

  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false
      return
    }
    if (loadedMarks.current) {
      loadedMarks.current = false
      return
    }
    pending.current = ann
    // Named `timer`, not `t`: `t` is the translate function from useI18n and
    // shadowing it here would call the timeout id.
    const timer = setTimeout(() => {
      pending.current = null
      // Held on the device when the computer cannot take them; sent on return.
      void saveMarks(jobId, ann).then(setSync)
    }, 600)
    return () => clearTimeout(timer)
  }, [ann, jobId])

  // Held marks go up as soon as they can: when the device reports a connection
  // again, or when the chip is tapped (a computer that comes back while the
  // network never dropped — the app reopened, say — fires no event at all).
  const retrySync = useCallback(() => {
    void saveMarks(jobId, ann).then(setSync)
  }, [jobId, ann])
  useEffect(() => {
    if (sync !== 'held') return
    window.addEventListener('online', retrySync)
    return () => window.removeEventListener('online', retrySync)
  }, [sync, retrySync])

  // Flush on the way out: leaving the reader, and closing or reloading the tab.
  useEffect(() => {
    const flush = () => {
      const unsaved = pending.current
      if (!unsaved) return
      pending.current = null
      // Onto the device first, synchronously: whether this request arrives
      // cannot be known once the page is gone, so the copy here is what makes
      // the stroke safe. It is sent again, harmlessly, on the next start.
      holdMarks(jobId, unsaved)
      // keepalive lets the request outlive the page during an unload.
      void fetch(`/api/jobs/${jobId}/annotations`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(unsaved),
        keepalive: true,
      }).catch(() => {
        /* nothing useful to show once the page is going away */
      })
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      flush()
    }
  }, [jobId])

  const register = useCallback(
    (map: React.RefObject<Map<string, HTMLElement>>) =>
      (id: string, el: HTMLElement | null) => {
        if (el) map.current!.set(id, el)
        else map.current!.delete(id)
      },
    [],
  )

  const pick = useCallback((id: string, from: 'left' | 'right') => {
    setActiveId(id)
    const target = (from === 'left' ? rightRefs : leftRefs).current.get(id)
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }, [])

  // --- word gloss ------------------------------------------------------------
  /** The word on show while its answer is still outstanding. */
  const lookup = useRef<{ word: ReaderWord; start: () => void; cancel: () => void } | null>(null)
  useEffect(() => () => lookup.current?.cancel(), [])

  const onHoverWord = useCallback(
    (
      word: ReaderWord | null,
      block: ReaderBlock | null,
      x: number,
      y: number,
      clicked = false,
    ) => {
      // Clicking the word being waited for only skips the pause.
      if (word && lookup.current?.word === word) {
        if (clicked) lookup.current.start()
        return
      }
      lookup.current?.cancel()
      lookup.current = null
      // Nothing to gloss when the panes are the same language.
      if (!word || !block || !translated) {
        setGloss(null)
        return
      }
      const base = { word: word.t, x, y, blockId: block.id }
      const known = recallGloss(jobId, block.id, word.t)
      if (known) {
        setGloss({ ...base, text: known })
        return
      }
      setGloss({ ...base, text: null })

      // Only a word the pointer rests on is looked up. Asking for each one it
      // crosses bought dozens of translations nobody read, and the browser
      // sends six at a time, so the word that mattered waited behind them all.
      const abort = new AbortController()
      let started = false
      const start = () => {
        if (started) return
        started = true
        clearTimeout(timer)
        // The paragraph is sent as DeepL context so the gloss fits the
        // sentence; context characters are not billed, and repeats are cached
        // server-side.
        translateWord(jobId, word.t, block.source, abort.signal).then(
          (text) => {
            // Remembered so the same word still glosses with no connection.
            rememberGloss(jobId, block.id, word.t, text)
            if (abort.signal.aborted) return
            lookup.current = null
            setGloss({ ...base, text })
          },
          (e) => {
            if (abort.signal.aborted) return
            lookup.current = null
            // Say why: a bare dash looked like the feature was gone.
            const reason = errorMessageKey(e instanceof ApiError ? e.code : null)
            setGloss({
              ...base,
              text: null,
              error: t(offline ? 'offline.glossUnavailable' : (reason ?? 'reader.glossFailed')),
            })
          },
        )
      }
      const timer = setTimeout(start, clicked ? 0 : HOVER_PAUSE_MS)
      lookup.current = {
        word,
        start,
        cancel: () => {
          clearTimeout(timer)
          abort.abort()
        },
      }
    },
    [jobId, translated, offline, t],
  )

  // --- strokes ---------------------------------------------------------------
  const commit = (where: keyof Annotations) => (s: Stroke) =>
    apply((a) => ({ ...a, [where]: [...a[where], s] }))
  // Replacements are how partial erasing works: the touched strokes are
  // removed and the surviving fragments put back in the same edit, so undo
  // treats the whole rub as one step.
  const erase =
    (where: keyof Annotations) =>
    (ids: string[], replacements: Stroke[] = []) =>
      apply((a) => ({
        ...a,
        [where]: [...a[where].filter((s) => !ids.includes(s.id)), ...replacements],
      }))

  const hasStrokes = ann.source.length > 0 || ann.translation.length > 0

  const stem = filename.replace(/\.pdf$/i, '')
  const blockCount = useMemo(
    () => pages?.reduce((n, p) => n + p.blocks.length, 0) ?? 0,
    [pages],
  )

  return (
    <div className="flex h-screen flex-col bg-slate-100">
      <header className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-200 bg-white px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <HomeButton onClick={onReset} />
          {/* Same two lines as the library card: the name you chose on top,
              the real filename beneath so you never lose track of the file. */}
          <div className="min-w-0 max-w-[18rem]">
            {offline ? (
              // A rename is saved on the computer, so offline the name is fixed.
              <p className="truncate px-1 text-sm font-semibold text-slate-900">{name}</p>
            ) : (
              <EditableTitle
                jobId={jobId}
                title={name}
                onRenamed={setName}
                editing={renaming}
                onEditing={setRenaming}
                className="text-sm font-semibold text-slate-900"
              />
            )}
            <p className="truncate px-1 text-xs text-slate-400" title={filename}>
              {filename}
            </p>
          </div>
          <OfflineStatus
            offline={offline}
            held={sync === 'held'}
            canKeep={supported}
            kept={isKept}
            downloading={busy.has(jobId)}
            onKeep={() => void keep(summary).catch(() => setError(t('offline.keepFailed')))}
            onRetry={retrySync}
          />
          {reused && (
            <span
              className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
              title={t('reader.reusedTitle')}
            >
              {t('reader.reused')}
            </span>
          )}
        </div>

        <Toolbar
          tool={tool}
          setTool={setTool}
          color={color}
          setColor={setColor}
          size={size}
          setSize={setSize}
          hasStrokes={hasStrokes}
          // Goes through apply() so a mis-click is undoable.
          onClear={() => apply(() => ({ source: [], translation: [] }))}
          onUndo={undo}
          onRedo={redo}
          canUndo={past.length > 0}
          canRedo={future.length > 0}
          straight={straight}
          eraseMode={eraseMode}
          setEraseMode={setEraseMode}
          setStraight={setStraight}
        />

        <div className="ml-auto flex items-center gap-4">
          <Stepper
            label={t('reader.zoomOriginal')}
            value={`${Math.round(ZOOM_STEPS[zoomIdx] * 100)}%`}
            onDown={() => setZoomIdx((i) => Math.max(0, i - 1))}
            onUp={() => setZoomIdx((i) => Math.min(ZOOM_STEPS.length - 1, i + 1))}
            atMin={zoomIdx <= 0}
            atMax={zoomIdx >= ZOOM_STEPS.length - 1}
          />
          <Stepper
            label={t('reader.fontTranslation')}
            value={`${FONT_STEPS[fontIdx]}px`}
            onDown={() => setFontIdx(Math.max(0, fontIdx - 1))}
            onUp={() => setFontIdx(Math.min(FONT_STEPS.length - 1, fontIdx + 1))}
            atMin={fontIdx <= 0}
            atMax={fontIdx >= FONT_STEPS.length - 1}
          />
          <ThemeMenu compact />
        </div>

        <div className="flex items-center gap-2">
          {/* Built on the computer from the current marks, so not offline. */}
          {!offline && (
            <a
              href={fileUrl(jobId, 'annotated')}
              download={`${stem}-annotated.pdf`}
              className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-700"
              title={t('reader.downloadAnnotatedTitle')}
            >
              {t('reader.downloadAnnotated')}
            </a>
          )}
          {/* Same language in and out means mono/dual are just the original —
              offering them as "translations" would be a lie. */}
          {translated && (
            <>
              <a
                href={fileUrl(jobId, 'mono')}
                download={`${stem}-mono.pdf`}
                className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-700"
              >
                {t('reader.downloadMono')}
              </a>
              {/* Each download gets its own colour so the three are told apart
                  at a glance; leaving this one outlined made it read as a
                  lesser, secondary action rather than a third output. */}
              <a
                href={fileUrl(jobId, 'dual')}
                download={`${stem}-dual.pdf`}
                className="rounded-lg bg-violet-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-violet-700"
              >
                {t('reader.downloadDual')}
              </a>
            </>
          )}
        </div>
      </header>

      {error && (
        <p role="alert" className="shrink-0 bg-red-50 px-4 py-2 text-sm text-red-700">
          {error}
        </p>
      )}

      {/* The backend reports this when only part of the paper was translated.
          It used to be sent and never shown, so an interrupted run looked
          finished and the untranslated half read as a quality problem. */}
      {warning && (
        <div
          role="status"
          className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 bg-amber-50 px-4 py-2 text-sm text-amber-900"
        >
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-semibold">
            {t('warning.partial')}
          </span>
          <span className="flex-1">{warning}</span>
        </div>
      )}

      <SplitPane
        stacked={narrow}
        leftLabel={t('reader.paneOriginal')}
        rightLabel={translated ? t('reader.paneTranslation') : t('reader.paneUntranslated')}
        left={
          <>
          <PaneTitle>
            {t('reader.paneOriginal')}
            <span className="ml-2 font-normal text-slate-400">
              {tool !== 'select'
                ? t('reader.hintDraw')
                : translated
                  ? t('reader.hintSelect')
                  : t('reader.hintSelectPlain')}
            </span>
          </PaneTitle>
          {pages ? (
            <SourcePane
              url={fileUrl(jobId, 'source')}
              pages={pages}
              activeId={activeId}
              onPick={(id) => pick(id, 'left')}
              zoom={ZOOM_STEPS[zoomIdx]}
              registerRef={register(leftRefs)}
              onHoverWord={onHoverWord}
              strokes={ann.source}
              onCommitStroke={commit('source')}
              onEraseStrokes={erase('source')}
              tool={tool}
              color={color}
              size={size}
              straight={straight}
              eraseMode={eraseMode}
            />
          ) : (
            <Loading label={t('reader.loadingOriginal')} />
          )}
          </>
        }
        right={
          <>
          <PaneTitle>
            {translated ? t('reader.paneTranslation') : t('reader.paneUntranslated')}
            {blockCount > 0 && (
              <span className="ml-2 font-normal text-slate-400">{t('reader.paragraphCount', { n: blockCount })}</span>
            )}
            {/* Say why the pen does nothing here, rather than letting it look
                broken. */}
            {tool !== 'select' && (
              <span className="ml-2 font-normal text-amber-600">
                {t('reader.drawOnOriginalOnly')}
              </span>
            )}
          </PaneTitle>
          {pages ? (
            <div ref={rightScrollRef} className="min-h-0 flex-1 overflow-auto">
              <div ref={rightContentRef} className="relative px-5 py-4">
                {pages.map((page) => (
                  <div key={page.index}>
                    <p className="my-3 text-center text-xs text-slate-400">
                      {t('reader.pageMarker', { n: page.index + 1 })}
                    </p>
                    {page.blocks.map((b) => {
                      const glossed = gloss?.blockId === b.id ? gloss : null
                      return (
                        <p
                          key={b.id}
                          ref={(el) => register(rightRefs)(b.id, el)}
                          onClick={() => tool === 'select' && pick(b.id, 'right')}
                          style={{ fontSize: FONT_STEPS[fontIdx] }}
                          className={`mb-2 rounded px-2 py-1 leading-relaxed transition-colors ${
                            tool === 'select' ? 'cursor-pointer' : ''
                          } ${
                            b.id === activeId
                              ? 'bg-amber-200/40 text-slate-900'
                              : glossed
                                ? 'bg-sky-50 text-slate-900 ring-1 ring-sky-200'
                                : 'text-slate-700 hover:bg-slate-100/70'
                          }`}
                        >
                          <MarkedText text={b.target} mark={glossed?.text ?? null} />
                        </p>
                      )
                    })}
                  </div>
                ))}

                {/* No ink layer here by design — see the note on Props. */}
              </div>
            </div>
          ) : (
            <Loading label={t('reader.loadingTranslation')} />
          )}
          </>
        }
      />

      {gloss && tool === 'select' && (
        <div
          className="pointer-events-none fixed z-50 max-w-xs rounded-lg bg-[#0f172a] px-3 py-2 text-sm text-white shadow-lg ring-1 ring-white/10"
          // On a touch screen the tap point is under the user's finger, so the
          // tooltip sits above it; a mouse pointer is small enough to sit
          // beside. Clamped so it cannot run off the right edge either.
          style={
            coarsePointer
              ? {
                  left: Math.min(gloss.x, window.innerWidth - 240),
                  top: Math.max(8, gloss.y - 58),
                }
              : { left: Math.min(gloss.x + 12, window.innerWidth - 240), top: gloss.y + 16 }
          }
        >
          <span className="text-slate-400">{gloss.word}</span>
          <span className="mx-1.5 text-slate-600">→</span>
          {gloss.error ? (
            <span className="text-amber-300">{gloss.error}</span>
          ) : (
            (gloss.text ?? <span className="text-slate-400">…</span>)
          )}
        </div>
      )}
    </div>
  )
}

/**
 * Renders a paragraph, marking occurrences of the hovered word's gloss.
 *
 * There is no word-level alignment to rely on — DeepL returns a paragraph, not
 * a word map — so this looks for the gloss verbatim in the translated text. It
 * hits for terminology (基質, 膠原蛋白) and misses when the sentence was
 * rephrased around the word. A miss simply renders the text unmarked rather
 * than guessing at a position.
 */
function MarkedText({ text, mark }: { text: string; mark: string | null }) {
  if (!mark || mark.length < 1 || mark === '—' || !text.includes(mark)) return <>{text}</>

  const parts: React.ReactNode[] = []
  let i = 0
  let n = 0
  for (;;) {
    const at = text.indexOf(mark, i)
    if (at === -1) {
      parts.push(text.slice(i))
      break
    }
    if (at > i) parts.push(text.slice(i, at))
    parts.push(
      <mark key={n++} className="rounded bg-sky-300/70 px-0.5 text-slate-900">
        {mark}
      </mark>,
    )
    i = at + mark.length
  }
  return <>{parts}</>
}

function PaneTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="shrink-0 border-b border-slate-200 px-3 py-1 text-xs font-medium text-slate-500">
      {children}
    </h2>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <div className="flex flex-1 items-center justify-center gap-2 text-sm text-slate-500">
      <span className="h-3 w-3 animate-spin rounded-full border-2 border-slate-300 border-t-sky-500" />
      {label}
    </div>
  )
}

/**
 * One compact slot in the header for everything offline-related, so the state
 * is visible at a glance without adding a row.
 */
function OfflineStatus({
  offline,
  held,
  canKeep,
  kept,
  downloading,
  onKeep,
  onRetry,
}: {
  offline: boolean
  held: boolean
  canKeep: boolean
  kept: boolean
  downloading: boolean
  onKeep: () => void
  onRetry: () => void
}) {
  const { t } = useI18n()
  const chip = 'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold'
  return (
    <div className="flex shrink-0 items-center gap-1.5">
      {offline && <span className={`${chip} bg-amber-100 text-amber-800`}>{t('offline.chip')}</span>}
      {held && (
        // Tappable: retries the sync on the spot.
        <button
          onClick={onRetry}
          className={`${chip} bg-sky-100 text-sky-800 hover:bg-sky-200 coarse:min-h-[36px] coarse:px-3`}
          title={t('offline.heldTitle')}
        >
          {t('offline.held')} ↻
        </button>
      )}
      {canKeep && !offline &&
        (kept ? (
          <span className={`${chip} bg-emerald-100 text-emerald-700`} title={t('offline.keptTitle')}>
            ✓ {t('offline.kept')}
          </span>
        ) : (
          <button
            onClick={onKeep}
            disabled={downloading}
            title={t('offline.keepTitle')}
            className="shrink-0 rounded-lg border border-slate-300 px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 coarse:min-h-[44px] coarse:px-3"
          >
            {downloading ? t('offline.downloading') : `↓ ${t('offline.keep')}`}
          </button>
        ))}
    </div>
  )
}

function Stepper({
  label,
  value,
  onDown,
  onUp,
  atMin,
  atMax,
  note,
}: {
  label: string
  value: string
  onDown: () => void
  onUp: () => void
  atMin: boolean
  atMax: boolean
  note?: string
}) {
  const { t } = useI18n()
  const btn =
    'rounded border border-slate-300 px-2 py-0.5 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-40'
  return (
    <div className="flex items-center gap-1" title={note}>
      <span className="mr-1 text-sm font-semibold text-slate-700">
        {label}
        {note && ' 🔒'}
      </span>
      <button onClick={onDown} disabled={atMin} aria-label={t('reader.zoomOut', { label })} className={btn}>
        −
      </button>
      <span className="w-12 text-center text-xs tabular-nums text-slate-600">{value}</span>
      <button onClick={onUp} disabled={atMax} aria-label={t('reader.zoomIn', { label })} className={btn}>
        +
      </button>
    </div>
  )
}
