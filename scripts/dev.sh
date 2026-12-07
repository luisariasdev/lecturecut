#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "Starting MathVideo Studio Backend (http://127.0.0.1:8000)..."
PYTHONPATH=backend ./venv/bin/uvicorn app.main:app --reload --host 127.0.0.1 --port 8000 &
BACK_PID=$!

echo "Starting MathVideo Studio Frontend (http://localhost:5173)..."
npm --prefix frontend run dev &
FRONT_PID=$!

trap 'kill $BACK_PID $FRONT_PID 2>/dev/null || true' EXIT INT TERM
wait
