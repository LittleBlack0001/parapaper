import { translate, type MessageKey } from './i18n'

// Client for the FastAPI backend. Vite proxies /api to 127.0.0.1:8000 in dev
// (see vite.config.ts), so these are same-origin requests.

export type JobStatus = 'queued' | 'running' | 'done' | 'error'

export interface Job {
  jobId: string
  status: JobStatus
  /** 0..1, or null while the stage has no measurable progress. */
  progress: number | null
  /** Human-readable description of the current step. */
  stage: string
  filename: string
  /** Editable display name; starts as the filename's stem. */
  title: string
  error: string | null
  /** Names a known failure (see errorMessageKey) so it can be translated. */
  errorCode?: string | null
  /** Set when the job finished but the result is incomplete. */
  warning: string | null
  source: string
  target: string
  /** False when source and target match — nothing was sent to DeepL. */
  translated: boolean
  files: { mono: string; dual: string } | null
}

export interface Health {
  status: string
  engine: string
  target: string
  /** False when DEEPL_API_KEY is missing from backend/.env. */
  deeplConfigured: boolean
  /** True when ANTHROPIC_API_KEY is set server-side. */
  anthropicConfigured?: boolean
  /** Default Claude model from server config. */
  claudeModel?: string
  maxUploadMb: number
  /**
   * False in a container, where /api/setup/key cannot accept the key and it
   * has to come from the environment instead.
   */
  canSetKey?: boolean
}

/**
 * When the backend is down, the Vite proxy answers with its own 5xx and a
 * non-JSON body rather than failing the connection — so a bare "HTTP 500" is
 * usually "uvicorn isn't running", which is worth saying out loud.
 *
 * Translated like everything else: this is the message a new user is most
 * likely to meet, and it used to be the one piece of hardcoded English left in
 * an otherwise localised app.
 */
const backendDown = () => translate('health.backendDown')

function fallbackMessage(status: number): string {
  return status >= 500
    ? `${backendDown()} (HTTP ${status})`
    : translate('error.request', { status })
}

/**
 * An error from the backend, with its machine-readable code when it has one.
 *
 * The backend's text is English. For the failures a user can fix themselves —
 * chiefly a missing or rejected key — it also sends a code, and the UI shows
 * its own translation of that instead (errorMessageKey).
 */
export class ApiError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message)
  }
}

const ERROR_MESSAGES: Record<string, MessageKey> = {
  deepl_key_missing: 'error.deeplKeyMissing',
  deepl_key_rejected: 'error.deeplKeyRejected',
  deepl_quota: 'error.deeplQuota',
  anthropic_key_missing: 'error.anthropicKeyMissing',
  anthropic_key_rejected: 'error.anthropicKeyRejected',
}

/** The translated message for a backend error code, if there is one. */
export function errorMessageKey(code: string | null | undefined): MessageKey | null {
  return (code && ERROR_MESSAGES[code]) || null
}

/** Unwraps FastAPI's `{detail: "..."}` error shape into a thrown Error. */
async function readError(res: Response): Promise<never> {
  let detail: string | null = null
  let code: string | undefined
  try {
    const body = await res.json()
    if (body?.detail) detail = String(body.detail)
    if (body?.code) code = String(body.code)
  } catch {
    // Body wasn't JSON (proxy 5xx, backend down). Never surface the parser's
    // own SyntaxError to the user — fall through to the status-based message.
  }
  throw new ApiError(detail ?? fallbackMessage(res.status), code)
}

export async function getHealth(): Promise<Health> {
  const res = await fetch('/api/health')
  if (!res.ok) return readError(res)
  return res.json()
}

/**
 * Uploads a PDF and returns the created job id.
 *
 * Uses XMLHttpRequest rather than fetch because fetch cannot report upload
 * progress — and on a 30MB paper the upload is a real part of the wait.
 */
