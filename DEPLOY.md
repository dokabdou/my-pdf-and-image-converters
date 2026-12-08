# Dok-uments — Docker deployment (Proxmox · Cloudflare · Nginx Proxy Manager)

Dok-uments ships as a single Linux image that serves the API and the built React UI on
**port 8080 inside the container**, published as **4200 on the LXC** — the
convention used by the other applications on this infrastructure. The public
path is Cloudflare Tunnel → Nginx Proxy Manager → `10.10.10.<LXC_ID>:4200`.

```
Cloudflare (tunnel Proxmox-Server)
  └─ https://<subdomain>.abdoudiallo.fr   →  http://10.10.10.7:80 (NPM)
       └─ Proxy Host <subdomain> → 10.10.10.<LXC_ID>:4200
            └─ LXC <LXC_ID>  docker compose: "${APP_PORT:-4200}:8080"
                 └─ dok-uments:<tag>  (Python/FastAPI + Poppler + ImageMagick + Chromium + Tesseract)
```

The image is stateless apart from the `/data` volume (uploads, results,
thumbnails, temporary render files). Jobs live in memory: restarting the
container cancels running conversions, but finished files on the volume stay
until the retention delay expires.

## 1. What the image contains

| Component | Purpose |
| --- | --- |
| Python 3.12 (Debian slim) + FastAPI/Uvicorn | API, job queue and static UI |
| Poppler (`pdftoppm`, `pdftohtml`, `pdftotext`, `pdfinfo`) | PDF rendering, previews, PDF→text/HTML, Office conversions |
| ImageMagick 6/7 (`magick`/`convert`) | ICO, BMP, SVG, TIFF, GIF and exotic inputs |
| Pillow | Resize, compress, crop, AVIF/WEBP/ICO |
| Chromium (headless) | Word/Excel/PowerPoint/HTML/Markdown → PDF |
| MuPDF (`mutool`) | PDF compression, duplicate cleanup, image re-encoding |
| Tesseract + `fra`/`eng` | OCR tool |
| antiword / unrtf | Legacy `.doc` / `.rtf` text import |
| Liberation + DejaVu fonts | Document and signature rendering |

The image is roughly **1.59 GB** (Chromium, fonts and Tesseract dominate);
`docker save` writes a ~425 MB archive. Allow **2 vCPU / 2 GB RAM / 6 GB disk**
for the LXC; conversions are CPU-bound and the app runs two jobs at a time by
default.

Both stages are build gates: the Node stage exports the catalog and builds the
React UI, the Python stage runs `scripts/selftest.py --require-chrome` (creates a
PDF, renders it, builds an ICO and prints HTML to PDF) before the image is
finalised. A broken image does not build.

## 2. One-time infrastructure

1. **LXC** — clone the Template container, give it a hostname, resources and the
   `10.10.10.<LXC_ID>/24` address, with Docker inside (`nesting=1,keyctl=1`).
2. **Cloudflare** — Zero Trust → Networks → Tunnels → `Proxmox-Server` → Add
   route → Published application:
   - Subdomain: `<subdomain>`
   - Domain: `abdoudiallo.fr`
   - Service URL: `http://10.10.10.7:80` (same as every other route)
