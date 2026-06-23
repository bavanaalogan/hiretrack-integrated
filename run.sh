#!/usr/bin/env bash
# Hiretrack — one-command dev launcher.
# Starts the Python parser service, the Node API, and the Vite frontend.
# Ctrl-C stops all three.
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
echo "Hiretrack root: $ROOT"

cleanup() {
  echo ""
  echo "Shutting down…"
  kill 0 2>/dev/null || true
}
trap cleanup EXIT INT TERM

# --- 1. Parser service (FastAPI, port 8000) ---
echo "→ Starting resume-parser service on :8000"
(
  cd "$ROOT/parser-service"
  if [ ! -d ".venv" ]; then
    python3 -m venv .venv
    ./.venv/bin/pip install -q -r requirements.txt
  fi
  ./.venv/bin/uvicorn app:app --host 127.0.0.1 --port 8000
) &

# --- 2. Backend (Express, port 4000) ---
echo "→ Starting backend API on :4000"
(
  cd "$ROOT/backend"
  [ -f .env ] || cp .env.example .env
  npm run dev
) &

# --- 3. Frontend (Vite, port 5173) ---
echo "→ Starting frontend on :5173"
(
  cd "$ROOT/frontend"
  npm run dev
) &

wait
