/**
 * Generates src/i18n/locales/<id>.json for every UI language from en.json.
 *
 * Run by a maintainer, not at build or run time — the output is committed, so
 * users need no DeepL key to build the app, and any wording can be corrected
 * by hand afterwards (a later run will not clobber it; see KEEP below).
 *
 *   node scripts/gen-locales.mjs            # only missing keys
 *   node scripts/gen-locales.mjs --force    # retranslate everything
 *
 * The key to quality here is `context`: UI labels are short and ambiguous
 * ("Select" alone can come back as "choose" or "curated"), so every string is
 * sent with a note describing where it appears. DeepL does not bill for
 * context characters, so this costs nothing extra.
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const LOCALES = resolve(HERE, '..', 'src', 'i18n', 'locales')
const NOTES = resolve(HERE, '..', 'src', 'i18n', 'notes.json')
const ENV = resolve(HERE, '..', '..', 'backend', '.env')

// Menu id -> DeepL target code. Mirrors backend/app/languages.py; the traps it
// documents apply here too (EN must be EN-US, PT must be PT-BR, ZH means
// Simplified so Traditional needs ZH-HANT).
const TARGETS = {
  'zh-hant': 'ZH-HANT',
  'zh-hans': 'ZH-HANS',
  ja: 'JA',
  ko: 'KO',
  de: 'DE',
  fr: 'FR',
  es: 'ES',
  it: 'IT',
  'pt-br': 'PT-BR',
  nl: 'NL',
  pl: 'PL',
  ru: 'RU',
  tr: 'TR',
  vi: 'VI',
  id: 'ID',
}

function readKey() {
  if (process.env.DEEPL_API_KEY) return process.env.DEEPL_API_KEY
  if (!existsSync(ENV)) return null
  const line = readFileSync(ENV, 'utf8')
    .split('\n')
    .find((l) => l.startsWith('DEEPL_API_KEY='))
  return line ? line.slice('DEEPL_API_KEY='.length).trim() : null
}

const KEY = readKey()
if (!KEY) {
  console.error('No DEEPL_API_KEY (checked env and backend/.env). Nothing to do.')
  process.exit(1)
}

const endpoint = KEY.endsWith(':fx')
  ? 'https://api-free.deepl.com/v2/translate'
  : 'https://api.deepl.com/v2/translate'

const en = JSON.parse(readFileSync(resolve(LOCALES, 'en.json'), 'utf8'))
const notes = JSON.parse(readFileSync(NOTES, 'utf8'))
const force = process.argv.includes('--force')

/**
 * Placeholders like {name} must survive untouched. DeepL is told to ignore
 * anything in an <x> tag, so we wrap them before sending and unwrap after.
 */
const protect = (s) => s.replace(/\{(\w+)\}/g, '<x>{$1}</x>')

/**
 * Undo the placeholder wrapping *and* the XML escaping.
 *
 * `tag_handling: 'xml'` makes DeepL escape ampersands and angle brackets in
 * its output. These strings are rendered as text, not HTML, so a translated
 * "Drag & Drop" came back as "Drag &amp; Drop" and the entity showed up
 * literally on screen — including in the German tagline.
 */
const unprotect = (s) =>
  s
    .replace(/<x>\s*\{\s*(\w+)\s*\}\s*<\/x>/g, '{$1}')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    // Ampersand last: doing it first would re-decode the others.
    .replace(/&amp;/g, '&')

async function translate(text, target, context) {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `DeepL-Auth-Key ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: [protect(text)],
      source_lang: 'EN',
      target_lang: target,
      context,
      tag_handling: 'xml',
      ignore_tags: ['x'],
    }),
  })
  if (res.status === 429) {
    await new Promise((r) => setTimeout(r, 3000))
    return translate(text, target, context)
  }
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`)
  const body = await res.json()
  return unprotect(body.translations[0].text)
}

for (const [id, target] of Object.entries(TARGETS)) {
  const path = resolve(LOCALES, `${id}.json`)
  // KEEP: existing values are treated as hand-corrected and left alone unless
  // --force. Only new keys get filled in.
  const existing = !force && existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {}
  const out = {}
  let fetched = 0

  for (const [key, text] of Object.entries(en)) {
    if (existing[key]) {
      out[key] = existing[key]
      continue
    }
    out[key] = await translate(text, target, notes[key] ?? '')
    fetched++
    await new Promise((r) => setTimeout(r, 120)) // free tier is rate-limited
  }

  writeFileSync(path, JSON.stringify(out, null, 1) + '\n', 'utf8')
  console.log(`${id.padEnd(8)} ${fetched} translated, ${Object.keys(out).length} total`)
}

console.log('\nDone. Values already present were kept — pass --force to redo them.')
