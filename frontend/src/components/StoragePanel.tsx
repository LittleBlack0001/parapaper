import { useCallback, useEffect, useState } from 'react'
import { useI18n } from '../i18n'
import { getStorage, purgeStorage, type StorageReport } from '../api'

/**
 * Surfaces storage the library cannot show you.
 *
 * Directories are left behind by crashed runs and by jobs written before the
 * metadata format existed. They were invisible in the UI yet still on disk —
 * 8MB of a 20MB store in one real case — with no way to clear them short of
 * opening a file manager.
 */
export default function StoragePanel({ onPurged }: { onPurged: () => void }) {
  const { t } = useI18n()
  const [report, setReport] = useState<StorageReport | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(() => {
    getStorage().then(setReport, () => setReport(null))
  }, [])

  useEffect(load, [load])

  if (!report) return null

  const mb = (n: number) => (n / 1048576).toFixed(1)

  const purge = async () => {
    setBusy(true)
    try {
      await purgeStorage()
      load()
      onPurged()
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      {/* Papers are never pruned automatically, so the running total is the
          only warning before the disk fills. Shown quietly once there is
          enough there to be worth knowing about. */}
      {report.paperBytes > 50 * 1048576 && (
        <p className="mt-3 text-xs text-slate-400">
          {t('storage.used', { n: report.papers, mb: mb(report.paperBytes) })}
        </p>
      )}

      {report.orphans.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="flex-1">
            {t('storage.orphans', { n: report.orphans.length, mb: mb(report.orphanBytes) })}
          </span>
          <button
            onClick={purge}
            disabled={busy}
            className="rounded-lg bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-700 disabled:opacity-50"
          >
            {t('storage.purge')}
          </button>
        </div>
      )}
    </>
  )
}
