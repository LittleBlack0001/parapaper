import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { Annotations, LibraryPaper } from './api'

/**
 * Offline reading: papers kept on this device, and edits made while away.
 *
 * A kept paper is stored in the Cache API under the very URLs the reader
 * already requests, and the service worker (public/sw.js) answers from there
 * when the computer cannot be reached. So the reader does not need an offline
 * code path for loading at all. The app only has to handle three things:
 *
 *   - choosing what to keep, and forgetting it again;
 *   - pen strokes drawn with no connection, held here and sent when it returns;
 *   - word glosses, remembered so the ones already looked up still work.
 *
 * Browsers offer the Cache API and service workers only over HTTPS (or
 * localhost), so over a plain http://192.168… address none of this is offered.
 */

/** Must match public/sw.js. */
export const PAPERS = 'pt-papers-v1'
const DATA = 'pt-data-v1'
const META = '/offline/meta/'
const HELD_KEY = 'paper-translator.heldMarks'
const GLOSS_KEY = 'paper-translator.glosses'
const GLOSS_LIMIT = 3000

export function offlineSupported(): boolean {
  return window.isSecureContext && 'caches' in window && 'serviceWorker' in navigator
}

const json = (value: unknown) =>
  new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })

/** Everything the reader requests for one paper. */
function paperUrls(p: LibraryPaper): string[] {
  const id = p.jobId
  const urls = [
    `/api/files/${id}/source`,
    `/api/jobs/${id}/blocks`,
    `/api/jobs/${id}/annotations`,
    `/api/jobs/${id}/thumb`,
  ]
  // Same language in and out: there are no mono/dual buttons to serve.
  if (p.source !== p.target) urls.push(`/api/files/${id}/mono`, `/api/files/${id}/dual`)
  return urls
}

export async function keepPaper(p: LibraryPaper): Promise<void> {
  const cache = await caches.open(PAPERS)
  // Fetch everything before storing anything, so a dropped connection cannot
  // leave half a paper that looks kept and then fails to open.
  const fetched: [string, Response][] = []
  for (const url of paperUrls(p)) {
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    fetched.push([url, res])
  }
  for (const [url, res] of fetched) await cache.put(url, res)
  await cache.put(META + p.jobId, json(p))
  // Ask the browser not to evict this under storage pressure.
  navigator.storage?.persist?.().catch(() => {})
}

export async function forgetPaper(id: string): Promise<void> {
  if (!offlineSupported()) return
  const cache = await caches.open(PAPERS)
  for (const req of await cache.keys()) {
    const path = new URL(req.url).pathname
    if (path.includes(`/${id}/`) || path === META + id) await cache.delete(req)
  }
}

async function readKept(): Promise<Map<string, LibraryPaper>> {
  const out = new Map<string, LibraryPaper>()
  if (!offlineSupported()) return out
  const cache = await caches.open(PAPERS)
  for (const req of await cache.keys()) {
    if (!new URL(req.url).pathname.startsWith(META)) continue
    try {
      const p = (await (await cache.match(req))!.json()) as LibraryPaper
      out.set(p.jobId, p)
    } catch {
      // A damaged entry just does not show.
    }
  }
  return out
}

/** The library as last seen online, for the shelf while offline. */
export async function cachedLibrary(): Promise<LibraryPaper[]> {
  if (!offlineSupported()) return []
  try {
    const res = await caches.match('/api/library')
    return res ? ((await res.json()).papers ?? []) : []
  } catch {
    return []
  }
}

/**
 * Stored from the page as well as by the worker: on the very first launch the
 * library is fetched before the worker controls the page, and without this the
 * offline shelf would be empty until the app had been opened twice.
 */
export async function rememberLibrary(papers: LibraryPaper[]): Promise<void> {
  if (!offlineSupported()) return
  try {
    await (await caches.open(DATA)).put('/api/library', json({ papers }))
  } catch {
    // Not fatal; the worker usually has a copy anyway.
  }
}

/** Keep the device's copy of a kept paper's marks in step with the computer. */
async function updateKeptMarks(jobId: string, ann: Annotations): Promise<void> {
  if (!offlineSupported()) return
  const cache = await caches.open(PAPERS)
  const url = `/api/jobs/${jobId}/annotations`
  if (await cache.match(url)) await cache.put(url, json(ann))
}

// --- marks made while away ----------------------------------------------------
//
// Write-ahead: marks are put on the device before every save attempt and taken
// off once the computer confirms. A save that never arrives — no connection,
// or the app closed mid-request — is therefore still on the device next time.
// localStorage rather than the Cache API because the page-close path has to
// write synchronously.

type Held = Record<string, { ann: Annotations; stamp: number }>

function readHeld(): Held {
  try {
    return JSON.parse(localStorage.getItem(HELD_KEY) || '{}')
  } catch {
    return {}
  }
}

function writeHeld(held: Held): boolean {
  try {
    localStorage.setItem(HELD_KEY, JSON.stringify(held))
    return true
  } catch {
    return false // over quota: the save attempt still goes ahead
  }
}

