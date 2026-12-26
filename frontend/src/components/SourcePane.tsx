import { useEffect, useRef, useState } from 'react'
import * as pdfjsLib from 'pdfjs-dist'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'
import AnnotationCanvas from './AnnotationCanvas'
import { useI18n } from '../i18n'
import type { EraseMode, ReaderBlock, ReaderPage, ReaderWord, Stroke, Tool } from '../api'

// Bundled locally rather than pulled from a CDN — this app must run offline.
pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl

// Served from public/pdfjs (see scripts/copy-pdfjs-assets.mjs). Without
// standardFontDataUrl, any PDF that does not embed its fonts — common for the
// base-14 fonts — renders as a blank white page with no text at all.
const PDFJS_ASSETS = {
  standardFontDataUrl: '/pdfjs/standard_fonts/',
  cMapUrl: '/pdfjs/cmaps/',
  cMapPacked: true,
}

interface Props {
  url: string
  pages: ReaderPage[]
  activeId: string | null
  onPick: (id: string) => void
  /** Multiplier applied on top of fit-to-width. */
  zoom: number
  registerRef: (id: string, el: HTMLElement | null) => void
  onHoverWord: (
    word: ReaderWord | null,
    block: ReaderBlock | null,
    x: number,
    y: number,
    clicked?: boolean,
  ) => void
  strokes: Stroke[]
  onCommitStroke: (s: Stroke) => void
  onEraseStrokes: (ids: string[]) => void
  tool: Tool
  eraseMode: EraseMode
  color: string
  size: number
  straight: boolean
}

export default function SourcePane({
  url,
  pages,
  activeId,
  onPick,
  zoom,
  registerRef,
  onHoverWord,
  strokes,
  onCommitStroke,
  onEraseStrokes,
  tool,
  eraseMode,
  color,
  size,
  straight,
}: Props) {
  const { t } = useI18n()
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null)
  const [error, setError] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const [baseWidth, setBaseWidth] = useState(0)

  useEffect(() => {
    let cancelled = false
    const task = pdfjsLib.getDocument({ url, ...PDFJS_ASSETS })
    task.promise.then(
      (d) => {
        if (cancelled) d.destroy()
        else setDoc(d)
      },
      (e: Error) => !cancelled && setError(e.message),
    )
    return () => {
      cancelled = true
      task.destroy()
    }
  }, [url])

  // Fit-to-width: measure the pane and re-measure on resize.
  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const measure = () => setBaseWidth(el.clientWidth - 24)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (error) {
    return (
      <p className="p-4 text-sm text-red-600">{t('error.render', { message: error })}</p>
    )
  }

  return (
    <div ref={containerRef} className="h-full overflow-auto bg-slate-100 p-3">
      {doc &&
        baseWidth > 0 &&
        pages.map((page) => (
          <PageCanvas
            key={page.index}
            doc={doc}
            page={page}
            width={baseWidth * zoom}
            activeId={activeId}
            onPick={onPick}
            registerRef={registerRef}
            onHoverWord={onHoverWord}
            strokes={strokes.filter((s) => s.page === page.index)}
            onCommitStroke={onCommitStroke}
            onEraseStrokes={onEraseStrokes}
            tool={tool}
            eraseMode={eraseMode}
            color={color}
            size={size}
            straight={straight}
          />
        ))}
    </div>
  )
}

/** How far from a word, in PDF points, still counts as pointing at it. */
const WORD_REACH = 3

/** The word at a point, or the nearest one when the point is in a gap. */
function nearestWord(words: ReaderWord[], x: number, y: number): ReaderWord | null {
  let best: ReaderWord | null = null
  let bestDistance = WORD_REACH
  for (const w of words) {
    const [x0, y0, x1, y1] = w.b
    const d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1))
    if (d === 0) return w
    if (d < bestDistance) {
      best = w
      bestDistance = d
    }
  }
  return best
}

