import { useEffect, useMemo, useRef, useState } from 'react'
import EditableTitle from './EditableTitle'
import { useI18n } from '../i18n'
import { deleteJob, thumbUrl, type LibraryPaper } from '../api'
import { useOffline } from '../offline'

interface Props {
  papers: LibraryPaper[]
  onOpen: (paper: LibraryPaper) => void
  /** Refetch after a rename or delete. */
  onChanged: () => void
}

type SortKey = 'recent' | 'oldest' | 'az' | 'za'

/**
 * Relative time via the platform, not the message catalogue.
 *
 * Machine-translating "{n} minutes ago" produced genuinely broken output —
 * German came back as "{n} vor {n} Minuten" (the number twice). Intl knows
 * every locale's plural rules and cannot drift.
 */
function useAgo(locale: string) {
  return (iso: string): string => {
    const then = new Date(iso).getTime()
    if (Number.isNaN(then)) return ''
    const minutes = Math.round((then - Date.now()) / 60000)
    const tag = locale === 'zh-hant' ? 'zh-Hant' : locale === 'zh-hans' ? 'zh-Hans' : locale
    let rtf: Intl.RelativeTimeFormat
    try {
      rtf = new Intl.RelativeTimeFormat(tag, { numeric: 'auto' })
    } catch {
      rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
    }
    if (Math.abs(minutes) < 1) return rtf.format(0, 'minute')
    if (Math.abs(minutes) < 60) return rtf.format(minutes, 'minute')
    if (Math.abs(minutes) < 60 * 24) return rtf.format(Math.round(minutes / 60), 'hour')
    return rtf.format(Math.round(minutes / 1440), 'day')
  }
}

export default function Library({ papers, onOpen, onChanged }: Props) {
  const { t, locale } = useI18n()
  const ago = useAgo(locale)
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('recent')
  const [renaming, setRenaming] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<LibraryPaper | null>(null)

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase()
    // Match on both names: people search for what they typed *and* for the
    // original filename they downloaded.
    const hit = (p: LibraryPaper) =>
      !q || p.title.toLowerCase().includes(q) || p.filename.toLowerCase().includes(q)
    const list = papers.filter(hit)
    const byName = (a: LibraryPaper, b: LibraryPaper) =>
      // localeCompare so 'Ä' and '中' sort sensibly rather than by code point.
      a.title.localeCompare(b.title, locale, { numeric: true, sensitivity: 'base' })
    const byDate = (a: LibraryPaper, b: LibraryPaper) =>
      new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
    const sorters: Record<SortKey, (a: LibraryPaper, b: LibraryPaper) => number> = {
      recent: byDate,
      oldest: (a, b) => -byDate(a, b),
      az: byName,
      za: (a, b) => -byName(a, b),
    }
    return [...list].sort(sorters[sort])
  }, [papers, query, sort, locale])

  if (papers.length === 0) return null

  return (
    <section className="mt-6 border-t border-slate-200 pt-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-xs font-medium text-slate-500">
          {t('library.title')}
          <span className="ml-2 font-normal text-slate-400">{t('library.hint')}</span>
        </h2>

        <div className="relative">
          <svg
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path strokeLinecap="round" d="m21 21-4.3-4.3M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('library.search')}
            aria-label={t('library.search')}
            className="w-44 rounded-lg border border-slate-300 py-1 pl-7 pr-2 text-xs outline-none focus:border-sky-500"
          />
        </div>

        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortKey)}
          aria-label={t('library.sort')}
          className="rounded-lg border border-slate-300 px-2 py-1 text-xs text-slate-700 outline-none focus:border-sky-500"
        >
          <option value="recent">{t('library.sortRecent')}</option>
          <option value="oldest">{t('library.sortOldest')}</option>
          <option value="az">{t('library.sortAz')}</option>
          <option value="za">{t('library.sortZa')}</option>
        </select>
      </div>

      {shown.length === 0 ? (
        <p className="py-6 text-center text-xs text-slate-400">
          {t('library.noMatches', { query })}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((p) => (
            <Card
              key={p.jobId}
              paper={p}
              ago={ago(p.createdAt)}
              renaming={renaming === p.jobId}
              onStartRename={() => setRenaming(p.jobId)}
              onEndRename={() => setRenaming(null)}
              onOpen={() => onOpen(p)}
              onChanged={onChanged}
              onAskDelete={() => setConfirming(p)}
            />
          ))}
        </ul>
      )}

      {confirming && (
        <ConfirmDelete
          paper={confirming}
          onCancel={() => setConfirming(null)}
          onDone={() => {
            setConfirming(null)
            onChanged()
          }}
        />
      )}
    </section>
  )
}

