import { useCallback, useEffect, useRef } from 'react'
import type { EraseMode, Stroke, Tool } from '../api'

interface Props {
  /** Size of the drawing surface in CSS pixels. */
  width: number
  height: number
  /**
   * CSS pixels per stored unit. The left pane stores strokes in PDF points so
   * they survive zooming (and can be burned into the PDF on export); the right
   * pane stores content pixels, so it passes 1.
   */
  scale: number
  page: number
  strokes: Stroke[]
  onCommit: (stroke: Stroke) => void
  /**
   * Remove `ids`, then add `replacements`. Whole-stroke erasing passes none;
   * partial erasing passes the surviving fragments of the strokes it removed.
   */
  onErase: (ids: string[], replacements?: Stroke[]) => void
  tool: Tool
  /** 'stroke' removes the whole line, 'partial' only what the eraser touches. */
  eraseMode: EraseMode
  color: string
  size: number
  /** Draw straight lines instead of following the cursor. */
  straight: boolean
  /**
   * Scroll offset in stored units, for a canvas that covers only the visible
   * area of a long scrolling pane rather than its whole height.
   *
   * The translation pane used to size this canvas to the full content height,
   * which reached 64,255px on a 16-page paper — against a browser ceiling of
   * 65,535. One more page and the whole ink layer would have silently stopped
   * working (and Safari's limit is lower still). Now the canvas stays the size
   * of the viewport and the strokes are drawn shifted by the scroll position,
   * so memory and dimensions no longer grow with the document.
   */
  offsetY?: number
}

const HIGHLIGHTER_ALPHA = 0.35

/** How long touch stays ignored after the stylus was last used. */
const PEN_PRIORITY_MS = 700

/**
 * Whether a stylus has ever been used on this device.
 *
 * It decides what a single finger does while a drawing tool is selected: on a
 * device with a stylus the finger scrolls the page (you draw with the pen), but
 * on one without, the finger has to draw or there would be no way to annotate
 * at all. Remembered across reloads so the behaviour does not flip back every
 * time the page is opened.
 */
const STYLUS_KEY = 'paper-translator.stylusSeen'

function stylusSeen(): boolean {
  try {
    return localStorage.getItem(STYLUS_KEY) === '1'
  } catch {
    return false
  }
}

function rememberStylus() {
  try {
    localStorage.setItem(STYLUS_KEY, '1')
  } catch {
    // Private mode: the finger just keeps drawing until a pen is used again.
  }
}

/** Nearest ancestor that actually scrolls, so a finger drag can move it. */
function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let n = el?.parentElement ?? null; n; n = n.parentElement) {
    const s = getComputedStyle(n)
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n
    if (/(auto|scroll)/.test(s.overflowX) && n.scrollWidth > n.clientWidth) return n
  }
  return null
}

/** Per-frame decay of a flick, and the speed below which it stops. */
const GLIDE_DECAY = 0.94
const GLIDE_MIN = 0.02

interface Pan {
  el: HTMLElement
  /** Where the gesture started, and the scroll position it started from. */
  x: number
  y: number
  left: number
  top: number
  /** Previous sample, for velocity. */
  px: number
  py: number
  t: number
  vx: number
  vy: number
}

/**
 * Width multiplier from stylus pressure.
 *
 * Devices with no pressure sensor report a flat 0.5, so this returns 1 for
 * them and the stroke behaves exactly as before. A real stylus maps its range
 * onto 0.6–1.6, which is enough variation to feel responsive without letting a
 * light touch produce a line too faint to see.
 */
function penScale(e: React.PointerEvent): number {
  if (e.pointerType !== 'pen') return 1
  const p = e.pressure
  if (!p || p === 0.5) return 1
  return 0.6 + p * 1.0
}

/** Snap increment when constraining a straight line: 45°. */
const SNAP_RADIANS = Math.PI / 4

/**
 * Pulls the end point onto the nearest 45° ray from the start, keeping the
 * length. Makes underlining a line of text actually horizontal.
 */
function snapToAngle(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): [number, number] {
  const dx = x1 - x0
  const dy = y1 - y0
  const length = Math.hypot(dx, dy)
  if (length === 0) return [x1, y1]
  const snapped = Math.round(Math.atan2(dy, dx) / SNAP_RADIANS) * SNAP_RADIANS
  return [x0 + Math.cos(snapped) * length, y0 + Math.sin(snapped) * length]
}

