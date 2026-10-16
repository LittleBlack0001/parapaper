/**
 * Writes the list of built files into dist/sw.js, so the service worker can
 * store the whole app when it installs. Runs after `vite build`.
 *
 * Without this the worker could only cache what happened to be fetched after
 * it took control. On a first visit that is nothing — the scripts load before
 * the worker exists — so the app would open as a blank page offline.
 *
 * The build id is a hash of the file list. Asset names are content-hashed, so
 * any code change changes the list, which changes sw.js, which is what makes
 * browsers pick up the new version.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const DIST = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const MANIFEST = join(DIST, '.vite', 'manifest.json')
const SW = join(DIST, 'sw.js')

if (!existsSync(MANIFEST) || !existsSync(SW)) {
  console.error('[inject-sw] dist/.vite/manifest.json or dist/sw.js missing; run vite build first.')
  process.exit(1)
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8'))
const files = new Set()
for (const chunk of Object.values(manifest)) {
  files.add(`/${chunk.file}`)
  for (const css of chunk.css ?? []) files.add(`/${css}`)
  for (const asset of chunk.assets ?? []) files.add(`/${asset}`)
}

// pdf.js's standard fonts: a paper that uses one that was never fetched
// online would render its text blank offline. The character maps (1.4 MB,
// only for some CJK PDFs) are fetched on demand instead.
const fonts = join(DIST, 'pdfjs', 'standard_fonts')
if (existsSync(fonts)) {
  for (const f of readdirSync(fonts)) {
    if (/\.(pfb|ttf)$/i.test(f)) files.add(`/pdfjs/standard_fonts/${f}`)
  }
}

const list = [...files].sort()
const build = createHash('sha1').update(list.join('\n')).digest('hex').slice(0, 10)

let sw = readFileSync(SW, 'utf8')
if (!sw.includes('/*__PRECACHE__*/ []') || !sw.includes("'__BUILD__'")) {
  console.error('[inject-sw] placeholders not found in dist/sw.js')
  process.exit(1)
}
sw = sw
  .replace('/*__PRECACHE__*/ []', JSON.stringify(list))
  .replace("'__BUILD__'", `'${build}'`)
writeFileSync(SW, sw)

// The manifest was only for this step; it need not be served.
rmSync(join(DIST, '.vite'), { recursive: true, force: true })

console.log(`[inject-sw] ${list.length} files precached, build ${build}`)
