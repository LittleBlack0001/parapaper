/**
 * Copies pdf.js's runtime data files out of node_modules into public/pdfjs/.
 *
 * pdf.js needs two asset directories that it loads lazily at render time:
 *   standard_fonts/ — glyph data for the PDF base-14 fonts (Helvetica, Times…).
 *                     PDFs that don't embed these render with NO TEXT without it.
 *   cmaps/          — character maps for CJK-encoded PDFs.
 *
 * Upstream ships them as loose directories, so there is nothing for Vite to
 * resolve via import; they have to be copied. We do it on postinstall and keep
 * public/pdfjs out of git rather than vendoring a copy of the library's data.
 * They are served from our own origin so the app still works offline.
 */
import { cp, mkdir, access } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const pkg = resolve(here, '..', 'node_modules', 'pdfjs-dist')
const out = resolve(here, '..', 'public', 'pdfjs')

const assets = ['standard_fonts', 'cmaps']

try {
  await access(pkg)
} catch {
  console.error('[pdfjs-assets] pdfjs-dist not installed; skipping.')
  process.exit(0)
}

await mkdir(out, { recursive: true })
for (const name of assets) {
  await cp(resolve(pkg, name), resolve(out, name), { recursive: true })
  console.log(`[pdfjs-assets] copied ${name} -> public/pdfjs/${name}`)
}
