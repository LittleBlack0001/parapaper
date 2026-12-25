# Parapaper

English | [繁體中文](docs/README_zh-TW.md) | [简体中文](docs/README_zh-CN.md) | [日本語](docs/README_ja.md) | [한국어](docs/README_ko.md)

**Website:** [parapaper.app](https://parapaper.app) · **Contact:** [founder@parapaper.app](mailto:founder@parapaper.app)

A local web app for reading academic papers alongside a translation. Drop in a PDF
and get an interactive side-by-side reader — click a paragraph to pair it with its
translation, hover a word for its meaning, mark up the original — plus a
**bilingual** and a **translation-only** PDF to download, with the layout, formulas
and figures preserved.

Translation is done by [pdf2zh (PDFMathTranslate)](https://github.com/Byaidu/PDFMathTranslate);
this project is a local FastAPI + React front end around it.

---

## Quick start

You need a **DeepL API key** ([get one free](https://www.deepl.com/pro-api) — keys
end in `:fx`). Anything else depends on where you get Parapaper from.

### From a release zip

A release zip ships the interface already built, so **nothing needs to be
installed up front** — no Python, no Node.js.

1. Download `parapaper-v<version>.zip` (for example `parapaper-v0.1.0.zip`) from the [Releases page](https://github.com/LittleBlack0001/parapaper/releases) and unzip it.
2. **Windows** — double-click `start.bat`. **macOS / Linux** — run `./start.sh`.

### From the GitHub source

A clone does not include the built interface. Install **[Node.js](https://nodejs.org)
20 or newer** first: it is used once, to build the interface, and the build tools
behind it (pdf.js, Tailwind CSS) require Node.js 20.

```bash
git clone https://github.com/LittleBlack0001/parapaper.git
cd parapaper
./start.sh          # Windows: start.bat
```

### What the first run does

`start.bat` / `start.sh` install [uv](https://docs.astral.sh/uv/) if it is missing
(no admin rights) and use it to download **Python 3.12** and the dependencies, so
you do not need Python installed. From a clone they also build the interface. The
first run takes a few minutes and needs an internet connection; after that it
starts in seconds. Then open **http://localhost:8000** (`start.bat` opens it for
you) and paste your DeepL key into the setup screen.

If you would rather use a Python you installed yourself, it must be **3.10, 3.11
or 3.12**: pdf2zh 1.9 needs at least 3.10 and does not run on 3.13 or newer.

### paper.exe (Windows)

`paper.exe` does the same setup in a launcher, with three differences: it uses a
Python 3.10–3.12 you already have before downloading one, it opens your browser
once the server is ready, and **if port 8000 is taken it picks another** and tells
you which. It is not in this repository — a binary is the one thing nobody can
review. Build your own with `python build-exe.py`, or take one from the Releases
page. Run from a clone, it needs Node.js 20 or newer too.

> If you would rather set it all up by hand, see [Setup](#setup) below.
> There is also a [Docker option](#running-with-docker) (not yet tested).

## Reading on a tablet

The computer does the translating; the tablet is a screen for it. Nothing needs
to be installed on the tablet.

1. On the computer, open **Read this on a tablet** on the start page and press
   **Allow tablets**. You can do this at any time; nothing has to be restarted.
2. If Windows Firewall asks about Python, allow it.
3. The page now shows an address, for example `http://192.168.1.20:8000`.
   Everyone's is different.
4. Open that address in the tablet's browser, on the **same Wi‑Fi**.

> **There is no password.** While this is on, anyone on the same Wi‑Fi can open
> the app, read your library and use up your translation quota. Do it at home,
> not on café, campus or hotel Wi‑Fi. It is off until you press the button, and
> off again once you press **Stop allowing** or close the app.

If the tablet cannot connect:

- **The firewall is blocking Python.** Windows Security → Firewall & network
  protection → Allow an app through firewall, and tick **Private** for Python.
- **Windows treats your home Wi‑Fi as public.** Set it to **Private** under
  Settings → Network & internet → Wi‑Fi → your network's properties.
- **The tablet is on another network**, such as a guest Wi‑Fi or mobile data.
- **The address changed.** Look at the start page again.

**From any network.** Install [Tailscale](https://tailscale.com) on both devices,
sign in to the same account, and run this once on the computer:

```bash
tailscale serve --bg --https=8443 http://127.0.0.1:8000
```

The start page then shows an `https://` address that never changes, is reachable
only by your own devices, and can be installed to the home screen for offline
reading. It works without **Allow tablets** too. Turn it off with
`tailscale serve --https=8443 off`. Do not use `tailscale funnel`: that publishes
the app to the whole internet.

## Building the launcher and the icons

Both are optional — everything runs from source without them.

```bash
python frontend/scripts/make-icons.py   # icon.svg -> PNGs + icon.ico
pip install pyinstaller
python build-exe.py                     # -> paper.exe (~7.6 MB)
```

`paper.exe` only contains `launcher.py`, which is stdlib-only and readable in
full. It is not a frozen copy of the app: bundling PyMuPDF and onnxruntime
would be hundreds of megabytes and break on the native libraries they carry.
The launcher sets up and starts the real thing instead.

Two things to know before distributing it: PyInstaller binaries are a frequent
antivirus false positive, and an unsigned one will show a SmartScreen warning
on first run. Both are normal for unsigned open-source tools; neither is
something the code can fix.

## Requirements

For setting up by hand. `start.bat` / `start.sh` download Python for you; Node.js
you install yourself, unless you use a release zip.

| Thing | Version | Notes |
|---|---|---|
| Python | 3.10 – 3.12 | pdf2zh 1.9.11 needs 3.10 or newer and does not support 3.13+ |
| Node.js | 20+ | to build the interface; not needed with a release zip |
| DeepL API key | — | the free tier reports a 1,000,000 character/month limit |

The **first translation downloads a layout-detection model** (DocLayout-YOLO, ~50MB).
That run is slow; later ones are not.

## Setup

### 1. Backend

```bash
cd backend
python -m venv .venv

# Windows PowerShell
.venv\Scripts\Activate.ps1
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
```

### 2. Add your DeepL key

**The app asks for this on first run** — start it (step 3 onwards), and a setup
screen walks you through getting a key and saves it for you. The key is checked
against DeepL before being stored, so a typo is caught immediately.

To set it by hand instead:

```bash
cd backend
cp .env.example .env          # PowerShell: Copy-Item .env.example .env
```

Open `.env` and set your key:

```
DEEPL_API_KEY=xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx:fx
```

Get one at [deepl.com/pro-api](https://www.deepl.com/pro-api). Free-tier keys end in
`:fx` — pdf2zh detects that and routes to `api-free.deepl.com` for you.

`.env` is gitignored. **Never commit a real key.**

The setup screen only accepts requests from the machine running the app: there is
no login here, so an endpoint that writes a credential must not be reachable over
the network. If you host this for other people, set the key in `.env` yourself.

### 2a. Using Claude (Anthropic) instead of DeepL

The drop screen has an engine picker. Selecting **Claude** shows an Anthropic API
key field. That key is:

- kept **only in that browser tab** by default (`sessionStorage`), and gone
  when you close it. Tick **Remember the key on this device** to keep it in
  `localStorage` instead — unencrypted, so anyone who can use that browser
  profile could read it; leave it unticked on shared devices
- sent to your own server with each translation, used for that request only,
  and **never written to disk or logged** there
- accepted per-upload, so different users on a shared machine can each supply
  their own key

With Claude selected and no key available (none typed, none in `.env`), the
upload is stopped before the PDF is sent, and the key field is highlighted.

Get a key at [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys).
Keys start with `sk-ant-`.

**Server-side fallback** — if you prefer to set a shared key once:

```bash
# backend/.env
ANTHROPIC_API_KEY=sk-ant-api03-…
CLAUDE_MODEL=claude-haiku-5-5    # default; any Anthropic model id works
ENGINE=claude                    # default for API calls that name no engine
```

Restart uvicorn after editing `.env`. A browser-supplied key always takes
precedence over the server-side one — a user can override the default at any
time.

**What Claude does that DeepL does not:**

- Extracts a terminology table (up to 30 source→target pairs) and a brief paper
  summary from the first ~12 000 characters of the document; both are injected
  into the system prompt so every paragraph benefits from document-level context.
  This extraction is cached by file hash, so a re-upload of the same paper (e.g.
  for a second language) does not call the API twice.
- Uses Anthropic prompt caching (`cache_control: {"type": "ephemeral"}`) on the
  system prompt. All paragraphs in one document share that cached prefix, which
  cuts both latency and cost for long papers.
- Retries 429 / 529 responses with exponential backoff (up to 6 attempts, capped
  at a global concurrency of 3 simultaneous requests).

**Model choice** — `claude-haiku-5-5` is the default: fast and cheap for
translation-heavy workloads. Switch to `claude-sonnet-4-6` or similar for
higher quality at higher cost.

**Formula and citation preservation** — the system prompt instructs Claude to
keep `{{v0}}`, `{{v1}}`, … placeholders and `[1]`, `[2]`, … citation markers
exactly as they appear in the source. The test suite includes a dedicated test
for this (`test_placeholder_preservation`).

### 3. Frontend

```bash
cd frontend
npm install
```

## Running

Two terminals.

**Terminal 1 — backend** (http://localhost:8000):

```bash
cd backend
.venv\Scripts\Activate.ps1     # or: source .venv/bin/activate
uvicorn app.main:app --reload
```

**Terminal 2 — frontend** (http://localhost:5173):

```bash
cd frontend
npm run dev
```

Open **http://localhost:5173** and drop a PDF onto the page.

Check the backend is healthy and sees your key:

```bash
curl http://localhost:8000/api/health
# {"status":"ok","engine":"deepl","target":"zh-TW","deeplConfigured":true,...}
```

## Running with Docker

> **Not yet tested.** The Dockerfile and `docker-compose.yml` have been
> reviewed but never built or run on a machine with Docker installed. If they
> fail for you, please open an issue.

**Most people should use `start.bat` / `start.sh` instead** — it needs no admin
rights, no reboot and no 2GB download, and it gets you to the same place. This
section is for people who already run Docker and would rather keep this in a
container.

```bash
cp backend/.env.example backend/.env    # then put your key(s) in it
docker compose up -d
```

Open **http://localhost:8000**. One container serves both the API and the
built frontend, so there is a single port and no reverse proxy.

Two things differ from the manual setup:

- **The key comes from the environment**, not the first-run screen. A key typed
  into the browser would be written inside the image and lost on the next
  rebuild, so the setup screen shows the `.env` route instead.
- **Translated papers live in a named volume** (`papers`), not in
  `backend/storage`. That is what lets you rebuild the image without paying
  DeepL for the same documents again. `docker compose down -v` deletes them.

## How it works

There are **two pipelines**, because they need different things from the same PDF.

```
Browser (Vite/React, :5173)
   │  drag-drop PDF → POST /api/translate  → { jobId }
   │  poll GET /api/jobs/{jobId}           → { status, progress, stage }
   ▼
FastAPI (:8000)              ← DeepL key lives here, never sent to the browser
   │
   ├─ 1. pdf2zh  → {name}-mono.pdf + {name}-dual.pdf      (the downloads)
   │
   └─ 2. reader  → PyMuPDF pulls paragraphs + bounding boxes from the
                   ORIGINAL pdf, DeepL translates each one, and the
                   paragraph → translation mapping is kept
   ▼
Reader: pdf.js renders the original (left) · HTML translations (right)
        click either side → both highlight
```

**Why the second pipeline exists.** pdf2zh is PDF-in/PDF-out: its `dual.pdf` is a
flattened document, and the link between an English paragraph and its Chinese
counterpart is thrown away in the process. The interactive reader needs exactly
that link, so it is rebuilt independently. pdf2zh still produces the two
downloadable PDFs — that part is unchanged.

**The cost**: each paper is translated twice (once by pdf2zh, once for the
reader), so it uses roughly double the DeepL characters. Against the free tier's
1,000,000 characters a month that is rarely a problem; a full paper runs ~40k.

**Granularity is the paragraph, not the sentence.** DeepL frequently merges or
splits sentences, so sentence-level alignment cannot be recovered reliably from
its output. Paragraph alignment is exact: one paragraph in, one translation
back.

Uploads and outputs are written under `backend/storage/` (gitignored).

### API

| Endpoint | Purpose |
|---|---|
| `POST /api/translate` | multipart `file` (+ `source`, `target`, `engine`, `anthropic_key`) → `{ jobId, reused }` |
| `GET /api/jobs/{jobId}` | `{ status, progress, stage, files }` |
| `GET /api/jobs/{jobId}/blocks` | reader data: pages → paragraphs with `bbox`, `source`, `target`, `words` |
| `GET/PUT /api/jobs/{jobId}/annotations` | freehand strokes for both panes |
| `POST /api/jobs/{jobId}/word` | `{ word, context }` → context-aware gloss |
| `GET /api/jobs/{jobId}/thumb` | first page of the original as PNG (cached) |
| `PATCH /api/jobs/{jobId}` | `{ title }` → rename |
| `DELETE /api/jobs/{jobId}` | delete a paper and all its files |
| `POST /api/jobs/{jobId}/cancel` | really stop a running job |
| `POST /api/detect` | guess an upload's language before translating it |
| `GET /api/storage` | disk usage, including invisible leftovers |
| `POST /api/storage/purge` | delete those leftovers |
| `GET /api/library` | papers already translated |
| `GET /api/files/{jobId}/{mono\|dual\|source\|annotated}` | result PDFs, the original upload, or the original with your ink burned in |
| `GET /api/health` | config + key status |

## Nothing is translated twice

Every upload is hashed (sha256). If the same bytes were already translated into
the same target language, the finished job is reused and **DeepL is not called at
all** — verified: a repeat upload costs 0 characters. Finished jobs are written
to `backend/storage/<id>/` as `job.json` (metadata), `blocks.json` (reader data)
and `annotations.json` (your marks), and are reloaded on startup, so this holds
across restarts. Past papers appear on the drop screen; opening one is free.

Only *finished* jobs are saved — a failed run leaves nothing to reuse, and its
directory is deleted rather than left on disk.

Three further protections, each added after measuring the loss:

- **Cancel really cancels.** It used to reset the screen only: the worker kept
  translating and kept being billed. It now stops in about three seconds
  (measured: 25 characters after cancelling, versus the remaining eight pages).
  pdf2zh signals this with `asyncio.CancelledError`, which does **not** derive
  from `Exception` — a plain `except Exception` missed it and left jobs stuck
  at "running" for ever, so the job runner catches `BaseException`.
- **Rate limits are retried** with exponential backoff (2s → 32s). DeepL's free
  tier refuses requests readily. When it refuses for good, the paragraphs
  already paid for are kept and the rest shown untranslated, with a warning —
  previously one refusal discarded the entire part-bought translation.
- **The document's language is checked first.** A Chinese paper with English →
  Chinese selected is billed in full and comes back unchanged; detection costs
  about 250 characters against a paper's forty thousand. It warns rather than
  blocks, because detection can misread mixed-script papers.
- **The word cache survives restarts.** Its key once used Python's `hash()` of
  the paragraph, which is randomised per process, so every restart made the
  whole cache unreachable and each gloss was bought again — 669 stored entries
  covered only 259 distinct words, with "and" held twenty times over. The key is
  now a SHA-1 digest; measured after the fix, a repeat lookup across a restart
  costs 0 characters. Entries in the old format are discarded on load.

The library shows each paper as a card with a thumbnail of the original's first
page (rendered by PyMuPDF and cached as `thumb.png`, so a grid of cards does not
mean parsing every PDF in the browser). A card carries an editable title over
the real filename — renaming must never hide which file it actually is — plus a
⋮ menu to rename or delete, a keyword search, and A–Z / date sorting.

`job.json` stores file names and language ids under **separate** keys
(`source_file` vs `source_lang`). They once collided on `source`: the dict held
both, the later entry won, and the source language came back off disk as
`paper.pdf` — so `find_reusable()` never matched a restored job and every
re-upload was billed again. Old files are still read, and their language ids are
normalised (`zh-TW` → `zh-hant`) so legacy jobs match new ones.

## Languages

Pick the original and translation language per upload. The menu lives in
`backend/app/languages.py` and is served over `/api/languages`, so DeepL's code
quirks are defined exactly once:

- `EN` is a valid **source** but not a valid **target** (must be `EN-US`/`EN-GB`).
- `PT` likewise — the target must be `PT-BR`/`PT-PT`.
- **`ZH` as a target means Simplified.** Traditional is `ZH-HANT`.
- `ZH` is the only Chinese *source* code; it does not distinguish script.

The 16 offered languages were chosen from a round-trip probe of all 106 DeepL
target languages on terminology-heavy academic prose: these preserved the
terminology, and all are left-to-right, which is what pdf2zh's layout rebuilding
can handle. Right-to-left targets (Arabic, Hebrew) translate well but are not
offered because the PDF output is unreliable.

Uploads of a paper that is **still being translated** join that run rather than
starting a second one — a double-click or a second tab used to pay DeepL twice
for identical work (measured: 662 characters instead of ~1,320).

**Same language in and out costs nothing.** Choosing e.g. English → English
skips both pdf2zh and DeepL: the reader just extracts paragraphs and lays the
document out (verified: 0 characters billed, ~1 second). The translation
downloads are hidden in that mode, because there is no translation.

## Interface language

The UI ships in all 16 languages and follows `navigator.language` by default
(an American browser gets English, a Japanese one gets Japanese), with a manual
override in the header that persists. `zh-TW`/`zh-Hant-HK` map to Traditional
and `zh-CN`/`zh-SG` to Simplified; anything unsupported falls back to English.

`src/i18n/locales/en.json` is the source of truth. The other 15 are generated:

```bash
cd frontend
node scripts/gen-locales.mjs           # fill in missing keys only
node scripts/gen-locales.mjs --force   # retranslate everything
```

The script reads the DeepL key from `backend/.env`, sends each string with a
usage note from `notes.json` as DeepL `context` (unbilled) so short labels are
not translated blind, and protects `{placeholders}` with `ignore_tags`. Output
is committed, so **building the app needs no key and makes no network calls**.

It also un-escapes XML entities on the way back. `tag_handling: 'xml'` makes
DeepL escape ampersands, and these strings are rendered as text — the German
tagline shipped reading "Drag &amp;amp; Drop" until this was added.

Code outside React (the API client) translates through `translate()` from
`src/i18n`, which the provider keeps pointed at the active locale. Without it
the message a new user is most likely to see — "the backend is not running" —
stayed English in an otherwise localised app.

**Existing values are never overwritten** without `--force` — hand-corrections
survive regeneration. They are needed: machine translation of UI microcopy is
unreliable, and the generated files had real errors (`Pen` → 鋼筆, a *fountain
pen*; `Original` → 原始, an adjective). The zh-hant catalogue has been corrected
by hand; the other 14 are machine output and may contain similar mistakes —
corrections welcome.

Relative timestamps deliberately do **not** live in the catalogue. They use
`Intl.RelativeTimeFormat`, because translating "{n} minutes ago" produced
broken output (German came back with the number twice).

## Reader features

- **Paragraph linking** — click either side; the counterpart highlights and
  scrolls into view.
- **Word hover** — hovering an English word glosses it using its paragraph as
  DeepL `context`, so `leaves` in "the matrix leaves cells anchored" comes back
  as 使, not 葉子. DeepL does not bill for context characters (verified: a
  145-character context cost 6 characters — the word only), and every lookup is
  cached in `storage/word-cache.json`, so repeats are free. The translation pane
  follows along: the matching paragraph lights up and the gloss is marked inside
  it *when it appears verbatim*. There is no word-level alignment to lean on —
  DeepL returns a paragraph, not a word map — so a rephrased sentence shows the
  paragraph without an inner mark rather than guessing.
- **Undo/redo** — toolbar buttons and Ctrl+Z / Ctrl+Shift+Z, 50 steps deep.
- **Custom palette** — `+` opens the OS colour picker; 編輯 reveals a × on each
  swatch to remove it. The palette lives in `localStorage` (it's a preference,
  not part of a job) and can never be emptied to zero colours.
- **Annotation** — pen / highlighter / eraser, saved automatically. **On the
  original only.** The translation is reflowing HTML and freehand ink is fixed
  coordinates, so anything that rewraps the text strands the marks: resizing the
  split was measured moving paragraphs by tens of thousands of pixels. Ink there
  could not be exported either, since a flowing pane has no page to burn it
  into. Marking a translation properly means anchoring to the text (select and
  highlight words), which survives reflow; until that exists the pane stays
  read-only rather than offering marks that quietly wander off.
  Strokes are stored in **PDF points**, so they stay put at any zoom and can be
  burned into a real PDF (`下載原文+標註`) as proper ink annotations. Saving is
  debounced, with a flush when you leave the reader or close the tab — the
  debounce alone discarded a stroke drawn in the last 600ms before navigating
  away.
- **Resizable split** — drag the divider between the panes (double-click to
  recentre); the ratio is remembered across papers.
- **Light and dark** — **Appearance** follows the system, or pins light or dark.
  The PDF page itself stays white in both, so highlights keep their colours.
- **Offline reading** — **Download for offline** in the reader keeps that paper
  in the browser. With the server stopped it still opens, words looked up
  before still gloss, and new marks wait on the device until the server is back.
  The browser's install button turns the app into its own window. Both need a
  secure page — `http://localhost` counts; a plain-HTTP network address does not.

## Notes and limitations

- **Digital-text PDFs work best.** pdf2zh's OCR path for scanned documents is weak.
- `dual.pdf` is a layout-preserving bilingual PDF — it is *not* an interactive
  sentence-linked reader (that's a later phase).
- In-flight jobs are still in memory: restarting mid-translation loses that run
  (finished ones survive — see above).
- Directories left behind by crashes or by pre-metadata versions are reported on
  the drop screen with a one-click clean-up, since the library cannot otherwise
  show or remove them.
- **Papers are never pruned automatically** — roughly 4MB each, so a hundred
  papers is about 400MB. Past 50MB the drop screen shows the running total;
  delete papers you have finished with from the ⋮ menu.
- CORS lists every verb the API uses. It once allowed only GET and POST, so a
  browser talking to the backend directly — anything but the Vite dev proxy,
  including a built `dist/` served statically — had rename, delete and saving
  marks rejected at preflight with a 400.
- **Reader memory is bounded by the window, not the document.** Page canvases
  mount only near the viewport. Measured: a 16-page paper held 63.9MB of canvas
  before, ~1MB after, and the figure no longer grows with the page count.
- **JSON responses are gzipped, PDFs and thumbnails are not.** The reader
  payload is repetitive text and compresses well — 275KB to 73KB on a 16-page
  paper. PDFs are already compressed, and gzipping one trimmed 14% while taking
  4.4x as long to serve (21ms to 92ms), so those routes opt out.
- The reader payload is ~77% per-word boxes, needed only for hover glossing.
  Gzip brings the whole thing under 75KB, so splitting it out has not been worth
  the extra request.
- **Traditional Chinese is requested as `zh-Hant`.** `TARGET=zh-TW` in `.env` is
  translated to DeepL's `zh-Hant` in `app/translate.py`. Do not "simplify" this to
  a bare `zh` — pdf2zh maps `zh` to `zh-Hans` and you would silently get
  **Simplified** Chinese.
- Copying text out of the translated PDFs can yield
  [CJK Compatibility Ideographs](https://en.wikipedia.org/wiki/CJK_Compatibility_Ideographs)
  for a few characters (`力` extracts as U+F98A rather than U+529B). The pages
  render correctly; only text extraction and search are affected. This comes from
  the embedded Source Han font upstream. Normalise with `unicodedata.normalize("NFKC", text)`
  if you post-process the output.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `deeplConfigured: false` | `DEEPL_API_KEY` missing from `backend/.env`; restart uvicorn after editing |
| `403` / auth errors from DeepL | Wrong key, or a free key (`:fx`) used against the Pro endpoint |
| "Claude rejected the API key" | Key must start with `sk-ant-`; check it in the engine picker or `.env` |
| "Claude account has insufficient credits" | Add credits at [console.anthropic.com](https://console.anthropic.com/) |
| "Claude is currently overloaded" | The request was retried 6 times and still 529'd; try again in a few minutes |
| First run hangs at "Analysing layout" | It's fetching the DocLayout-YOLO model; let it finish |
| Frontend shows "Could not reach the backend" | uvicorn isn't running on port 8000 |
| `pip install` fails on Python 3.13+, or on 3.9 and older | Use Python 3.10, 3.11 or 3.12 |
| `module 'deepl' has no attribute 'Translator'` when saving the key | v0.1.0 installed deepl 2.x, which removed it. Use v0.1.1 or newer. |
| `UnicodeDecodeError: 'cp950' codec…` (or `cp932`, `cp936`, `cp949`) during `pip install` | v0.1.0 on a Chinese, Japanese or Korean Windows. Use v0.1.1 or newer. |
| `CERTIFICATE_VERIFY_FAILED` while installing | Antivirus that inspects HTTPS (Kaspersky, for example) re-signs downloads, and older pips do not trust it. `paper.exe` handles this by also trusting the certificates Windows trusts. Do not work around it with `--trusted-host`, which turns verification off. |
| `ImportError: DLL load failed while importing jiter` | Windows Application Control blocked that file. Run `start.bat` or `paper.exe` from v0.1.1 or newer, which pins a version that loaded where 0.19.0 was blocked. |
| `ImportError: cannot import name 'TextTranslateRequest'` | You installed `pdf2zh` without the pins. pdf2zh imports this from the Tencent SDK at import time; version 3.1.129 removed it. Install via `pip install -r requirements.txt`, which pins `tencentcloud-sdk-python-tmt==3.1.121`. |
| Reader's left pane is a blank white page | pdf.js could not load its font data. Re-run `npm install` (or `node scripts/copy-pdfjs-assets.mjs`) to populate `frontend/public/pdfjs/`. Without `standard_fonts/`, PDFs that don't embed the base-14 fonts render with no text at all. |
| Output PDF is Simplified, not Traditional | `TARGET` must map to `zh-Hant` — see Notes above |

---

## License

**AGPL-3.0-or-later.** See [LICENSE](LICENSE).

This project depends on AGPL-3.0 components, so it must itself be AGPL-3.0:

| Dependency | License | Upstream |
|---|---|---|
| [pdf2zh / PDFMathTranslate](https://github.com/Byaidu/PDFMathTranslate) | AGPL-3.0 | © Byaidu and contributors |
| [PyMuPDF](https://github.com/pymupdf/PyMuPDF) (MuPDF binding) | AGPL-3.0 | © Artifex Software, Inc. |
| [DocLayout-YOLO](https://github.com/opendatalab/DocLayout-YOLO) | AGPL-3.0 | © OpenDataLab |
| [pdf.js](https://github.com/mozilla/pdf.js) (`pdfjs-dist`, reader) | Apache-2.0 | © Mozilla Foundation |

Apache-2.0 is one-way compatible with AGPL-3.0, so bundling pdf.js is fine; the
combined work remains AGPL-3.0.

Upstream copyright and license notices are retained. Any modifications made to
pdf2zh or PyMuPDF must also be published under the AGPL.

**AGPL §13 (network use).** If you deploy this where other people can use it over a
network, you must offer those users the complete corresponding source. The app
footer carries a "Source code" link for exactly this reason — **repoint it at your
own fork's URL if you deploy a modified version.**

PyMuPDF is dual-licensed and a commercial license can be bought from Artifex, but
pdf2zh is community AGPL with no commercial option — so building on pdf2zh means
AGPL is mandatory. A closed-source or proprietary SaaS build of this project is not
possible without replacing both components.

## Disclaimer

You are responsible for ensuring you have the right to translate any document you
upload, and for complying with the terms of service of the translation engine you
configure (DeepL). Machine translation of academic text can contain errors —
check the output before relying on it.
