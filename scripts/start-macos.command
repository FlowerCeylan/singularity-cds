#!/usr/bin/env bash
set -euo pipefail

# Resolve repository root even when double-clicked from macOS Finder
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
cd "${REPO_ROOT}"

# Ensure Homebrew (Apple Silicon & Intel, including keg-only node@22), pnpm, and Node managers are on PATH
export PATH="/opt/homebrew/opt/node@22/bin:/usr/local/opt/node@22/bin:/opt/homebrew/bin:/usr/local/bin:${HOME}/Library/pnpm:${HOME}/.local/share/pnpm:${HOME}/.volta/bin:${HOME}/.fnm/current/bin:${PATH}"
if [ -s "${HOME}/.nvm/nvm.sh" ]; then
  # shellcheck disable=SC1091
  source "${HOME}/.nvm/nvm.sh"
fi

echo "=================================================="
echo "  Singularity Turntable — macOS Launcher (MVP)"
echo "=================================================="

if ! command -v node >/dev/null 2>&1; then
  echo "[Error] Node.js not found. Please install Node.js 22.13+:"
  echo "        brew install node@22"
  exit 1
fi

NODE_VER="$(node -v | sed 's/^v//')"
NODE_MAJOR="$(echo "${NODE_VER}" | cut -d. -f1)"
NODE_MINOR="$(echo "${NODE_VER}" | cut -d. -f2)"

if [ "${NODE_MAJOR}" -lt 22 ] || { [ "${NODE_MAJOR}" -eq 22 ] && [ "${NODE_MINOR}" -lt 13 ]; }; then
  echo "[Error] Node.js v${NODE_VER} detected, but >= 22.13.0 is required for built-in node:sqlite."
  echo "        Upgrade via: brew install node@22  or  nvm install 22"
  exit 1
fi

if ! command -v pnpm >/dev/null 2>&1; then
  echo "[Info] pnpm not found — installing pnpm automatically..."
  if command -v brew >/dev/null 2>&1; then
    brew install pnpm
  elif command -v corepack >/dev/null 2>&1; then
    corepack enable pnpm && corepack prepare pnpm@latest --activate
  else
    npm install -g pnpm
  fi
fi

if [ ! -d "node_modules" ]; then
  echo "[Info] Installing dependencies with pnpm..."
  pnpm install
fi

if [ ! -f "apps/web/dist/index.html" ] || [ ! -f "apps/server/dist/index.js" ]; then
  echo "[Info] Building shared, server, and web bundles..."
  pnpm build
fi

PORT="${PORT:-3001}"
URL="http://127.0.0.1:${PORT}"

echo "[Info] Starting local lossless turntable server at ${URL} ..."
pnpm --filter @vinyl/server start &
SERVER_PID=$!

cleanup() {
  if kill -0 "${SERVER_PID}" 2>/dev/null; then
    kill "${SERVER_PID}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

for _ in $(seq 1 30); do
  if curl -fsS "${URL}/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 0.3
done

if command -v open >/dev/null 2>&1; then
  open "${URL}"
fi

echo "[Ready] Turntable running at ${URL}. Press Ctrl+C in this window to stop."
wait "${SERVER_PID}"