3. **Nginx Proxy Manager** (`10.10.10.7:81`, via SSH tunnel):
   - Domain: `<subdomain>.abdoudiallo.fr`
   - Scheme `http`, Forward Host `10.10.10.<LXC_ID>`, Forward Port `4200`
   - Block Common Exploits **on**, Websockets Support **off**
   - **Advanced** tab: paste [`deploy/nginx/advanced.conf`](deploy/nginx/advanced.conf)
     (or at least `client_max_body_size 300m;` and the long proxy timeouts)
   - **SSL** tab: Request a new certificate (Let's Encrypt), Force SSL, HTTP/2

## 3. Deploy or update

From the project root, on Windows (cmder/cmd/PowerShell/Git Bash):

```bash
sh auto_deploy.sh --lxc <LXC_ID> --tag 1.0.0
sh auto_deploy.sh --check                 # docker + SSH only
sh auto_deploy.sh --lxc <LXC_ID> --tag 1.0.1
sh auto_deploy.sh --lxc <LXC_ID> --port 8095   # if 4200 is taken in that LXC
```

Options: `--tag`, `--port`, `--ssh-port`, `--lxc`, `--host`, `--remote-dir`,
`--subdomain`, `--domain`, `--no-local-test`, `--no-cache`,
`--skip-build-selftest`, `--setup-key`, `--check`, `--help`.

What the script does, in order:

1. Checks Docker, `ssh`/`scp`, and probes the SSH port **before** building.
2. `docker build` — unit tests and the client build run inside the image, then
   the container self-test proves Poppler, ImageMagick, Pillow, Chromium and
   Tesseract actually work.
3. Local container test on `127.0.0.1:18080` with the production flags
   (`--read-only`, tmpfs `/tmp`, named `/data` volume): `/healthz`, the
   `org.opencontainers.image.version`-matching `/api/health`, the five engine
   capabilities, then `docker exec … scripts/selftest.py --require-chrome`
   (which also proves the `/data` volume is writable by the runtime user).
4. `docker save` → `dist/dok-uments-<tag>.tar`.
5. `scp` archive + compose + deploy scripts to `/opt/dok-uments` on the Proxmox host,
   then `pct push` into the LXC.
6. `docker load`, `compose down/up -d`, wait for `healthy`, print the logs on
   failure, prune dangling images.

No registry, no CI: the same model as the rest of the infrastructure.

## 4. Runtime configuration

Defined in `deploy/docker-compose-prod.yml`, all optional:

| Variable | Default | Meaning |
| --- | --- | --- |
| `TAG` | `1.0.0` | Image tag to run (also `APP_PORT` in compose) |
| `APP_PORT` | `4200` | Port published on the LXC |
| `DOKUMENTS_PORT` | `8080` | Internal listen port (do not change unless you also change the mapping) |
| `DOKUMENTS_HOST` | `0.0.0.0` | Bind address inside the container |
| `DOKUMENTS_DATA_DIR` | `/data` | Uploads, results, thumbnails, temp files (volume) |
| `DOKUMENTS_RETENTION_MS` | `21600000` (6 h) | Retention before the sweeper deletes files |
| `DOKUMENTS_JOB_CONCURRENCY` | `2` | Simultaneous conversions; lower to 1 on 1 vCPU |
| `DOKUMENTS_MAX_FILE_BYTES` | `95000000` (95 MB) | Per-file upload limit; the production compose lowers it under Cloudflare's 100 MB body cap (the app default is 250 MB) |
| `DOKUMENTS_MAX_TOTAL_BYTES` | `1073741824` (1 GB) | Per-request upload limit |
| `DOKUMENTS_CHROME` | `/usr/bin/chromium` | Headless browser executable |
| `DOKUMENTS_CHROME_NO_SANDBOX` | `1` | Required in the container (no user namespaces) |
| `DOKUMENTS_TRUST_PROXY` | `1` | Honour `X-Forwarded-*` from NPM |
| `TZ` | `Europe/Paris` | Log timestamps |

The named volume `dok-uments-data` holds transient data only; it is safe to remove
when stopping the app (`docker compose down -v`). No backup is required.

## 5. Operations

```bash
pct enter <LXC_ID>
cd /opt/dok-uments

docker compose -f docker-compose-prod.yml logs -f web
docker compose -f docker-compose-prod.yml restart
docker compose -f docker-compose-prod.yml down
docker compose -f docker-compose-prod.yml up -d

# rollback: the previous image is still loaded locally
docker load -i dok-uments-1.0.0.tar
TAG=1.0.0 docker compose -f docker-compose-prod.yml up -d
```

Useful probes:

```bash
docker ps                                   # healthy · 0.0.0.0:4200->8080
curl -fsS http://127.0.0.1:4200/healthz     # ok
docker inspect --format '{{index .Config.Labels "org.opencontainers.image.version"}}' dok-uments:1.0.0
docker exec dok-uments python scripts/selftest.py --require-chrome
```

## 6. Cloudflare and Nginx Proxy Manager specifics

- **Upload limit**: Cloudflare Free/Pro rejects request bodies over **100 MB**
  with a 413 before they reach NPM. The app's own limit is 250 MB. If every upload
  must go through Cloudflare, lower `DOKUMENTS_MAX_FILE_BYTES` to `95000000` so the
  error comes from the app with a readable message, or upload larger files over
  the LAN (`http://10.10.10.<LXC_ID>:4200`) / a paid Cloudflare plan. A 100 MB
  upload on a slow link can also reach the 100-second request limit — the LAN
  path avoids both limits.
- **Timeouts**: conversions are asynchronous. `POST /api/tools/...` returns a job
  id immediately and the browser polls `GET /api/jobs/...`; no request stays
  open for the duration of a conversion, so Cloudflare's 100-second origin
  timeout is not an issue. Downloads of large ZIPs can stream longer, hence the
  600 s proxy timeouts in the advanced config.
- **Caching**: Vite fingerprints every asset, served `immutable` for one year;
  `index.html` is `no-cache`; API responses are `no-store`. If a deploy seems
  invisible, check `cf-cache-status` and purge the URL in Cloudflare
  (Caching → Configuration → Purge Cache).
- **Rocket Loader**: disable it for the hostname (Speed → Optimization). It
  rewrites script tags and conflicts with the app's `script-src 'self'` CSP.
- **CSP**: the app sends
  `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; …`.
  The editor and signature tools need `data:` images and inline styles; no
  inline scripts are used.

## 7. Verification ladder

```bash
# 1. inside the LXC
docker ps                                              # healthy, 4200→8080
curl -I http://127.0.0.1:4200/healthz
docker exec dok-uments python scripts/selftest.py --require-chrome

# 2. from the LAN (bypasses NPM and Cloudflare)
curl -I http://10.10.10.<LXC_ID>:4200/healthz
start http://10.10.10.<LXC_ID>:4200

# 3. through NPM from the Proxmox host
curl -I http://10.10.10.7/healthz -H 'Host: <subdomain>.abdoudiallo.fr'

# 4. public
curl -I https://<subdomain>.abdoudiallo.fr/healthz

# 5. the new code is what is served (assets are hashed: grep a UI string)
curl -s https://<subdomain>.abdoudiallo.fr/ | grep -o 'assets/index-[^"]*\.js'
```

Then in the browser: merge two PDFs, convert an image to ICO, open **Organize**
(the page thumbnails come from Poppler), run **Word → PDF** (Chromium) and
**OCR** on a scan (Tesseract). The console should show no CSP errors.

## 8. Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `502` from NPM | container down or port mismatch | `docker ps` in the LXC, `docker logs dok-uments`, check `APP_PORT` and the Proxy Host |
| Container `unhealthy` | app could not start | `docker logs dok-uments`; often a Uvicorn bind error (port 8080 occupied) or a missing volume permission |
| `413` before the request reaches Dok-uments | Cloudflare 100 MB limit | lower `DOKUMENTS_MAX_FILE_BYTES`, use LAN, or upgrade Cloudflare |
| `413` from Dok-uments | file over `DOKUMENTS_MAX_FILE_BYTES` | raise the env var and restart |
| Uploads disappear | container recreated without the `/data` volume | keep `volumes: dok-uments-data:/data` |
| `read-only file system` | `read_only`/tmpfs modified | restore the compose file; the app only writes to `/data` and `/tmp` |
| Chromium errors in logs | missing sandbox/namespace in the LXC | keep `DOKUMENTS_CHROME_NO_SANDBOX=1` |
| HTML→PDF gray/empty | fonts missing | the image ships Liberation/DejaVu; for other scripts add a `fonts-*` package and rebuild |
| OCR tool disabled in the UI | Tesseract missing or not on PATH | the image includes `tesseract-ocr`; otherwise `DOKUMENTS_TESSERACT` |
| ICO/HEIC conversion fails | ImageMagick build without HEIF/ICO | the image includes `libheif-examples`; check `docker exec dok-uments python scripts/selftest.py` |
| Stale UI after a deploy | Cloudflare/browser cache | `index.html` is no-cache; purge the URL and hard-refresh once |
| Port 4200 already published by another container | port guard aborts by design | `--port 8095` (and update the Proxy Host) |
| Deploy stalls at a password prompt | Windows' `ssh.exe` under cmd.exe | use `--setup-key`, or run from Git Bash |

## 9. Security notes

- The runtime runs as the unprivileged `app` user, with `read_only`,
  `cap_drop: ALL` and `no-new-privileges`.
- The app has no authentication: anyone reaching the public URL can convert
  files. Cloudflare Access (Zero Trust → Access → Applications) can protect the
  hostname if it should not be public.
- Uploads are type-checked and stored under a private temporary directory; the
  file name is sanitised and downloads are forced attachments. There is no
  antivirus scan — run ClamAV on the volume if this instance accepts untrusted
  files from the internet.
- HTML→PDF refuses localhost/private URLs unless `DOKUMENTS_ALLOW_PRIVATE_URLS=1`.
- No analytics, no tracking, no third-party calls at runtime.