function strokeStyle(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  ctx.lineCap = s.tool === 'highlighter' ? 'butt' : 'round'
  ctx.lineJoin = 'round'
  ctx.strokeStyle = s.color
  ctx.lineWidth = Math.max(0.5, s.width * scale)
  ctx.globalAlpha = s.tool === 'highlighter' ? HIGHLIGHTER_ALPHA : 1
  // Multiply keeps highlighter ink readable over dark text instead of veiling it.
  ctx.globalCompositeOperation = s.tool === 'highlighter' ? 'multiply' : 'source-over'
}

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  const p = s.points
  if (p.length < 4) {
    // A dot: a tap with no drag still deserves a mark.
    if (p.length === 2) {
      strokeStyle(ctx, s, scale)
      ctx.beginPath()
      ctx.arc(p[0] * scale, p[1] * scale, Math.max(0.5, (s.width * scale) / 2), 0, Math.PI * 2)
      ctx.fillStyle = s.color
      ctx.fill()
    }
    return
  }
  strokeStyle(ctx, s, scale)
  ctx.beginPath()
  ctx.moveTo(p[0] * scale, p[1] * scale)
  for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * scale, p[i + 1] * scale)
  ctx.stroke()
}

/** Reach of the eraser, in CSS pixels, regardless of zoom. */
const ERASER_RADIUS_PX = 10

/**
 * Rubs a hole in one stroke, returning the pieces that survive.
 *
 * Returns null when nothing was within reach, so an untouched stroke keeps its
 * identity instead of being replaced by an identical copy on every move event.
 * A stroke erased through the middle comes back as two, which is what makes
 * this feel like an eraser rather than a delete key.
 */
function splitStroke(s: Stroke, x: number, y: number, radius: number): Stroke[] | null {
  const p = s.points
  const runs: number[][] = []
  let run: number[] = []
  let erasedAny = false

  for (let i = 0; i < p.length; i += 2) {
    if (Math.hypot(p[i] - x, p[i + 1] - y) <= radius) {
      erasedAny = true
      // A single point is not a line; drop runs too short to draw.
      if (run.length >= 4) runs.push(run)
      run = []
    } else {
      run.push(p[i], p[i + 1])
    }
  }
  if (run.length >= 4) runs.push(run)
  if (!erasedAny) return null

  return runs.map((points) => ({
    ...s,
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    points,
  }))
}

/** Shortest distance from a point to a stroke, in stored units. */
function distanceTo(stroke: Stroke, x: number, y: number): number {
  const p = stroke.points
  let best = Infinity
  for (let i = 0; i < p.length; i += 2) {
    const dx = p[i] - x
    const dy = p[i + 1] - y
    best = Math.min(best, Math.hypot(dx, dy))
  }
  return best
}

