#!/usr/bin/env bash
set -euo pipefail

# ── Mojo dev launcher ─────────────────────────────────────────────────────────
# Starts frontend (Bun + Vite, :5173) and backend (uv + FastAPI, :8787) in
# parallel. SIGINT (Ctrl-C) kills both processes cleanly.

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# ── Colour helpers ────────────────────────────────────────────────────────────
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
CYAN='\033[0;36m'
RESET='\033[0m'

info()  { echo -e "${CYAN}[mojo]${RESET} $*"; }
ok()    { echo -e "${GREEN}[mojo]${RESET} $*"; }
warn()  { echo -e "${YELLOW}[mojo]${RESET} $*"; }
die()   { echo -e "${RED}[mojo] ERROR:${RESET} $*" >&2; exit 1; }

# ── Dependency checks ─────────────────────────────────────────────────────────
check_bun() {
  if ! command -v bun &>/dev/null; then
    die "bun is not installed.\n       Install: curl -fsSL https://bun.sh/install | bash\n       Then restart your shell and re-run this script."
  fi
  local version
  version="$(bun --version)"
  ok "bun $version found"
}

check_uv() {
  if ! command -v uv &>/dev/null; then
    die "uv is not installed.\n       Install: curl -LsSf https://astral.sh/uv/install.sh | sh\n       Then restart your shell and re-run this script."
  fi
  local version
  version="$(uv --version)"
  ok "uv $version found"
}

# ── Dependency install ────────────────────────────────────────────────────────
install_frontend_deps() {
  local lock="${REPO_ROOT}/frontend/node_modules/.installed"
  if [[ ! -d "${REPO_ROOT}/frontend/node_modules" ]]; then
    info "Installing frontend dependencies (bun install)..."
    (cd "${REPO_ROOT}/frontend" && bun install)
    ok "Frontend dependencies installed"
  fi
}

install_backend_deps() {
  if [[ ! -d "${REPO_ROOT}/backend/.venv" ]]; then
    info "Creating backend virtual environment (uv sync)..."
    (cd "${REPO_ROOT}/backend" && uv sync)
    ok "Backend dependencies installed"
  fi
}

# ── Process management ────────────────────────────────────────────────────────
FRONTEND_PID=""
BACKEND_PID=""

cleanup() {
  echo ""
  info "Shutting down..."
  if [[ -n "$FRONTEND_PID" ]] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
    kill "$FRONTEND_PID" 2>/dev/null || true
  fi
  if [[ -n "$BACKEND_PID" ]] && kill -0 "$BACKEND_PID" 2>/dev/null; then
    kill "$BACKEND_PID" 2>/dev/null || true
  fi
  wait "$FRONTEND_PID" "$BACKEND_PID" 2>/dev/null || true
  ok "Stopped."
}

trap cleanup SIGINT SIGTERM

# ── Main ──────────────────────────────────────────────────────────────────────
main() {
  info "Starting Mojo dev environment..."
  echo ""

  check_bun
  check_uv

  install_frontend_deps
  install_backend_deps

  echo ""
  info "Fetching model weights (idempotent)..."
  (cd "${REPO_ROOT}" && uv run --project backend python scripts/fetch_models.py) || warn "Model fetch failed — backend may not have weights. Run 'python scripts/fetch_models.py' manually."

  echo ""
  info "Launching backend  → ws://localhost:8787"
  (cd "${REPO_ROOT}/backend" && uv run mojo) &
  BACKEND_PID=$!

  info "Launching frontend → http://localhost:5173"
  (cd "${REPO_ROOT}/frontend" && bun run dev) &
  FRONTEND_PID=$!

  echo ""
  ok "Both processes started. Press Ctrl-C to stop."
  echo ""

  # Wait for either process to exit unexpectedly
  wait -n "$FRONTEND_PID" "$BACKEND_PID" 2>/dev/null || true

  # If we get here without a signal, one process died — clean up the other
  if kill -0 "$FRONTEND_PID" 2>/dev/null || kill -0 "$BACKEND_PID" 2>/dev/null; then
    warn "A process exited unexpectedly. Shutting down the other."
    cleanup
  fi
}

main "$@"