function Card({
  paper,
  ago,
  renaming,
  onStartRename,
  onEndRename,
  onOpen,
  onChanged,
  onAskDelete,
}: {
  paper: LibraryPaper
  ago: string
  renaming: boolean
  onStartRename: () => void
  onEndRename: () => void
  onOpen: () => void
  onChanged: () => void
  onAskDelete: () => void
}) {
  const { t } = useI18n()
  const { offline, supported, kept, busy, keep, forget } = useOffline()
  const [menuOpen, setMenuOpen] = useState(false)
  const [broken, setBroken] = useState(false)
  const [keepError, setKeepError] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const isKept = kept.has(paper.jobId)
  const downloading = busy.has(paper.jobId)
  // Offline, only what is on the device can open.
  const unavailable = offline && !isKept
  const canKeep = supported && !offline && !isKept && !downloading
  const hasMenu = !offline || isKept

  const startKeep = async () => {
    setKeepError(null)
    try {
      await keep(paper)
    } catch (e) {
      const full = e instanceof DOMException && e.name === 'QuotaExceededError'
      setKeepError(full ? t('offline.full') : t('offline.keepFailed'))
    }
  }

  useEffect(() => {
    if (!menuOpen) return
    const away = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false)
    }
    document.addEventListener('mousedown', away)
    return () => document.removeEventListener('mousedown', away)
  }, [menuOpen])

  return (
    <li className={`group relative ${unavailable ? 'opacity-50' : ''}`}>
      <button
        onClick={onOpen}
        disabled={unavailable}
        title={unavailable ? t('offline.needsConnection') : undefined}
        className="relative block w-full overflow-hidden rounded-lg border border-slate-200 bg-white transition-colors hover:border-sky-400 focus:outline-none focus-visible:border-sky-500 disabled:cursor-not-allowed disabled:hover:border-slate-200"
      >
        {(isKept || downloading || unavailable) && (
          <span
            className={`absolute right-1.5 top-1.5 z-10 rounded-full px-2 py-0.5 text-[10px] font-semibold text-white ${
              isKept ? 'bg-emerald-600' : 'bg-[#334155]'
            }`}
          >
            {isKept
              ? t('offline.kept')
              : downloading
                ? t('offline.downloading')
                : t('offline.needsConnectionShort')}
          </span>
        )}
        {/* Portrait-ish frame; the page is top-aligned so the title of the
            paper is what shows, which is what makes a card recognisable. */}
        <div className="h-40 overflow-hidden bg-slate-50">
          {broken ? (
            <div className="flex h-full items-center justify-center text-slate-300">
              <svg className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth={1.5} viewBox="0 0 24 24" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.6a3.4 3.4 0 0 0-3.4-3.4h-1.5a1.1 1.1 0 0 1-1.1-1.1v-1.5a3.4 3.4 0 0 0-3.4-3.4H8.25m2.25 0H5.6c-.6 0-1.1.5-1.1 1.1v17.3c0 .6.5 1.1 1.1 1.1h12.8c.6 0 1.1-.5 1.1-1.1V11.25a9 9 0 0 0-9-9Z" />
              </svg>
            </div>
          ) : (
            <img
              src={thumbUrl(paper.jobId)}
              alt=""
              loading="lazy"
              onError={() => setBroken(true)}
              className="w-full object-cover object-top"
            />
          )}
        </div>
      </button>

      <div className="flex items-start gap-1 px-1 pt-2">
        <div className="min-w-0 flex-1">
          {offline ? (
            // Renaming is saved on the computer, so offline the name is fixed.
            <p className="truncate px-1 text-sm font-semibold text-slate-900">{paper.title}</p>
          ) : (
            <EditableTitle
              jobId={paper.jobId}
              title={paper.title}
              onRenamed={onChanged}
              editing={renaming}
              onEditing={(v) => (v ? onStartRename() : onEndRename())}
              className="text-sm font-semibold text-slate-900"
              // Single click opens the paper, so renaming needs a double click here.
              activateOn="doubleClick"
            />
          )}
          {/* The real filename stays visible under the chosen name — renaming
              must not lose track of which file this actually is. */}
          <p className="truncate px-1 text-xs text-slate-400" title={paper.filename}>
            {paper.filename}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {paper.pages > 0 && `${t('library.pages', { n: paper.pages })} · `}
            {ago}
          </p>
          {keepError && <p className="mt-0.5 px-1 text-[11px] text-red-600">{keepError}</p>}
        </div>

        <div ref={menuRef} className={`relative shrink-0 ${hasMenu ? '' : 'invisible'}`}>
          <button
            onClick={() => setMenuOpen((v) => !v)}
            aria-label={t('library.more')}
            aria-expanded={menuOpen}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="5" r="1.6" />
              <circle cx="12" cy="12" r="1.6" />
              <circle cx="12" cy="19" r="1.6" />
            </svg>
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-7 z-20 w-44 overflow-hidden rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
              {canKeep && (
                <MenuItem
                  onClick={() => {
                    setMenuOpen(false)
                    void startKeep()
                  }}
                >
                  {t('offline.keep')}
                </MenuItem>
              )}
              {isKept && (
                <MenuItem
                  onClick={() => {
                    setMenuOpen(false)
                    void forget(paper.jobId)
                  }}
                >
                  {t('offline.forget')}
                </MenuItem>
              )}
              {!offline && (
                <>
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false)
                      onStartRename()
                    }}
                  >
                    {t('library.rename')}
                  </MenuItem>
                  <MenuItem
                    onClick={() => {
                      setMenuOpen(false)
                      onAskDelete()
                    }}
                    danger
                  >
                    {t('library.delete')}
                  </MenuItem>
                </>
              )}
            </div>
          )}
        </div>
      </div>
    </li>
  )
}