export function uploadPdf(
  file: File,
  source: string,
  target: string,
  onUploadProgress: (fraction: number) => void,
  engine?: string,
  anthropicKey?: string,
): Promise<{ jobId: string; reused?: boolean }> {
  return new Promise((resolve, reject) => {
    const form = new FormData()
    form.append('file', file)
    form.append('source', source)
    form.append('target', target)
    if (engine) form.append('engine', engine)
    if (anthropicKey) form.append('anthropic_key', anthropicKey)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/translate')

    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onUploadProgress(e.loaded / e.total)
    }

    xhr.onload = () => {
      let body: any = null
      try {
        body = JSON.parse(xhr.responseText)
      } catch {
        // fall through to the generic message below
      }
      if (xhr.status >= 200 && xhr.status < 300 && body?.jobId) {
        resolve({ jobId: body.jobId, reused: body.reused })
      } else {
        reject(new ApiError(body?.detail ?? fallbackMessage(xhr.status), body?.code))
      }
    }

    xhr.onerror = () => reject(new Error(backendDown()))
    xhr.onabort = () => reject(new Error(translate('error.uploadCancelled')))

    xhr.send(form)
  })
}

export interface KeyResult {
  ok: boolean
  characterCount: number
  characterLimit: number
}

/**
 * Saves a DeepL key to the backend's .env.
 *
 * The key goes to the local backend and nowhere else; it is never echoed back,
 * never stored in the browser, and the backend refuses this call from anything
 * but the machine it runs on.
 */
export async function saveDeeplKey(key: string): Promise<KeyResult> {
  const res = await fetch('/api/setup/key', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ key }),
  })
  if (!res.ok) return readError(res)
  return res.json()
}

/** Actually stops the worker, so DeepL stops being charged. */
export async function cancelJob(jobId: string): Promise<void> {
  await fetch(`/api/jobs/${jobId}/cancel`, { method: 'POST' }).catch(() => {
    /* the run is ending anyway; nothing useful to show */
  })
}

/** DeepL's guess at an upload's language, as a menu id, or null. */
export async function detectLanguage(file: File): Promise<string | null> {
  const form = new FormData()
  form.append('file', file)
  try {
    const res = await fetch('/api/detect', { method: 'POST', body: form })
    if (!res.ok) return null
    return (await res.json()).detected
  } catch {
    // Detection is advisory — never let it block an upload.
    return null
  }
}

export interface NetworkInfo {
  /** False in a container and in development, where sharing cannot work. */
  canShare: boolean
  /** Whether other devices on this network can connect right now. */
  lan: boolean
  /** Addresses on the local network. Empty unless `lan`. */
  urls: string[]
  /**
   * A Tailscale address for this machine, when one is available.
   *
   * Better than any LAN URL: the name never changes, and it works away from
   * home. An https:// one also means the app can be installed to a home screen.
   */
  tailscale: string | null
}

/** Addresses this machine is reachable at from other devices. */
export async function getNetwork(): Promise<NetworkInfo> {
  const res = await fetch('/api/network')
  if (!res.ok) throw new Error(`network: ${res.status}`)
  return res.json()
}

/** Let devices on the same network connect, or stop letting them. */
export async function setSharing(lan: boolean): Promise<NetworkInfo> {
  const res = await fetch('/api/network', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ lan }),
  })
  if (!res.ok) throw new Error(`network: ${res.status}`)
  return res.json()
}

export interface StorageReport {
  papers: number
  /** Total held by the library. Nothing prunes it, so it only grows. */
  paperBytes: number
  orphans: { id: string; bytes: number }[]
  orphanBytes: number
}

export async function getStorage(): Promise<StorageReport> {
  const res = await fetch('/api/storage')
  if (!res.ok) return readError(res)
  return res.json()
}

export async function purgeStorage(): Promise<string[]> {
  const res = await fetch('/api/storage/purge', { method: 'POST' })
  if (!res.ok) return readError(res)
  return (await res.json()).removed
}

export async function getJob(jobId: string): Promise<Job> {
  const res = await fetch(`/api/jobs/${jobId}`)
  // A 404 here means the job vanished — in practice, a backend restart, since
  // in-flight work is not persisted. Translated on this side: the backend has
  // no notion of the reader's language.
  if (res.status === 404) throw new Error(translate('error.jobGone'))
  if (!res.ok) return readError(res)
  return res.json()
}

/**
 * Polls a job until it reaches a terminal state.
 * `onUpdate` fires on every tick so the UI can track the stage and progress.
 */
export async function pollJob(
  jobId: string,
  onUpdate: (job: Job) => void,
  intervalMs = 1000,
): Promise<Job> {
  // Translation is network-bound on DeepL and can legitimately be slow; there
  // is no client-side timeout. The backend owns failure detection.
  for (;;) {
    const job = await getJob(jobId)
    onUpdate(job)
    if (job.status === 'done' || job.status === 'error') return job
    await new Promise((r) => setTimeout(r, intervalMs))
  }
}