function PageCanvas({
  doc,
  page,
  width,
  activeId,
  onPick,
  registerRef,
  onHoverWord,
  strokes,
  onCommitStroke,
  onEraseStrokes,
  tool,
  eraseMode,
  color,
  size,
  straight,
}: {
  doc: PDFDocumentProxy
  page: ReaderPage
  width: number
  activeId: string | null
  onPick: (id: string) => void
  registerRef: (id: string, el: HTMLElement | null) => void
  onHoverWord: (
    word: ReaderWord | null,
    block: ReaderBlock | null,
    x: number,
    y: number,
    clicked?: boolean,
  ) => void
  strokes: Stroke[]
  onCommitStroke: (s: Stroke) => void
  onEraseStrokes: (ids: string[]) => void
  tool: Tool
  eraseMode: EraseMode
  color: string
  size: number
  straight: boolean
}) {
  const { t } = useI18n()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const frameRef = useRef<HTMLDivElement>(null)
  const [hoverWord, setHoverWord] = useState<ReaderWord | null>(null)
  // Virtualization: a page only holds pixels while it is near the viewport.
  // Every page canvas costs ~4MB at 100% zoom, so mounting them all made a
  // 300-page paper allocate over a gigabyte. The frame keeps its full height
  // either way, so scrolling and the paragraph overlays are unaffected.
  const [near, setNear] = useState(page.index < 2)
  // scale converts PDF points -> CSS pixels; the block bboxes are in points.
  const scale = width / page.width
  const height = page.height * scale

  // A generous margin so pages are ready before they scroll into view.
  useEffect(() => {
    const el = frameRef.current
    if (!el) return
    const io = new IntersectionObserver(
      ([entry]) => setNear(entry.isIntersecting),
      { root: null, rootMargin: '1500px 0px' },
    )
    io.observe(el)
    return () => io.disconnect()
  }, [])

  useEffect(() => {
    let cancelled = false
    let task: ReturnType<Awaited<ReturnType<typeof doc.getPage>>['render']> | null = null

    if (!near) {
      // Release the backing store of a page that scrolled away. Setting either
      // dimension to 0 is what actually frees the pixels.
      const canvas = canvasRef.current
      if (canvas) {
        canvas.width = 0
        canvas.height = 0
      }
      return
    }

    doc.getPage(page.index + 1).then((p) => {
      if (cancelled) return
      const canvas = canvasRef.current
      const ctx = canvas?.getContext('2d')
      if (!canvas || !ctx) return

      // Render at device resolution so text stays sharp when zoomed.
      const dpr = window.devicePixelRatio || 1
      const viewport = p.getViewport({ scale: scale * dpr })
      canvas.width = viewport.width
      canvas.height = viewport.height

      task = p.render({ canvasContext: ctx, viewport })
      task.promise.catch((e: { name?: string }) => {
        // Cancelling a render rejects by design; anything else is a real
        // failure and must not be swallowed silently.
        if (e?.name !== 'RenderingCancelledException') {
          console.error('pdf.js failed to render page', page.index + 1, e)
        }
      })
    })

    return () => {
      cancelled = true
      task?.cancel()
    }
  }, [doc, page.index, scale, near])

  /**
   * Find the word under a point, in page coordinates.
   *
   * Deliberately not one DOM node per word: a dense paper runs to thousands of
   * words, and hit-testing a few hundred rects is far cheaper than mounting
   * them all.
   */
  const wordAt = (clientX: number, clientY: number, el: HTMLElement) => {
    const r = el.getBoundingClientRect()
    const x = (clientX - r.left) / scale
    const y = (clientY - r.top) / scale
    for (const b of page.blocks) {
      const [bx0, by0, bx1, by1] = b.bbox
      if (x < bx0 || x > bx1 || y < by0 || y > by1) continue
      const word = nearestWord(b.words ?? [], x, y)
      if (word) return { word, block: b }
    }
    return null
  }

  /** Hover glossing, for pointers that have a hover state at all. */
  const hitTest = (e: React.MouseEvent) => {
    if (tool !== 'select') return
    const hit = wordAt(e.clientX, e.clientY, e.currentTarget as HTMLElement)
    if (hit) {
      if (hit.word !== hoverWord) {
        setHoverWord(hit.word)
        onHoverWord(hit.word, hit.block, e.clientX, e.clientY)
      }
      return
    }
    if (hoverWord) {
      setHoverWord(null)
      onHoverWord(null, null, 0, 0)
    }
  }

  /**
   * Tap glossing. A touch screen has no hover at all, so without this the word
   * lookup simply does not exist on a tablet.
   *
   * The tap also pairs the paragraph — the two are complementary, not
   * competing, and asking for a separate gesture per feature would be worse on
   * the device with the least precision. Tapping a spot with no word under it
   * still pairs, and clears any gloss on screen.
   */
  const onTap = (e: React.MouseEvent) => {
    if (tool !== 'select') return
    const hit = wordAt(e.clientX, e.clientY, e.currentTarget as HTMLElement)
    if (hit) {
      setHoverWord(hit.word)
      onHoverWord(hit.word, hit.block, e.clientX, e.clientY, true)
      onPick(hit.block.id)
      return
    }
    setHoverWord(null)
    onHoverWord(null, null, 0, 0)
  }

  return (
    <div
      ref={frameRef}
      // `paper`: the page is white in either theme, so the overlays drawn on it
      // keep their light-theme colours (see index.css).
      className="paper relative mx-auto mb-3 bg-white shadow-sm"
      style={{ width, height }}
      onMouseMove={hitTest}
      onClick={onTap}
      onMouseLeave={() => {
        if (hoverWord) {
          setHoverWord(null)
          onHoverWord(null, null, 0, 0)
        }
      }}
    >
      <canvas ref={canvasRef} className="block h-full w-full" />

      {page.blocks.map((b) => {
        const [x0, y0, x1, y1] = b.bbox
        const isActive = b.id === activeId
        return (
          <button
            key={b.id}
            ref={(el) => registerRef(b.id, el)}
            onClick={() => onPick(b.id)}
            aria-label={t('reader.paragraphAria', { text: b.source.slice(0, 60) })}
            // Lighter than before: the marking should hint at the paragraph,
            // not wash the text out.
            className={`absolute rounded-sm border transition-colors ${
              isActive
                ? 'border-amber-400/60 bg-amber-200/20'
                : 'border-transparent bg-transparent hover:bg-sky-300/10'
            }`}
            style={{
              left: x0 * scale,
              top: y0 * scale,
              width: (x1 - x0) * scale,
              height: (y1 - y0) * scale,
              // Drawing tools must own the pointer; in select mode the buttons
              // stay clickable for paragraph linking.
              pointerEvents: tool === 'select' ? 'auto' : 'none',
            }}
          />
        )
      })}

      {/* Underline the hovered word so it's obvious what the gloss refers to. */}
      {hoverWord && tool === 'select' && (
        <span
          className="pointer-events-none absolute border-b-2 border-sky-500 bg-sky-400/15"
          style={{
            left: hoverWord.b[0] * scale,
            top: hoverWord.b[1] * scale,
            width: (hoverWord.b[2] - hoverWord.b[0]) * scale,
            height: (hoverWord.b[3] - hoverWord.b[1]) * scale,
          }}
        />
      )}

      {/* Also virtualized: the ink layer is a second full-page canvas, so
          mounting it for every page would double the memory saved above. */}
      {near && (
        <AnnotationCanvas
          width={width}
          height={height}
          scale={scale}
          page={page.index}
          strokes={strokes}
          onCommit={onCommitStroke}
          onErase={onEraseStrokes}
          tool={tool}
          eraseMode={eraseMode}
          color={color}
          size={size}
          straight={straight}
        />
      )}
    </div>
  )
}
