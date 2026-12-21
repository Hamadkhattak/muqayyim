#!/usr/bin/env bash
set -euo pipefail

# ─── Internal service topology (all 4 real services on localhost) ─────────────
export AUTH_SERVICE_URL="http://127.0.0.1:3000"
export CORE_SERVICE_URL="http://127.0.0.1:3000"
export CORE_URL="http://127.0.0.1:3000"
export AI_SERVICE_URL="http://127.0.0.1:8000"
export CV_SERVICE_URL="http://127.0.0.1:8000"
export INTERVIEW_SERVICE_URL="http://127.0.0.1:8100"

# ─── Memory tuning for Render Free (512 MB RAM) ───────────────────────────────
export MALLOC_ARENA_MAX="${MALLOC_ARENA_MAX:-2}"
export OMP_NUM_THREADS="${OMP_NUM_THREADS:-1}"
export OPENBLAS_NUM_THREADS="${OPENBLAS_NUM_THREADS:-1}"
export MKL_NUM_THREADS="${MKL_NUM_THREADS:-1}"
export ORT_INTRA_OP_NUM_THREADS="${ORT_INTRA_OP_NUM_THREADS:-1}"
export ORT_INTER_OP_NUM_THREADS="${ORT_INTER_OP_NUM_THREADS:-1}"
export NODE_OPTIONS="${NODE_OPTIONS:---max-old-space-size=256}"

# ─── Production defaults ──────────────────────────────────────────────────────
export NODE_ENV="production"
export TRUST_PROXY="${TRUST_PROXY:-1}"
export FRONTEND_URL="${FRONTEND_URL:-https://muqayyim-opal.vercel.app}"
export CORS_ORIGINS="${CORS_ORIGINS:-[\"http://127.0.0.1:3000\",\"${FRONTEND_URL}\"]}"

# MongoDB database-per-service (all share MONGODB_URL from Atlas M0)
export CORE_DB_NAME="${CORE_DB_NAME:-core_db}"
export AI_DB_NAME="${AI_DB_NAME:-ai_db}"
export INTERVIEW_DB_NAME="${INTERVIEW_DB_NAME:-interview_db}"

# AI / Embeddings / Taxonomy
export EMBEDDING_BACKEND="${EMBEDDING_BACKEND:-fastembed}"
export EMBEDDING_CACHE_DIR="/app/AIServices/backend/models"
export EMBEDDING_AUTOLOAD="${EMBEDDING_AUTOLOAD:-true}"
export ROLE_INDEX_AUTOLOAD="${ROLE_INDEX_AUTOLOAD:-true}"
export SEED_CURATED_PROFESSIONS="${SEED_CURATED_PROFESSIONS:-true}"
export PROFESSION_SOURCES="${PROFESSION_SOURCES:-curated,manual}"
export ROLE_INDEX_DIR="/app/AIServices/data/index"
export UPLOAD_DIRECTORY="/app/AIServices/backend/uploads"
export TAXONOMY_WORK_DIR="/tmp/muqayyim-taxonomy"

# LLM defaults
export LLM_ENABLED="${LLM_ENABLED:-true}"
export LLM_PROVIDER="${LLM_PROVIDER:-gemini}"
export LLM_MODEL="${LLM_MODEL:-gemini-3.5-flash-lite}"
export LLM_FALLBACK_MODEL="${LLM_FALLBACK_MODEL:-gemini-3.8-flash}"

# Map a single GEMINI_API_KEY env var to all service-specific key vars if unset
if [[ -n "${GEMINI_API_KEY:-}" ]]; then
  export LLM_API_KEY="${LLM_API_KEY:-$GEMINI_API_KEY}"
  export GEMINI_API_KEY_ASSESSMENT="${GEMINI_API_KEY_ASSESSMENT:-$GEMINI_API_KEY}"
  export GEMINI_API_KEY_INTERVIEW="${GEMINI_API_KEY_INTERVIEW:-$GEMINI_API_KEY}"
fi

# Warn clearly if persistent secrets are not supplied via Render Environment Variables
if [[ -z "${JWT_SECRET:-}" ]]; then
  echo "[warn] JWT_SECRET not set — generating ephemeral secret (sessions reset on restart)."
  export JWT_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
fi
if [[ -z "${INTERNAL_API_KEY:-}" ]]; then
  echo "[warn] INTERNAL_API_KEY not set — generating ephemeral key for internal service calls."
  export INTERNAL_API_KEY="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
fi
if [[ -z "${VERIFICATION_CODE_SECRET:-}" ]]; then
  echo "[warn] VERIFICATION_CODE_SECRET not set — generating ephemeral secret (Core requires >=32 chars)."
  export VERIFICATION_CODE_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
fi

if [[ -z "${MONGODB_URL:-}" ]]; then
  echo "[error] MONGODB_URL env var is required! Set it in Render Environment Variables."
  exit 1
fi

mkdir -p "$UPLOAD_DIRECTORY" "$ROLE_INDEX_DIR" "$TAXONOMY_WORK_DIR"

# ─── Graceful shutdown ────────────────────────────────────────────────────────
PIDS=()
cleanup() {
  echo "[start] Shutting down services..."
  for pid in "${PIDS[@]:-}"; do
    kill "$pid" 2>/dev/null || true
  done
  wait 2>/dev/null || true
}
trap cleanup SIGTERM SIGINT

# ─── Start downstream microservices ──────────────────────────────────────────
echo "[start] Starting CoreServices on :3000..."
(cd /app/CoreServices && PORT=3000 node server.js) &
PIDS+=($!)

echo "[start] Starting AIServices on :8000 (backend=${EMBEDDING_BACKEND})..."
(cd /app/AIServices/backend && PORT=8000 HOST=127.0.0.1 python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --workers 1) &
PIDS+=($!)

echo "[start] Starting InterviewService on :8100..."
(cd /app/InterviewService && PORT=8100 HOST=127.0.0.1 python -m uvicorn app.main:app --host 127.0.0.1 --port 8100 --workers 1) &
PIDS+=($!)

for i in $(seq 1 30); do
  if curl -sf http://127.0.0.1:3000/health >/dev/null 2>&1 \
    && curl -sf http://127.0.0.1:8000/health >/dev/null 2>&1 \
    && curl -sf http://127.0.0.1:8100/health >/dev/null 2>&1; then
    echo "[start] All 3 downstream services are ready."
    break
  fi
  sleep 0.5
done

# ─── Foreground API Gateway on Render port (10000) ───────────────────────────
GW_PORT="${PORT:-10000}"
echo "[start] Starting API Gateway on 0.0.0.0:${GW_PORT}..."
cd "/app/API Gateway"
PORT="$GW_PORT" exec node server.js