/** One word box inside a paragraph — `t` text, `b` bbox in PDF points. */
export interface ReaderWord {
  t: string
  b: [number, number, number, number]
}

/** One paragraph: where it sits on the source page, and its translation. */
export interface ReaderBlock {
  id: string
  page: number
  /** [x0, y0, x1, y1] in PDF points, top-left origin. */
  bbox: [number, number, number, number]
  source: string
  target: string
  words: ReaderWord[]
}

export interface ReaderPage {
  index: number
  /** Page size in PDF points — the frame the bboxes are relative to. */
  width: number
  height: number
  blocks: ReaderBlock[]
}

export async function getBlocks(jobId: string): Promise<ReaderPage[]> {
  const res = await fetch(`/api/jobs/${jobId}/blocks`)
  if (!res.ok) return readError(res)
  const body = await res.json()
  return body.pages
}

export interface Language {
  id: string
  label: string
}

export interface LanguageMenu {
  languages: Language[]
  defaultSource: string
  defaultTarget: string
}

/** The menu lives on the backend so DeepL's code quirks stay in one place. */
export async function getLanguages(): Promise<LanguageMenu> {
  const res = await fetch('/api/languages')
  if (!res.ok) return readError(res)
  return res.json()
}

export interface LibraryPaper {
  jobId: string
  filename: string
  /** Editable display name; starts as the filename's stem. */
  title: string
  createdAt: string
  pages: number
  /** Set when only part of the paper was translated. */
  warning: string | null
  source: string
  target: string
}

/** First page of the original, rendered server-side. */
export function thumbUrl(jobId: string): string {
  return `/api/jobs/${jobId}/thumb`
}

export async function renameJob(jobId: string, title: string): Promise<LibraryPaper> {
  const res = await fetch(`/api/jobs/${jobId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  })
  if (!res.ok) return readError(res)
  return res.json()
}

export async function deleteJob(jobId: string): Promise<void> {
  const res = await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' })
  if (!res.ok) return readError(res)
}

/** Papers already translated. Reopening one of these costs no DeepL quota. */
export async function getLibrary(): Promise<LibraryPaper[]> {
  const res = await fetch('/api/library')
  if (!res.ok) return readError(res)
  return (await res.json()).papers
}

/** Context-aware gloss for a single word (DeepL bills only the word). */
export async function translateWord(
  jobId: string,
  word: string,
  context: string,
  signal?: AbortSignal,
): Promise<string> {
  const res = await fetch(`/api/jobs/${jobId}/word`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ word, context }),
    signal,
  })
  if (!res.ok) return readError(res)
  return (await res.json()).target
}

// --- annotations -------------------------------------------------------------

export type Tool = 'select' | 'pen' | 'highlighter' | 'eraser'

/**
 * What the eraser removes.
 *
 * 'stroke' takes the whole line you touch — quick, and what you want most of
 * the time, so it is the default. 'partial' rubs out only the span under the
 * eraser and leaves the rest of the line behind, splitting it in two.
 */
export type EraseMode = 'stroke' | 'partial'

export interface Stroke {
  id: string
  tool: 'pen' | 'highlighter'
  color: string
  width: number
  /** Left pane: page index. Right pane: always 0. */
  page: number
  /** Flat [x0,y0,x1,y1,…]; left pane in PDF points, right pane in content px. */
  points: number[]
}

export interface Annotations {
  source: Stroke[]
  translation: Stroke[]
}

export async function getAnnotations(jobId: string): Promise<Annotations> {
  const res = await fetch(`/api/jobs/${jobId}/annotations`)
  if (!res.ok) return readError(res)
  return res.json()
}

export async function putAnnotations(jobId: string, data: Annotations): Promise<void> {
  const res = await fetch(`/api/jobs/${jobId}/annotations`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!res.ok) return readError(res)
}

/**
 * 'source' is the original upload (reader's left pane); 'annotated' is that
 * PDF with the left-pane ink burned in.
 */
export type FileKind = 'mono' | 'dual' | 'source' | 'annotated'

export function fileUrl(jobId: string, kind: FileKind): string {
  return `/api/files/${jobId}/${kind}`
}
