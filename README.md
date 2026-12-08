# Dok-uments — PDF & image toolkit

Dok-uments is a local-first, iLovePDF-style web app for working with PDFs and images. It imports PDFs, images and Office documents, then merges, splits, converts, compresses, edits and secures them. Everything runs on your own machine: the heavy lifting is done by locally installed engines (Poppler, ImageMagick, headless Chromium) behind a **Python/FastAPI** API and a React interface.

![Home](docs/home.png)

## Highlights

- **40 tools** across organize, optimize, convert, edit, security and image categories — in French and English.
- **Python backend**: FastAPI routes, a thread-pool job queue, and native libraries for the heavy work (`pypdf`, `pdfplumber`, `reportlab`, Pillow, `python-docx`, `openpyxl`, `python-pptx`, `mammoth`, `markdown-it-py`).
- **Real PDF engines**: Poppler for rendering and text extraction, `pypdf` for structural edits and AES encryption, MuPDF (`mutool`) for compression, Chromium for HTML/Office printing.
- **Real image engine**: Pillow for speed, ImageMagick for ICO/HEIC/BMP/SVG/GIF and other exotic formats.
- **Batch friendly**: multi-file uploads, drag-and-drop reordering, ZIP outputs, automatic cleanup.
- **Local by default**: files land in a temporary folder and are deleted after a few hours; nothing is uploaded to a third-party service.
- **Honest about limits**: tools whose dependency is missing are disabled in the UI with an install hint (`npm run doctor`).

## Requirements

