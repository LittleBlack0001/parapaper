import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'

interface Props {
  /** Colours already in the palette, to flag duplicates. */
  existing: string[]
  /** Live preview: fires as the draft changes, so you can see the pen colour. */
  onPreview: (hex: string) => void
  /** Commit: only fires when the user presses 新增. */
  onAdd: (hex: string) => void
  disabled?: boolean
}

/**
 * Accepts `#ff5733`, `ff5733`, `#f53`, `f53` — returns `#ff5733`, or null.
 * Typed codes are the point of this control, so be forgiving about the format.
 */
export function normalizeHex(input: string): string | null {
  const v = input.trim().replace(/^#/, '').toLowerCase()
  if (!/^[0-9a-f]{3}$/.test(v) && !/^[0-9a-f]{6}$/.test(v)) return null
  const full = v.length === 3 ? v.split('').map((c) => c + c).join('') : v
  return `#${full}`
}

export default function ColorAdder({ existing, onPreview, onAdd, disabled }: Props) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('#ff5733')
  const wrapRef = useRef<HTMLDivElement>(null)
  const textRef = useRef<HTMLInputElement>(null)

  const hex = normalizeHex(text)
  const duplicate = hex !== null && existing.includes(hex)
  const canAdd = hex !== null && !duplicate

  // Close on outside click or Escape, like any other popover.
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  useEffect(() => {
    if (open) textRef.current?.select()
  }, [open])

  const update = (value: string) => {
    setText(value)
    const h = normalizeHex(value)
    // Preview only — nothing joins the palette until 新增 is pressed.
    if (h) onPreview(h)
  }

  const commit = () => {
    if (!canAdd) return
    onAdd(hex)
    setOpen(false)
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        disabled={disabled}
        title={t('coloradder.add')}
        aria-label={t('coloradder.add')}
        aria-expanded={open}
        className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-slate-400 text-xs leading-none text-slate-500 hover:border-slate-600 hover:text-slate-800 coarse:h-9 coarse:w-9 coarse:text-base"
      >
        +
      </button>

      {open && (
        <div className="absolute left-0 top-7 z-50 w-56 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
          <p className="mb-2 text-xs font-medium text-slate-700">{t('coloradder.title')}</p>

          <div className="flex items-center gap-2">
            {/* The OS picker streams events while you drag; here that only ever
                drives the preview, so a drag can no longer flood the palette. */}
            <input
              type="color"
              value={hex ?? '#ff5733'}
              onChange={(e) => update(e.target.value)}
              aria-label={t('coloradder.pickAria')}
              className="h-8 w-10 cursor-pointer rounded border border-slate-300 bg-white p-0.5"
            />
            <input
              ref={textRef}
              type="text"
              value={text}
              onChange={(e) => update(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commit()
                }
              }}
              spellCheck={false}
              placeholder="#ff5733"
              aria-label={t('coloradder.hexAria')}
              aria-invalid={hex === null}
              className={`w-full rounded border px-2 py-1 font-mono text-xs uppercase outline-none ${
                hex === null
                  ? 'border-red-300 bg-red-50 text-red-700 focus:border-red-500'
                  : 'border-slate-300 text-slate-700 focus:border-sky-500'
              }`}
            />
          </div>

          <p className="mt-1.5 h-4 text-[10px]">
            {hex === null ? (
              <span className="text-red-600">{t('coloradder.invalid')}</span>
            ) : duplicate ? (
              <span className="text-amber-600">{t('coloradder.duplicate')}</span>
            ) : (
              <span className="text-slate-400">{t('coloradder.hint')}</span>
            )}
          </p>

          <div className="mt-2 flex justify-end gap-2">
            <button
              onClick={() => setOpen(false)}
              className="rounded border border-slate-300 px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
            >
              {t('coloradder.cancel')}
            </button>
            <button
              onClick={commit}
              disabled={!canAdd}
              className="rounded bg-sky-600 px-3 py-1 text-xs font-medium text-white hover:bg-sky-700 disabled:opacity-40"
            >
              {t('coloradder.confirm')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
