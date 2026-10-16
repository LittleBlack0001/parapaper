import { createContext, useCallback, useContext, useMemo, useState } from 'react'
import en from './locales/en.json'

// The other locales are machine-generated from en.json via
// scripts/gen-locales.mjs and committed, so no key or network is needed to
// build or run. Import them eagerly: the whole set is a few KB, and lazy
// loading would flash untranslated text on first paint.
const modules = import.meta.glob<Record<string, string>>('./locales/*.json', {
  eager: true,
  import: 'default',
})

const CATALOGS: Record<string, Record<string, string>> = {}
for (const [path, messages] of Object.entries(modules)) {
  const id = path.replace('./locales/', '').replace('.json', '')
  CATALOGS[id] = messages
}

export type MessageKey = keyof typeof en
export const UI_LOCALES = Object.keys(CATALOGS).sort()

/** Human names for the interface-language menu, in their own language. */
export const LOCALE_NAMES: Record<string, string> = {
  en: 'English',
  'zh-hant': '繁體中文',
  'zh-hans': '简体中文',
  ja: '日本語',
  ko: '한국어',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
  it: 'Italiano',
  'pt-br': 'Português',
  nl: 'Nederlands',
  pl: 'Polski',
  ru: 'Русский',
  tr: 'Türkçe',
  vi: 'Tiếng Việt',
  id: 'Bahasa Indonesia',
}

const STORAGE_KEY = 'paper-translator.uiLocale'

/**
 * Maps a BCP-47 tag from the browser onto one of our locales.
 *
 * `navigator.language` gives things like "zh-TW", "zh-Hant-HK", "pt-PT" or
 * plain "de". Script matters for Chinese: zh-TW/zh-HK are Traditional while
 * zh-CN/zh-SG are Simplified, and getting that backwards is worse than
 * defaulting to English.
 */
export function matchLocale(tags: readonly string[]): string | null {
  for (const raw of tags) {
    const tag = raw.toLowerCase()
    if (tag.startsWith('zh')) {
      if (/hant|tw|hk|mo/.test(tag)) return 'zh-hant'
      return 'zh-hans'
    }
    if (tag.startsWith('pt')) return 'pt-br'
    if (tag.startsWith('en')) return 'en'
    const base = tag.split('-')[0]
    if (CATALOGS[tag]) return tag
    if (CATALOGS[base]) return base
  }
  return null
}

function initialLocale(): string {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved && (saved === 'auto' || CATALOGS[saved])) {
      if (saved !== 'auto') return saved
    }
  } catch {
    // Storage unavailable — fall through to detection.
  }
  return matchLocale(navigator.languages ?? [navigator.language]) ?? 'en'
}

interface Ctx {
  locale: string
  /** null when following the browser. */
  override: string | null
  setOverride: (id: string | null) => void
  t: (key: MessageKey, vars?: Record<string, string | number>) => string
}

/**
 * Translator for code that runs outside React, chiefly the API client.
 *
 * Those modules produce messages the user reads — "the backend is not
 * running" is the first thing someone hits if they forget to start it — so
 * they cannot be left as hardcoded English while everything around them is
 * translated. The provider keeps this pointed at the active locale.
 */
let external: (key: MessageKey, vars?: Record<string, string | number>) => string = (
  key,
) => en[key] ?? String(key)

export function translate(
  key: MessageKey,
  vars?: Record<string, string | number>,
): string {
  return external(key, vars)
}

const I18nContext = createContext<Ctx | null>(null)

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [override, setOverrideState] = useState<string | null>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY)
      return saved && saved !== 'auto' && CATALOGS[saved] ? saved : null
    } catch {
      return null
    }
  })

  const locale = override ?? initialLocale()

  const setOverride = useCallback((id: string | null) => {
    setOverrideState(id)
    try {
      localStorage.setItem(STORAGE_KEY, id ?? 'auto')
    } catch {
      // Preference just won't persist.
    }
  }, [])

  const t = useCallback(
    (key: MessageKey, vars?: Record<string, string | number>) => {
      // English is the source of truth, so it is always the fallback: a key
      // missing from a generated locale shows English, never a raw key.
      const text = CATALOGS[locale]?.[key] ?? en[key] ?? String(key)
      if (!vars) return text
      return text.replace(/\{(\w+)\}/g, (whole, name) =>
        name in vars ? String(vars[name]) : whole,
      )
    },
    [locale],
  )

  // Keep the out-of-React translator on the current locale.
  external = t

  const value = useMemo(
    () => ({ locale, override, setOverride, t }),
    [locale, override, setOverride, t],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n(): Ctx {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used inside <I18nProvider>')
  return ctx
}