export default function AnnotationCanvas({
  width,
  height,
  scale,
  page,
  strokes,
  onCommit,
  onErase,
  tool,
  eraseMode,
  color,
  size,
  straight,
  offsetY = 0,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawing = useRef<Stroke | null>(null)
  /** Anchor of the current straight line, in stored units. */
  const anchor = useRef<[number, number] | null>(null)
  /**
   * When a stylus was last seen.
   *
   * Palm rejection: resting a hand on the screen while writing produces touch
   * events alongside the pen's. Once a pen has been used, touch input is
   * ignored for a short while — long enough to cover the pauses between
   * strokes, short enough that putting the pen down and using a finger still
   * works without waiting.
   */
  const lastPenAt = useRef(0)
  /** Set once a stylus has been seen; see STYLUS_KEY. */
  const hasPen = useRef(stylusSeen())
  /** Live touch points, keyed by pointerId, for centroid panning. */
  const touches = useRef(new Map<number, { x: number; y: number }>())
  const pan = useRef<Pan | null>(null)
  const glide = useRef(0)

  // A flick keeps scrolling after the finger leaves; drop it on unmount.
  useEffect(() => () => cancelAnimationFrame(glide.current), [])

  const repaint = useCallback(() => {
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const dpr = window.devicePixelRatio || 1
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    // Shift by the scroll offset so a viewport-sized canvas shows the right
    // slice of a much taller stroke space.
    ctx.translate(0, -offsetY * scale)
    for (const s of strokes) drawStroke(ctx, s, scale)
    if (drawing.current) drawStroke(ctx, drawing.current, scale)
    ctx.globalAlpha = 1
    ctx.globalCompositeOperation = 'source-over'
  }, [strokes, scale, width, height, offsetY])

  useEffect(repaint, [repaint])

  /** Pointer position in stored units, undoing the scroll shift. */
  const toStored = (e: React.PointerEvent): [number, number] => {
    const r = canvasRef.current!.getBoundingClientRect()
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale + offsetY]
  }

  /** Records that the stylus is in use, which touch input then defers to. */
  const notePen = (e: React.PointerEvent) => {
    if (e.pointerType !== 'pen') return
    lastPenAt.current = Date.now()
    if (!hasPen.current) {
      hasPen.current = true
      rememberStylus()
    }
  }

  /** True when this event should be ignored as a resting palm. */
  const isPalm = (e: React.PointerEvent) =>
    e.pointerType === 'touch' && Date.now() - lastPenAt.current < PEN_PRIORITY_MS

  const centroid = (): [number, number] => {
    const pts = [...touches.current.values()]
    if (!pts.length) return [0, 0]
    const n = pts.length
    return [
      pts.reduce((a, p) => a + p.x, 0) / n,
      pts.reduce((a, p) => a + p.y, 0) / n,
    ]
  }

  const beginPan = (cx: number, cy: number): boolean => {
    cancelAnimationFrame(glide.current)
    glide.current = 0
    const el = scrollParent(canvasRef.current)
    if (!el) return false
    pan.current = {
      el,
      x: cx,
      y: cy,
      left: el.scrollLeft,
      top: el.scrollTop,
      px: cx,
      py: cy,
      t: performance.now(),
      vx: 0,
      vy: 0,
    }
    return true
  }

  const movePan = (cx: number, cy: number) => {
    const p = pan.current
    if (!p) return
    const now = performance.now()
    const dt = Math.max(1, now - p.t)
    p.vx = (p.px - cx) / dt
    p.vy = (p.py - cy) / dt
    p.el.scrollLeft = p.left - (cx - p.x)
    p.el.scrollTop = p.top - (cy - p.y)
    p.px = cx
    p.py = cy
    p.t = now
  }

  /** Carry the flick on for a moment so the page does not stop dead. */
  const endPan = () => {
    const p = pan.current
    pan.current = null
    if (!p || Math.hypot(p.vx, p.vy) < 0.08) return
    let { vx, vy } = p
    const el = p.el
    const step = () => {
      vx *= GLIDE_DECAY
      vy *= GLIDE_DECAY
      el.scrollLeft += vx * 16
      el.scrollTop += vy * 16
      glide.current =
        Math.hypot(vx, vy) > GLIDE_MIN ? requestAnimationFrame(step) : 0
    }
    glide.current = requestAnimationFrame(step)
  }

  /** Throw away a stroke in progress without committing it. */
  const abandon = () => {
    if (!drawing.current) return
    drawing.current = null
    anchor.current = null
    repaint()
  }

  /** Apply the eraser at one point, in whichever mode is selected. */
  const eraseAt = (x: number, y: number) => {
    const radius = ERASER_RADIUS_PX / scale

    if (eraseMode === 'stroke') {
      const hit = strokes.filter((s) => distanceTo(s, x, y) <= radius).map((s) => s.id)
      if (hit.length) onErase(hit)
      return
    }

    const ids: string[] = []
    const parts: Stroke[] = []
    for (const s of strokes) {
      if (distanceTo(s, x, y) > radius) continue
      const pieces = splitStroke(s, x, y, radius)
      if (!pieces) continue
      ids.push(s.id)
      parts.push(...pieces)
    }
    if (ids.length) onErase(ids, parts)
  }

  const onPointerDown = (e: React.PointerEvent) => {
    if (tool === 'select') return
    notePen(e)

    if (e.pointerType === 'touch') {
      if (isPalm(e)) return
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })

      // One finger scrolls once this device has a stylus; before then it draws,
      // or a tablet without a pen could not annotate at all. Two fingers always
      // scroll, which is the escape hatch on those devices.
      if (hasPen.current || touches.current.size >= 2) {
        abandon()
        const [cx, cy] = centroid()
        if (beginPan(cx, cy)) {
          canvasRef.current?.setPointerCapture?.(e.pointerId)
          return
        }
        // Nothing to scroll: fall through and let the finger draw.
      }
    }

    e.preventDefault()
    canvasRef.current?.setPointerCapture(e.pointerId)
    const [x, y] = toStored(e)

    if (tool === 'eraser') {
      eraseAt(x, y)
      return
    }

    anchor.current = [x, y]
    drawing.current = {
      id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      tool,
      color,
      // Stored in stored units so zoom doesn't change thickness. A stylus
      // scales it by how hard you are pressing; everything else reports a
      // constant 0.5, so this leaves mouse and finger strokes untouched.
      width: (size * penScale(e)) / scale,
      page,
      points: [x, y],
    }
    repaint()
  }

  const onPointerMove = (e: React.PointerEvent) => {
    if (tool === 'select') return
    notePen(e)

    if (e.pointerType === 'touch' && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pan.current) {
        const [cx, cy] = centroid()
        movePan(cx, cy)
        return
      }
    }
    if (isPalm(e)) return
    const [x, y] = toStored(e)

    if (tool === 'eraser') {
      if (e.buttons !== 1) return
      eraseAt(x, y)
      return
    }

    const cur = drawing.current
    const from = anchor.current
    if (!cur || !from) return

    // Shift escalates the constraint: freehand -> straight, straight -> snapped
    // to 45°. So Shift always means "more constrained", whatever the mode.
    if (straight || e.shiftKey) {
      let [ex, ey] = [x, y]
      if (straight && e.shiftKey) [ex, ey] = snapToAngle(from[0], from[1], x, y)
      // A straight line is just a two-point stroke — same shape as any other,
      // so it saves, renders and burns into the PDF with no special casing.
      cur.points = [from[0], from[1], ex, ey]
      repaint()
      return
    }

    const n = cur.points.length
    // Skip sub-pixel jitter: fewer points means smaller saved files.
    if (Math.hypot(x - cur.points[n - 2], y - cur.points[n - 1]) * scale < 1.5) return
    cur.points.push(x, y)
    repaint()
  }

  /** Give up the pointer and update the pan gesture for a lifted finger. */
  const release = (e: React.PointerEvent) => {
    try {
      canvasRef.current?.releasePointerCapture?.(e.pointerId)
    } catch {
      // Already released, or never captured. Either way there is nothing to do.
    }
    touches.current.delete(e.pointerId)
    const p = pan.current
    if (!p) return
    if (touches.current.size === 0) {
      endPan()
      return
    }
    // Lifting one of two fingers moves the centroid. Re-anchor to it, or the
    // page would jump by half the distance between them.
    const [cx, cy] = centroid()
    p.x = cx
    p.y = cy
    p.px = cx
    p.py = cy
    p.left = p.el.scrollLeft
    p.top = p.el.scrollTop
  }

  const finish = (e: React.PointerEvent) => {
    release(e)
    const cur = drawing.current
    drawing.current = null
    anchor.current = null
    if (cur && cur.points.length >= 2) onCommit(cur)
    else repaint()
  }

  /**
   * The browser took the gesture away — a system edge swipe, a palm landing,
   * the page scrolling under us.
   *
   * Without this the capture was never released. A stylus keeps one stable
   * pointerId, so a single cancelled stroke left every later pen event routed
   * to this canvas: the pen went dead on the toolbar and only a finger still
   * worked. That is the whole bug.
   */
  const cancelled = (e: React.PointerEvent) => {
    release(e)
    abandon()
  }

  const cursor =
    tool === 'select' ? 'default' : tool === 'eraser' ? 'cell' : 'crosshair'

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finish}
      onPointerCancel={cancelled}
      onLostPointerCapture={(e) => {
        touches.current.delete(e.pointerId)
        if (pan.current && touches.current.size === 0) endPan()
      }}
      onPointerLeave={(e) => drawing.current && finish(e)}
      className="absolute left-0 top-0"
      style={{
        width,
        height,
        cursor,
        // When not drawing, let clicks fall through to the paragraph overlays.
        pointerEvents: tool === 'select' ? 'none' : 'auto',
        touchAction: 'none',
      }}
    />
  )
}
