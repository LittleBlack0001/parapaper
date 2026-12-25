import { useEffect, useState } from 'react'
import ColorAdder from './ColorAdder'
import { useI18n, type MessageKey } from '../i18n'
import type { EraseMode, Tool } from '../api'

export const DEFAULT_COLORS = ['#facc15', '#4ade80', '#60a5fa', '#f87171', '#111827']
const PALETTE_KEY = 'paper-translator.palette'

/** Upper bound so a runaway writer can never produce an unusable palette. */
const MAX_COLORS = 16

/** The palette is a user preference, so it lives in the browser, not the job. */
export function loadPalette(): string[] {
  try {
    const raw = localStorage.getItem(PALETTE_KEY)
    const parsed = raw ? JSON.parse(raw) : null
    if (Array.isArray(parsed) && parsed.length) {
      const colors = parsed.filter((c) => typeof c === 'string')
      // Trim palettes saved before the drag fix, which could run to dozens of
      // near-identical swatches.
      if (colors.length) return colors.slice(0, MAX_COLORS)
    }
  } catch {
    // Corrupt or unavailable storage just means "use the defaults".
  }
  return DEFAULT_COLORS
}

function savePalette(colors: string[]) {
  try {
    localStorage.setItem(PALETTE_KEY, JSON.stringify(colors))
  } catch {
    // Private mode / quota: the palette simply won't persist.
  }
}

interface Props {
  tool: Tool
  setTool: (t: Tool) => void
  color: string
  setColor: (c: string) => void
  size: number
  setSize: (n: number) => void
  onClear: () => void
  hasStrokes: boolean
  onUndo: () => void
  onRedo: () => void
  canUndo: boolean
  canRedo: boolean
  straight: boolean
  setStraight: (v: boolean) => void
  eraseMode: EraseMode
  setEraseMode: (m: EraseMode) => void
}

const TOOLS: { id: Tool; label: MessageKey; hint: MessageKey }[] = [
  { id: 'select', label: 'tool.select', hint: 'tool.selectHint' },
  { id: 'pen', label: 'tool.pen', hint: 'tool.penHint' },
  { id: 'highlighter', label: 'tool.highlighter', hint: 'tool.highlighterHint' },
  { id: 'eraser', label: 'tool.eraser', hint: 'tool.eraserHint' },
]