function MenuItem({
  onClick,
  danger,
  children,
}: {
  onClick: () => void
  danger?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      onClick={onClick}
      className={`block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50 ${
        danger ? 'text-red-600 hover:bg-red-50' : 'text-slate-700'
      }`}
    >
      {children}
    </button>
  )
}

/** Deleting throws away the translation and any marks, so it asks first. */
function ConfirmDelete({
  paper,
  onCancel,
  onDone,
}: {
  paper: LibraryPaper
  onCancel: () => void
  onDone: () => void
}) {
  const { t } = useI18n()
  const { forget } = useOffline()
  const [busy, setBusy] = useState(false)

  const remove = async () => {
    setBusy(true)
    try {
      await deleteJob(paper.jobId)
      // Deleting means gone everywhere, including the copy on this device.
      await forget(paper.jobId).catch(() => {})
    } finally {
      onDone()
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onCancel}
      role="dialog"
      aria-modal="true"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-xl bg-white p-5 shadow-xl"
      >
        <p className="text-sm font-semibold text-slate-900">{t('library.deleteTitle')}</p>
        <p className="mt-1 truncate text-xs text-slate-500">{paper.title}</p>
        <p className="mt-3 text-xs text-slate-600">{t('library.deleteWarning')}</p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            {t('coloradder.cancel')}
          </button>
          <button
            onClick={remove}
            disabled={busy}
            className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-50"
          >
            {t('library.delete')}
          </button>
        </div>
      </div>
    </div>
  )
}
