# syntax=docker/dockerfile:1.7
# Dok-uments — PDF & image toolkit (Python/FastAPI backend, React UI)
#
#   docker build -t dok-uments:1.0.0 --build-arg VERSION=1.0.0 .
#   docker run --rm -p 4200:8080 dok-uments:1.0.0
#
# The container listens on 8080 and is published on 4200 (infrastructure
# convention). Override with DOKUMENTS_PORT/DOKUMENTS_HOST if needed.

ARG NODE_IMAGE=node:24-bookworm-slim
ARG PYTHON_IMAGE=python:3.12-slim-bookworm

# ---------------------------------------------------------------------------
# Stage 1 — client build + catalog export
# ---------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS build
WORKDIR /app
ENV CI=true

COPY package.json package-lock.json tsconfig.json vite.config.ts index.html ./
RUN npm ci --no-audit --no-fund

COPY shared ./shared
COPY client ./client
COPY scripts/export-catalog.ts ./scripts/export-catalog.ts
COPY public ./public

RUN npm run catalog:json && npm run build

# ---------------------------------------------------------------------------
# Stage 2 — Python runtime
# ---------------------------------------------------------------------------
FROM ${PYTHON_IMAGE} AS runtime

ARG VERSION=1.0.0
ARG SKIP_SELFTEST=0

LABEL org.opencontainers.image.title="Dok-uments" \
      org.opencontainers.image.description="Local-first PDF and image toolkit (merge, split, convert, edit, secure)" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.licenses="MIT"

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    DOKUMENTS_HOST=0.0.0.0 \
    DOKUMENTS_PORT=8080 \
    DOKUMENTS_ROOT=/app \
    DOKUMENTS_DATA_DIR=/data \
    DOKUMENTS_CLIENT_DIR=/app/dist \
    DOKUMENTS_VERSION=${VERSION} \
    DOKUMENTS_CHROME=/usr/bin/chromium \
    DOKUMENTS_CHROME_NO_SANDBOX=1 \
    DOKUMENTS_TRUST_PROXY=1 \
    HOME=/tmp \
    TZ=Europe/Paris \
    DEBIAN_FRONTEND=noninteractive

# poppler-utils    → PDF rendering, previews, PDF→text/HTML
# imagemagick      → ICO, BMP, SVG, GIF and other exotic formats
# libheif-examples → heif-convert fallback for HEIC (ImageMagick builds vary)
# chromium         → Word/Excel/PowerPoint/HTML → PDF
# tesseract-ocr    → the OCR tool (French + English trained data)
# fonts-*          → document and signature rendering
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      poppler-utils \
      imagemagick \
      librsvg2-bin \
      mupdf-tools \
      antiword \
      unrtf \
      libheif-examples \
      chromium \
      tesseract-ocr \
      tesseract-ocr-fra \
      tesseract-ocr-eng \
      fonts-liberation \
      fonts-dejavu-core \
      ca-certificates \
      tini \
      curl \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt ./
RUN python -m pip install --no-cache-dir -r requirements.txt

COPY api ./api
COPY tests_py ./tests_py
COPY scripts/selftest.py scripts/doctor.py ./scripts/
COPY shared/catalog.json ./shared/catalog.json
COPY --from=build /app/dist ./dist

# Unit tests run inside the same image as the runtime.
RUN PYTHONPATH=/app python -m unittest discover -s tests_py -v

# Prove the image can actually convert before it is published. The self-test
# uses /tmp so the /data volume starts without root-owned subdirectories.
RUN if [ "$SKIP_SELFTEST" != "1" ]; then \
      DOKUMENTS_DATA_DIR=/tmp/dok-uments-build-selftest \
      python scripts/selftest.py --require-chrome; \
    fi

RUN useradd --create-home --uid 1000 app \
 && mkdir -p /data \
 && chown -R app:app /data

USER app

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8080/healthz', timeout=4).status == 200 else 1)"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["python", "-m", "uvicorn", "api.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--forwarded-allow-ips", "*"]
