import { useCallback, useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

const STORAGE_KEY = 'paper-translator.splitRatio'
const MIN = 0.2
const MAX = 0.8

function loadRatio(): number {
  try {
    const raw = Number(localStorage.getItem(STORAGE_KEY))
    if (Number.isFinite(raw) && raw >= MIN && raw <= MAX) return raw
  } catch {
    // Storage unavailable — start centred.
  }
  return 0.5
}

/**
 * Two panes with a divider you can drag.
 *
 * The ratio is a reading preference, so it lives in localStorage rather than
 * with the document: whichever paper you open next keeps the split you chose.
 * Double-click the divider to recentre.
 */
export default function SplitPane({
  left,
  right,
  /**
   * Stack the panes instead of splitting them.
   *
   * Two panes at 50% of a portrait tablet give each about 380px, which is
   * narrower than a PDF page or a readable paragraph. Below the breakpoint the
   * panes become tabs, so whichever one you are reading gets the full width.
   */
  stacked = false,
  leftLabel,
  rightLabel,
}: {
  left: React.ReactNode
  right: React.ReactNode
  stacked?: boolean
  leftLabel?: string
  rightLabel?: string
}) {
  const { t } = useI18n()
  const [ratio, setRatio] = useState(loadRatio)
  const [dragging, setDragging] = useState(false)
  const [tab, setTab] = useState<'left' | 'right'>('left')
  const wrapRef = useRef<HTMLDivElement>(null)

  const apply = useCallback((next: number) => {
    const clamped = Math.min(MAX, Math.max(MIN, next))
    setRatio(clamped)
    try {
      localStorage.setItem(STORAGE_KEY, String(clamped))
    } catch {
      // Preference simply won't persist.
    }
  }, [])

  // Stop the panes' text being selected while the pointer sweeps across them.
  useEffect(() => {
    if (!dragging) return
    const prev = document.body.style.userSelect
    document.body.style.userSelect = 'none'
    return () => {
      document.body.style.userSelect = prev
    }
  }, [dragging])

  /**
   * The move/up listeners are attached synchronously here rather than from an
   * effect keyed on `dragging`: an effect only runs after React has rendered,
   * so a quick flick could begin before the listeners existed and be lost.
   *
   * Window listeners rather than pointer capture, because capture throws when
   * the pointer id is not a live one and would take the whole gesture down
   * with it; this way the drag keeps working wherever the cursor goes.
   */
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragging(true)

    const move = (ev: PointerEvent) => {
      const box = wrapRef.current?.getBoundingClientRect()
      if (!box || box.width === 0) return
      apply((ev.clientX - box.left) / box.width)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setDragging(false)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  const pct = ratio * 100

  if (stacked) {
    return (
      <div className="flex min-h-0 flex-1 flex-col bg-slate-200">
        {/* Full-width tabs: 44px tall so they are comfortable to hit. */}
        <div className="flex shrink-0 gap-px bg-slate-200">
          {(['left', 'right'] as const).map((side) => (
            <button
              key={side}
              onClick={() => setTab(side)}
              aria-pressed={tab === side}
              className={`min-h-[44px] flex-1 text-sm font-semibold transition-colors ${
                tab === side
                  ? 'bg-white text-slate-900'
                  : 'bg-slate-100 text-slate-500 hover:text-slate-800'
              }`}
            >
              {side === 'left' ? leftLabel : rightLabel}
            </button>
          ))}
        </div>
        {/* Both panes stay mounted: unmounting would drop the PDF render and
            the scroll position every time you switch. */}
        <section
          className={`min-h-0 flex-1 flex-col bg-white ${tab === 'left' ? 'flex' : 'hidden'}`}
        >
          {left}
        </section>
        <section
          className={`min-h-0 flex-1 flex-col bg-white ${tab === 'right' ? 'flex' : 'hidden'}`}
        >
          {right}
        </section>
      </div>
    )
  }

  return (
    <div ref={wrapRef} className="flex min-h-0 flex-1 bg-slate-200">
      {/* shrink-0 and min-w-0: without them flex lets the right pane's
          minimum content width squeeze this one far below the chosen ratio. */}
      <section
        className="flex min-h-0 min-w-0 shrink-0 flex-col bg-white"
        style={{ width: `${pct}%` }}
      >
        {left}
      </section>

      <div
        onPointerDown={onPointerDown}
        onDoubleClick={() => apply(0.5)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') apply(ratio - 0.02)
          if (e.key === 'ArrowRight') apply(ratio + 0.02)
        }}
        role="separator"
        aria-orientation="vertical"
        aria-valuenow={Math.round(pct)}
        aria-label={t('split.handle')}
        title={t('split.handle')}
        tabIndex={0}
        className={`group relative w-1 shrink-0 cursor-col-resize transition-colors focus:outline-none ${
          dragging ? 'bg-sky-500' : 'bg-slate-200 hover:bg-sky-400'
        }`}
      >
        {/* A wider invisible target: a 4px line is hard to grab. */}
        <span className="absolute inset-y-0 -left-1.5 -right-1.5 block" />
        <span
          className={`pointer-events-none absolute left-1/2 top-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-colors ${
            dragging ? 'bg-white' : 'bg-slate-400 group-hover:bg-white'
          }`}
        />
      </div>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">{right}</section>
    </div>
  )
}