export default function Toolbar({
  tool,
  setTool,
  color,
  setColor,
  size,
  setSize,
  onClear,
  hasStrokes,
  onUndo,
  onRedo,
  canUndo,
  canRedo,
  straight,
  setStraight,
  eraseMode,
  setEraseMode,
}: Props) {
  const { t } = useI18n()
  const [palette, setPalette] = useState<string[]>(loadPalette)
  const [editing, setEditing] = useState(false)

  useEffect(() => savePalette(palette), [palette])

  // Adding is now an explicit press of 新增 rather than a timer guessing when
  // the pick "settled" — dragging the picker can no longer add anything.
  const addColor = (c: string) => {
    setPalette((p) => (p.includes(c) ? p : [...p, c].slice(-MAX_COLORS)))
    setColor(c)
  }

  const removeColor = (c: string) => {
    setPalette((p) => {
      const next = p.filter((x) => x !== c)
      // Never leave the palette empty — there'd be nothing to draw with.
      if (next.length === 0) return p
      if (c === color) setColor(next[0])
      return next
    })
  }

  const drawing = tool === 'pen' || tool === 'highlighter'
  const erasing = tool === 'eraser'

  return (
    // nowrap + scroll rather than wrap: switching to a drawing tool adds a
    // whole row of controls, and letting the bar reflow shoved the page down
    // and stacked the labels vertically. The toolbar now keeps its height and
    // scrolls sideways instead, so the document never moves under you.
    // min-w-0 + flex-1 is what makes overflow-x-auto actually work here: a flex
    // item defaults to min-width:auto, so without it the bar reports its full
    // content width, the wrapping header pushes it onto a line of its own, and
    // the document jumps down by a row every time you pick up the pen.
    // basis-full below a desktop width: sharing the row works when there is
    // room, but on a tablet — portrait especially — the bar was squeezed until
    // only 選取 was left and the other tools were scrolled out of sight with no
    // scrollbar to hint at it. Its own full row keeps every tool reachable, and
    // because the row exists in every mode the header still never changes height.
    <div className="no-scrollbar flex min-w-0 flex-1 basis-full flex-nowrap items-center gap-3 overflow-x-auto 2xl:basis-auto">
      <div className="flex shrink-0 gap-1 rounded-lg bg-slate-100 p-0.5">
        {TOOLS.map((item) => (
          <button
            key={item.id}
            onClick={() => setTool(item.id)}
            title={t(item.hint)}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold transition-colors coarse:min-h-[44px] coarse:px-4 ${
              tool === item.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t(item.label)}
          </button>
        ))}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <IconButton onClick={onUndo} disabled={!canUndo} label={t('tool.undo')}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M9 15 3 9m0 0 6-6M3 9h12a6 6 0 0 1 0 12h-3"
          />
        </IconButton>
        <IconButton onClick={onRedo} disabled={!canRedo} label={t('tool.redo')}>
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="m15 15 6-6m0 0-6-6m6 6H9a6 6 0 0 0 0 12h3"
          />
        </IconButton>
      </div>

      {drawing && (
        <>
          {/* Applies to both 筆 and 螢光筆 — a straight highlight is what you
              want for underlining a line of text. */}
          <div className="flex shrink-0 gap-1 rounded-lg bg-slate-100 p-0.5">
            <button
              onClick={() => setStraight(false)}
              title={t('mode.freeHint')}
              className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold transition-colors coarse:min-h-[44px] coarse:px-4 ${
                !straight ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t('mode.free')}
            </button>
            <button
              onClick={() => setStraight(true)}
              title={t('mode.straightHint')}
              className={`flex items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold transition-colors coarse:min-h-[44px] coarse:px-4 ${
                straight ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <svg className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" d="M4 20 20 4" />
              </svg>
              {t('mode.straight')}
            </button>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {palette.map((c) => (
              <span key={c} className="group relative">
                <button
                  onClick={() => setColor(c)}
                  aria-label={t('palette.colorAria', { hex: c })}
                  title={c}
                  className={`block h-5 w-5 rounded-full border-2 transition-transform coarse:h-9 coarse:w-9 ${
                    color === c ? 'scale-110 border-slate-700' : 'border-slate-200'
                  }`}
                  style={{ background: c }}
                />
                {editing && palette.length > 1 && (
                  <button
                    onClick={() => removeColor(c)}
                    aria-label={t('palette.deleteAria', { hex: c })}
                    className="absolute -right-1 -top-1 flex h-3 w-3 items-center justify-center rounded-full bg-[#334155] text-[8px] leading-none text-white hover:bg-red-600"
                  >
                    ×
                  </button>
                )}
              </span>
            ))}

            <ColorAdder
              existing={palette}
              onPreview={setColor}
              onAdd={addColor}
              disabled={palette.length >= MAX_COLORS}
            />
            <button
              onClick={() => setEditing((v) => !v)}
              title={editing ? t('palette.done') : t('palette.manage')}
              className={`ml-0.5 text-[10px] underline ${
                editing ? 'text-sky-600' : 'text-slate-400 hover:text-slate-600'
              }`}
            >
              {editing ? t('palette.done') : t('palette.edit')}
            </button>
            {editing && (
              <button
                onClick={() => {
                  setPalette(DEFAULT_COLORS)
                  setColor(DEFAULT_COLORS[0])
                }}
                title={t('palette.resetHint')}
                className="text-[10px] text-slate-400 underline hover:text-red-600"
              >
                {t('palette.reset')}
              </button>
            )}
          </div>

          <label className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs text-slate-500">
            {t('palette.thickness')}
            <input
              type="range"
              min={1}
              max={24}
              value={size}
              onChange={(e) => setSize(Number(e.target.value))}
              className="w-20"
            />
          </label>
        </>
      )}

      {erasing && (
        <div className="flex shrink-0 gap-1 rounded-lg bg-slate-100 p-0.5">
          <button
            onClick={() => setEraseMode('stroke')}
            title={t('eraser.wholeHint')}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold transition-colors coarse:min-h-[44px] coarse:px-4 ${
              eraseMode === 'stroke'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('eraser.whole')}
          </button>
          <button
            onClick={() => setEraseMode('partial')}
            title={t('eraser.partialHint')}
            className={`whitespace-nowrap rounded-md px-2.5 py-1 text-sm font-semibold transition-colors coarse:min-h-[44px] coarse:px-4 ${
              eraseMode === 'partial'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t('eraser.partial')}
          </button>
        </div>
      )}

      {hasStrokes && (
        <button
          onClick={onClear}
          className="shrink-0 whitespace-nowrap text-xs text-slate-500 underline hover:text-red-600"
        >
          {t('palette.clearAll')}
        </button>
      )}
    </div>
  )
}

function IconButton({
  onClick,
  disabled,
  label,
  children,
}: {
  onClick: () => void
  disabled: boolean
  label: string
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className="rounded p-1 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 disabled:opacity-30 disabled:hover:bg-transparent coarse:min-h-[44px] coarse:min-w-[44px] coarse:p-3"
    >
      <svg className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={1.8} viewBox="0 0 24 24" aria-hidden="true">
        {children}
      </svg>
    </button>
  )
}