| Dependency | Why | Install |
| --- | --- | --- |
| Python ≥ 3.12 | API + document conversion | [python.org](https://www.python.org/downloads/) |
| Node.js ≥ 20.11 | React UI build only (not needed in the container) | [nodejs.org](https://nodejs.org) |
| Poppler | PDF rendering, previews, PDF→text/HTML | `winget install oschwartz10612.Poppler` (macOS: `brew install poppler`, Debian: `apt install poppler-utils`) |
| ImageMagick | ICO, HEIC, BMP, SVG, animated GIF | `winget install ImageMagick.ImageMagick` (macOS: `brew install imagemagick`) |
| Chromium/Edge/Chrome | Office → PDF, HTML → PDF, Markdown → PDF | Usually already installed on Windows/macOS |
| MuPDF (`mutool`) | Strong PDF compression | `apt install mupdf-tools` (included in the Docker image) |
| Tesseract (optional) | OCR | `winget install UB-Mannheim.TesseractOCR` |
| Pillow | Image conversion (installed by pip) | `pip install -r requirements.txt` |

`npm run doctor` prints what was found, the paths used and whether each binary actually runs.

## Getting started

```bash
python -m venv .venv
source .venv/bin/activate        # Windows: .venv\Scripts\activate
python -m pip install -r requirements.txt

npm install
npm run build                    # generates shared/catalog.json + dist/
npm run doctor                   # optional: verify Poppler / ImageMagick / Chromium
npm run dev                      # API on http://127.0.0.1:8787, UI on http://localhost:5173
```

The Vite dev server proxies `/api` to the Python process, so both must be running (the `dev` script starts them together). On Windows you can also double-click `start.bat`: it creates `.venv`, installs the requirements, builds the UI, opens the browser and starts the server.

For a single-process production build:

```bash
npm run build       # client → dist/, catalog → shared/catalog.json
npm start           # Python serves API + built UI on http://127.0.0.1:8787
```

### Docker

The image runs **Python 3.12** with Poppler, ImageMagick, MuPDF, Chromium, Tesseract and the React build. Node is only used in the builder stage. The runtime is a non-root user with a read-only root filesystem and exposes `GET /healthz` for the healthcheck.

```bash
docker compose up --build        # http://localhost:4200
docker build -t dok-uments:1.0.0 --build-arg VERSION=1.0.0 .
docker run --rm -p 4200:8080 dok-uments:1.0.0
```

Inside the container the app listens on **8080**; it is published as **4200** (the infrastructure convention). Deployment to Proxmox (LXC, Cloudflare tunnel, Nginx Proxy Manager, `auto_deploy.sh`, rollback, troubleshooting) is documented in [DEPLOY.md](DEPLOY.md).

```bash
# full deployment: build, test, docker save, scp/pct push, compose up + health gate
sh auto_deploy.sh --lxc <LXC_ID> --tag 1.0.0

# probes used by Docker/NPM/Cloudflare
curl -fsS http://127.0.0.1:4200/healthz          # ok
curl -fsS http://127.0.0.1:4200/api/health       # {"ok":true,...,"version":"1.0.0"}
```

Environment variables (all optional):

| Variable | Default | Purpose |
| --- | --- | --- |
| `DOKUMENTS_PORT` | `8787` | API and production UI port |
| `DOKUMENTS_HOST` | `127.0.0.1` | Bind address |
| `DOKUMENTS_DATA_DIR` | `./.data` | Uploads, results and thumbnail cache |
| `DOKUMENTS_RETENTION_MS` | `10800000` (3 h) | How long uploads/results are kept |
| `DOKUMENTS_MAX_FILE_BYTES` | `262144000` (250 MB) | Per-file upload limit |
| `DOKUMENTS_POPPLER_DIR` | auto | Directory containing `pdftoppm`, … |
| `DOKUMENTS_CHROME` | auto | Explicit Chromium/Edge/Chrome executable |
| `DOKUMENTS_TESSERACT` | auto | Explicit Tesseract executable |
| `DOKUMENTS_CHROME_NO_SANDBOX` | off | Add `--no-sandbox` (the image enables it) |
| `DOKUMENTS_ALLOW_PRIVATE_URLS` | off | Allow HTML→PDF to fetch localhost/private URLs |

## Tool map

| Category | Tools |
| --- | --- |
| **Organize** | Merge, Split (ranges / one per page / chunks), Organize (drag & rotate pages), Extract pages, Rotate, Crop (manual + auto-trim), N-up imposition, Compare two PDFs |
| **Optimize** | Compress (extreme / recommended / light), Repair, OCR (Tesseract) |
| **Convert from PDF** | Word (DOCX), Excel (XLSX), PowerPoint (PPTX), JPG, PNG, WEBP, Markdown, HTML, plain text |
| **Convert to PDF** | Word/DOCX, Excel/XLSX/CSV, PowerPoint/PPTX, HTML (URL, pasted code or file), Markdown, images |
| **Edit** | Add text/images/shapes/highlights/lines, Signature (draw, type, upload), Watermark (text or logo), Page numbers, Redact |
| **Security** | Protect (AES-256 + permissions), Unlock with password |
| **Images** | Convert between PNG, JPG/JPEG, WEBP, AVIF, ICO, TIFF, GIF, BMP and PDF; Compress by quality or target size; Resize; Crop; Rotate/flip; Watermark; Favicon generator |

Every tool page has a right-hand options panel. Options are declarative (`shared/catalog.ts`), so the same definitions drive the UI form; `shared/catalog.json` is generated from it for the Python validation layer (`npm run catalog:json`).

| Organize board | Editor |
| --- | --- |
| ![Organize](docs/tool-organize.png) | ![Editor](docs/tool-editor.png) |

## How it works

```
client/ (React 19 + Vite + Tailwind 4)
  pages/Home.tsx           catalog, search, categories
  pages/ToolPage.tsx       tool shell + dispatch on tool.ui
  components/ToolRunner    generic upload → options → job → result flow
  pages/PageBoard.tsx      drag & rotate page board
  pages/Editor.tsx         canvas-like PDF editor (text, images, shapes)
  pages/Signature.tsx      signature studio + placement preview
  pages/Compare.tsx        two-slot comparison runner

api/
  main.py                  FastAPI routes (upload, tools, jobs, thumbnails, SPA)
  jobs.py                  thread-pool queue (2 concurrent jobs) + progress
  caps.py                  binary discovery (PATH, winget, common install dirs)
  render.py                Poppler wrapper (pdftoppm, pdfinfo, pdftotext)
  layout.py                pdfplumber text layout → lines → blocks → tables
  pdf_ops.py               merge/split/organize/rotate/crop/N-up/compress/repair
  pdf_convert.py           PDF → Word/Excel/PPTX/Markdown/HTML/images
  pdf_edit.py              edit/sign/watermark/page numbers/redact overlays
  pdf_security.py          AES-256 protect + unlock
  office_to_pdf.py         DOCX/XLSX/PPTX/Markdown/HTML/images → PDF
  imaging.py               Pillow + ImageMagick conversion pipeline
  images.py                image tools + favicon
  compare.py, ocr.py       visual diff and Tesseract OCR
  htmlpdf.py               headless Chromium printing + @page sizing
  store.py                 uploads/results registry + TTL sweeper

shared/catalog.ts          the single source of truth for tools and options
shared/catalog.json        generated copy used by the Python server

requirements.txt           pinned Python dependencies
Dockerfile                 multi-stage image: React build, then Python runtime
docker-compose.yml         local build (http://localhost:4200)
deploy/                    production compose, LXC scripts, NPM advanced config
auto_deploy.sh             build → test → docker save → scp/pct push → deploy
DEPLOY.md                  Proxmox / Cloudflare / Nginx Proxy Manager runbook
```

A conversion request goes: `POST /api/upload` → file ids → `POST /api/tools/:id` → job id → `GET /api/jobs/:id` (polled) → download link. Handlers run in a `ThreadPoolExecutor`; outputs are written to `.data/results/<jobId>` and served with a `Content-Disposition` filename. Both uploads and results expire after `DOKUMENTS_RETENTION_MS`.

Thumbnails are rendered on demand (`/api/files/:id/thumb?page=1&width=420`) and cached under `.data/cache`.

## Tests

```bash
npm test            # 10 Python unit tests: page ranges + catalog/registry invariants
npm run fixtures    # generate the PDF/image fixtures in tests/fixtures
npm run smoke       # 52 end-to-end checks of every tool against a running API
npm run selftest    # engines + a real PDF→JPG / ICO / HTML→PDF conversion
```

`npm run smoke` requires the API to be running (`npm run dev:api` or `npm start`). It uploads the fixtures, runs all 52 checks (including a protect → unlock round-trip, previews, and every image format) and fails if an output is malformed.

A browser-driven pass verifies the interactive screens (home, merge, organize board, editor, signature, compare) with a real local Edge/Chrome:

```bash
npm run dev          # in another terminal
npm run test:ui      # 9 checks, also refreshes the screenshots in docs/
npm run smoke:extra  # compare overlay, PDF→image, nested image PDFs, N-up…
```

It also refreshes the screenshots in `docs/`.

## Limitations (by design, for now)

- **PDF→Word/Excel/Markdown/HTML are reconstructions**, not pixel-perfect conversions: text is regrouped into paragraphs and tables using geometry heuristics. Fonts fall back to Calibri in DOCX.
- **Compression** uses MuPDF (`mutool clean`) for structural cleanup, duplicate-object removal, stream compression and embedded-image re-encoding; text stays selectable. The extreme level downsamples images. Pages that are already optimised may still show little gain.
- **Protect/Unlock** use `pypdf` AES-256/RC4 support; exotic DRM is out of scope.
- **Signature** produces a visual stamp, not a cryptographic certificate.
- **OCR** needs Tesseract; the tool is disabled otherwise.
- **Compare** reports pixel differences at a chosen resolution; it is not a semantic diff.
- **PDF/A** conversion is not included (requires Ghostscript).

## Project conventions

- **Python 3.12+** for the server; **TypeScript/React** for the UI. `npm run build` is the only Node step needed in production.
- Engines never interpolate user input into shell strings: subprocesses receive argument arrays only.
- Every tool handler receives a `ToolContext` (files, options, extras, work directory, progress callback) and returns named `ToolOutput`s; the job runner bundles multiple outputs into a ZIP automatically.
- Long-running sync handlers execute in a bounded thread pool; jobs are in-memory and cancel on restart (files/results survive on the `/data` volume).
- French is the default UI language; the header switch toggles English (stored in `localStorage`).

## License

Private project — use it, fork it, adapt it.
