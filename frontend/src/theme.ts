import { useEffect, useState } from 'react'

/**
 * Light / dark theme.
 *
 * 'system' follows the device (and keeps following it if it changes, e.g. a
 * laptop switching to dark at sunset); 'light' and 'dark' pin it. The choice is a
 * per-device preference, so it lives in localStorage rather than on the server.
 *
 * index.html applies the stored choice before the app loads, so a dark-mode
 * user never sees a white flash; this module keeps it current afterwards.
 */
export type ThemePref = 'system' | 'light' | 'dark'

const KEY = 'paper-translator.theme'
const media = window.matchMedia('(prefers-color-scheme: dark)')

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch {
    // Private mode: fall through to the default.
  }
  return 'system'
}

function resolve(pref: ThemePref): 'light' | 'dark' {
  return pref === 'system' ? (media.matches ? 'dark' : 'light') : pref
}

export function applyTheme(pref: ThemePref): void {
  const dark = resolve(pref) === 'dark'
  document.documentElement.classList.toggle('dark', dark)
  // The browser chrome (iOS status bar, Android toolbar) follows too.
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', dark ? '#0f172a' : '#0284c7')
}

const listeners = new Set<(p: ThemePref) => void>()

export function setThemePref(pref: ThemePref): void {
  try {
    localStorage.setItem(KEY, pref)
  } catch {
    // The theme still applies; it just will not be remembered.
  }
  applyTheme(pref)
  listeners.forEach((fn) => fn(pref))
}

// When following the system, re-apply as the system changes.
media.addEventListener('change', () => {
  if (getThemePref() === 'system') applyTheme('system')
})

/** The stored preference, kept in sync across every component that asks. */
export function useThemePref(): [ThemePref, (p: ThemePref) => void] {
  const [pref, setPref] = useState<ThemePref>(getThemePref)
  useEffect(() => {
    listeners.add(setPref)
    return () => {
      listeners.delete(setPref)
    }
  }, [])
  return [pref, setThemePref]
}
