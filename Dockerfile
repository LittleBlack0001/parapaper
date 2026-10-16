# Parapaper — one image serving the built frontend and the API.
#
# A single container rather than two: the frontend is static files once built,
# and FastAPI can serve them. That removes the reverse proxy, the second port
# and the CORS configuration that a split setup would need — this is a personal
# reading tool, not a fleet.

# ---- stage 1: build the frontend -------------------------------------------
FROM node:22-slim AS web

WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
# The postinstall step copies pdf.js's font and cmap assets out of
# node_modules; without them any PDF that doesn't embed its fonts renders as a
# blank page.
COPY frontend/scripts ./scripts
RUN npm ci

COPY frontend/ ./
RUN npm run build

# ---- stage 2: the runtime ---------------------------------------------------
FROM python:3.12-slim

# PyMuPDF and onnxruntime need these at runtime; the build tools are not kept.
RUN apt-get update && apt-get install -y --no-install-recommends \
        libgl1 libglib2.0-0 curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY backend/requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY backend/app ./app
COPY --from=web /web/dist ./static

# Fetch the DocLayout-YOLO model at build time. Otherwise the first translation
# stalls on a silent ~50MB download, which reads as the app being broken.
RUN python -c "from pdf2zh.doclayout import OnnxModel; OnnxModel.load_available()" \
    || echo "Model prefetch failed; it will download on first use."
ENV PYTHONIOENCODING=utf-8 \
    PYTHONUNBUFFERED=1 \
    STATIC_DIR=/app/static \
    STORAGE_DIR=/data

# Translated papers and the key live outside the image.
VOLUME ["/data"]
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
    CMD curl -fsS http://localhost:8000/api/health || exit 1

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
