import { useEffect, useRef, useState } from 'react'
import { useI18n } from '../i18n'
import { renameJob } from '../api'

interface Props {
  jobId: string
  title: string
  /** Fired with the saved title so the owner can update its own copy. */
  onRenamed: (title: string) => void
  editing: boolean
  onEditing: (v: boolean) => void
  className?: string
  /** The library card opens on single click, so it edits on double click. */
  activateOn?: 'click' | 'doubleClick'
}

/**
 * A title you can rename in place. Shared by the library card and the reader
 * header so the two behave identically — Enter saves, Escape reverts, blur
 * saves, and an empty name is refused rather than silently wiping the title.
 */
export default function EditableTitle({
  jobId,
  title,
  onRenamed,
  editing,
  onEditing,
  className = '',
  activateOn = 'click',
}: Props) {
  const { t } = useI18n()
  const [draft, setDraft] = useState(title)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (editing) {
      setDraft(title)
      // Select on the next frame: the input has only just mounted.
      requestAnimationFrame(() => inputRef.current?.select())
    }
  }, [editing, title])

  const commit = async () => {
    const next = draft.trim()
    onEditing(false)
    if (!next || next === title) return
    // Show it immediately; the server call is a formality that rarely fails.
    onRenamed(next)
    try {
      await renameJob(jobId, next)
    } catch {
      onRenamed(title) // put the old name back if the save was rejected
    }
  }

  if (editing) {
    return (
      <input
        ref={inputRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit()
          if (e.key === 'Escape') onEditing(false)
        }}
        aria-label={t('library.rename')}
        className={`w-full rounded border border-sky-500 px-1 py-0.5 outline-none ${className}`}
      />
    )
  }

  const activate = () => onEditing(true)
  return (
    <p
      onClick={activateOn === 'click' ? activate : undefined}
      onDoubleClick={activateOn === 'doubleClick' ? activate : undefined}
      title={`${title}\n${t('library.rename')}`}
      className={`cursor-text truncate rounded px-1 py-0.5 hover:bg-slate-100 ${className}`}
    >
      {title}
    </p>
  )
}
