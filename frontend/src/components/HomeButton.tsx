import { useI18n } from '../i18n'

/**
 * The app mark, which is also the way back to the drop screen.
 *
 * It replaces both the "Parapaper" wordmark and the old 換一份 button:
 * returning home is navigation, not a document action, so sitting it beside
 * the download buttons put it in the wrong family. Clicking the logo to go
 * home is the convention everywhere else, and the tooltip plus aria-label
 * carry the meaning that the removed text label used to.
 *
 * The glyph is the reader itself — two panes split down the middle, the right
 * one tinted to stand for the translation.
 */
export default function HomeButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n()
  return (
    <button
      onClick={onClick}
      title={t('reader.newPaper')}
      aria-label={t('reader.newPaper')}
      className="group -ml-1 shrink-0 rounded-lg p-1.5 transition-colors hover:bg-slate-100"
    >
      <svg
        className="h-5 w-5"
        viewBox="0 0 24 24"
        fill="none"
        strokeWidth={1.6}
        strokeLinecap="round"
        aria-hidden="true"
      >
        <rect
          x="3"
          y="4"
          width="18"
          height="16"
          rx="2.5"
          className="stroke-slate-400 transition-colors group-hover:stroke-slate-600"
        />
        <path
          d="M12 4v16"
          className="stroke-slate-300 transition-colors group-hover:stroke-slate-500"
        />
        {/* left pane: the original */}
        <path
          d="M6.5 9h3M6.5 12h3M6.5 15h2"
          className="stroke-slate-400 transition-colors group-hover:stroke-slate-600"
        />
        {/* right pane: the translation */}
        <path
          d="M14.5 9h3M14.5 12h3M14.5 15h2"
          className="stroke-sky-500 transition-colors group-hover:stroke-sky-600"
        />
      </svg>
    </button>
  )
}
