import { useCallback, useRef, useState } from 'react'
import { useI18n } from '../i18n'

interface Props {
  onFile: (file: File) => void
  disabled?: boolean
  maxUploadMb: number
}

export default function Dropzone({ onFile, disabled = false, maxUploadMb }: Props) {
  const { t } = useI18n()
  const [isOver, setIsOver] = useState(false)
  const [rejectReason, setRejectReason] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Drag events fire per-child-element; a counter keeps the highlight stable
  // as the pointer moves across the zone's inner nodes.
  const dragDepth = useRef(0)

  const validate = useCallback(
    (file: File): string | null => {
      const isPdf =
        file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')
      if (!isPdf) return t('dropzone.notPdf', { name: file.name })
      if (file.size === 0) return t('dropzone.empty', { name: file.name })
      if (file.size > maxUploadMb * 1024 * 1024) {
        return t('dropzone.tooBig', {
          name: file.name,
          size: (file.size / 1024 / 1024).toFixed(1),
          max: maxUploadMb,
        })
      }
      return null
    },
    [maxUploadMb, t],
  )

  const accept = useCallback(
    (files: FileList | null) => {
      if (!files?.length) return
      const file = files[0]
      const problem = validate(file)
      if (problem) {
        setRejectReason(problem)
        return
      }
      setRejectReason(null)
      onFile(file)
    },
    [onFile, validate],
  )

  const onDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault()
      dragDepth.current = 0
      setIsOver(false)
      if (disabled) return
      accept(e.dataTransfer.files)
    },
    [accept, disabled],
  )

  return (
    <div>
      <div
        onDragEnter={(e) => {
          e.preventDefault()
          dragDepth.current += 1
          if (!disabled) setIsOver(true)
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={(e) => {
          e.preventDefault()
          dragDepth.current -= 1
          if (dragDepth.current <= 0) setIsOver(false)
        }}
        onDrop={onDrop}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => {
          if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
            e.preventDefault()
            inputRef.current?.click()
          }
        }}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={t('dropzone.aria')}
        className={[
          'flex flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed px-6 py-14 text-center transition-colors',
          'focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2',
          disabled
            ? 'cursor-not-allowed border-slate-200 bg-slate-50 opacity-60'
            : 'cursor-pointer',
          !disabled && isOver
            ? 'border-sky-500 bg-sky-50'
            : !disabled && 'border-slate-300 bg-white hover:border-sky-400 hover:bg-slate-50',
        ]
          .filter(Boolean)
          .join(' ')}
      >
        <svg
          className={`h-10 w-10 ${isOver && !disabled ? 'text-sky-500' : 'text-slate-400'}`}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.5}
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M19.5 14.25v2.625a3.375 3.375 0 0 1-3.375 3.375h-8.25A3.375 3.375 0 0 1 4.5 16.875V14.25M12 3v12m0 0 4.5-4.5M12 15l-4.5-4.5"
          />
        </svg>

        <div>
          <p className="text-base font-medium text-slate-700">
            {isOver && !disabled ? t('dropzone.dropActive') : t('dropzone.drop')}
          </p>
          {/* "browse" is a styled span inside the sentence, so the sentence is
              split on its placeholder rather than built by concatenation —
              word order differs between languages. */}
          <p className="mt-1 text-sm text-slate-500">
            {(() => {
              const parts = t('dropzone.orBrowse', { mb: maxUploadMb }).split('{browse}')
              return (
                <>
                  {parts[0]}
                  <span className="text-sky-600 underline">{t('dropzone.browse')}</span>
                  {parts[1] ?? ''}
                </>
              )
            })()}
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            accept(e.target.files)
            // Reset so re-picking the same file fires onChange again.
            e.target.value = ''
          }}
        />
      </div>

      {rejectReason && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {rejectReason}
        </p>
      )}

      <p className="mt-3 text-xs text-slate-500">{t('dropzone.hint')}</p>
    </div>
  )
}
