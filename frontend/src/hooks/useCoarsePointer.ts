import { useEffect, useState } from 'react'

/**
 * True when the primary pointer is imprecise — a finger rather than a mouse.
 *
 * Used to adapt behaviour that assumes a mouse: hover has no touch equivalent,
 * a fingertip covers what it points at, and 28px controls that are fine with a
 * cursor are not with a thumb. Watched rather than read once, because a tablet
 * with a keyboard case attached can change category mid-session.
 */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(
    () => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches,
  )

  useEffect(() => {
    const mq = window.matchMedia('(pointer: coarse)')
    const update = () => setCoarse(mq.matches)
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  return coarse
}

/**
 * True when the viewport is too narrow to show two readable panes side by side.
 *
 * A portrait tablet at 50/50 gives each pane ~380px, which is below what a PDF
 * page or a paragraph of translation needs.
 */
export function useNarrowViewport(breakpoint = 900): boolean {
  const [narrow, setNarrow] = useState(
    () => typeof window !== 'undefined' && window.innerWidth < breakpoint,
  )

  useEffect(() => {
    const mq = window.matchMedia(`(max-width: ${breakpoint - 1}px)`)
    const update = () => setNarrow(mq.matches)
    update()
    mq.addEventListener('change', update)
    // Also on resize/rotation. The media query alone left the layout stale in
    // testing, and a tablet turned on its side is exactly when this must react.
    window.addEventListener('resize', update)
    window.addEventListener('orientationchange', update)
    return () => {
      mq.removeEventListener('change', update)
      window.removeEventListener('resize', update)
      window.removeEventListener('orientationchange', update)
    }
  }, [breakpoint])

  return narrow
}