/** Put marks on the device; returns a stamp to release them with. */
export function holdMarks(jobId: string, ann: Annotations): number {
  const stamp = Date.now() + Math.random()
  const held = readHeld()
  held[jobId] = { ann, stamp }
  writeHeld(held)
  return stamp
}

/** Marks waiting to reach the computer, if any. */
export function heldMarks(jobId: string): Annotations | null {
  return readHeld()[jobId]?.ann ?? null
}

/** The computer has them. Leave newer held marks alone. */
function releaseMarks(jobId: string, stamp: number): void {
  const held = readHeld()
  if (held[jobId]?.stamp === stamp) {
    delete held[jobId]
    writeHeld(held)
  }
}

export type SaveResult = 'saved' | 'held' | 'gone'

/**
 * Save marks, holding them on the device if the computer cannot take them.
 *
 * 'gone' means the computer no longer has this paper (deleted there while this
 * device kept a copy); retrying would never succeed, so nothing is held.
 */
export async function saveMarks(jobId: string, ann: Annotations): Promise<SaveResult> {
  const stamp = holdMarks(jobId, ann)
  try {
    const res = await fetch(`/api/jobs/${jobId}/annotations`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ann),
    })
    if (res.status === 404) {
      releaseMarks(jobId, stamp)
      await updateKeptMarks(jobId, ann)
      return 'gone'
    }
    if (!res.ok) return 'held'
    releaseMarks(jobId, stamp)
    await updateKeptMarks(jobId, ann)
    return 'saved'
  } catch {
    // Still on the device: the offline copy shows them on the next open.
    await updateKeptMarks(jobId, ann).catch(() => {})
    return 'held'
  }
}

/** Send everything held. Called on start-up and whenever the computer returns. */
export async function sendHeldMarks(): Promise<number> {
  let sent = 0
  for (const [jobId, { ann }] of Object.entries(readHeld())) {
    if ((await saveMarks(jobId, ann)) !== 'held') sent++
  }
  return sent
}

// --- glosses ------------------------------------------------------------------

type Glosses = Record<string, string>

const glossKey = (jobId: string, blockId: string, word: string) =>
  `${jobId}|${blockId}|${word.toLowerCase()}`

export function rememberGloss(jobId: string, blockId: string, word: string, text: string) {
  try {
    const all: Glosses = JSON.parse(localStorage.getItem(GLOSS_KEY) || '{}')
    all[glossKey(jobId, blockId, word)] = text
    const keys = Object.keys(all)
    // Oldest first in insertion order; trim so this can never grow unbounded.
    for (const k of keys.slice(0, Math.max(0, keys.length - GLOSS_LIMIT))) delete all[k]
    localStorage.setItem(GLOSS_KEY, JSON.stringify(all))
  } catch {
    // A gloss not remembered is only a lookup that needs a connection later.
  }
}

export function recallGloss(jobId: string, blockId: string, word: string): string | null {
  try {
    const all: Glosses = JSON.parse(localStorage.getItem(GLOSS_KEY) || '{}')
    return all[glossKey(jobId, blockId, word)] ?? null
  } catch {
    return null
  }
}

// --- shared state ---------------------------------------------------------------

export interface OfflineState {
  /** The computer is unreachable; only kept papers can be opened. */
  offline: boolean
  supported: boolean
  /** jobId -> summary, for every paper kept on this device. */
  kept: Map<string, LibraryPaper>
  /** Papers currently being downloaded. */
  busy: Set<string>
  keep: (p: LibraryPaper) => Promise<void>
  forget: (id: string) => Promise<void>
}

export const OfflineContext = createContext<OfflineState>({
  offline: false,
  supported: false,
  kept: new Map(),
  busy: new Set(),
  keep: async () => {},
  forget: async () => {},
})

export const useOffline = () => useContext(OfflineContext)

/** Owns the kept-papers list; App provides it to everything below. */
export function useOfflineStore(offline: boolean): OfflineState & { refreshKept: () => Promise<void> } {
  const supported = offlineSupported()
  const [kept, setKept] = useState<Map<string, LibraryPaper>>(new Map())
  const [busy, setBusy] = useState<Set<string>>(new Set())

  const refreshKept = useCallback(async () => setKept(await readKept()), [])
  useEffect(() => {
    void refreshKept()
  }, [refreshKept])

  const keep = useCallback(
    async (p: LibraryPaper) => {
      setBusy((b) => new Set(b).add(p.jobId))
      try {
        await keepPaper(p)
      } finally {
        setBusy((b) => {
          const n = new Set(b)
          n.delete(p.jobId)
          return n
        })
        await refreshKept()
      }
    },
    [refreshKept],
  )

  const forget = useCallback(
    async (id: string) => {
      await forgetPaper(id)
      await refreshKept()
    },
    [refreshKept],
  )

  return useMemo(
    () => ({ offline, supported, kept, busy, keep, forget, refreshKept }),
    [offline, supported, kept, busy, keep, forget, refreshKept],
  )
}
